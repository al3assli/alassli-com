-- alassli platform — Encryption Layer for Sensitive Data
-- Run AFTER 202612150001_multi_tenancy_subscriptions.sql
-- Uses pgcrypto (built into Supabase). No secrets in migrations.

-- =====================================================================
-- 1. ENSURE pgcrypto EXTENSION
-- =====================================================================
create extension if not exists pgcrypto;

-- =====================================================================
-- 2. ENCRYPTION KEY MANAGEMENT
-- =====================================================================

-- Master key is derived from environment variable at runtime
-- NEVER store the master key in the database.
-- We use a key hierarchy:
--   MASTER_KEY (env) -> KEY_ENCRYPTION_KEY (derived) -> DATA_ENCRYPTION_KEYS (per-field, rotated)

-- Table to store encrypted data encryption keys (DEKs)
-- Each DEK is encrypted with the KEK (Key Encryption Key derived from MASTER_KEY)
create table if not exists public.encryption_keys (
  id uuid primary key default gen_random_uuid(),
  key_id text not null unique,           -- e.g., 'iban-v1', 'api_key-v1', 'webhook_secret-v1'
  key_purpose text not null,              -- 'iban', 'api_key', 'webhook_secret', 'pii', 'custom'
  encrypted_dek bytea not null,           -- DEK encrypted with KEK
  algorithm text not null default 'aes-256-gcm',
  status text not null default 'active' check (status in ('active', 'retired', 'compromised')),
  created_at timestamptz not null default timezone('utc', now()),
  retired_at timestamptz,
  rotated_from uuid references public.encryption_keys(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists encryption_keys_purpose_idx
  on public.encryption_keys(key_purpose, status);

-- Function to get active DEK for a purpose (decrypts using KEK from app)
-- This is called by the application layer, not directly in SQL
-- SQL only stores the encrypted DEK

-- =====================================================================
-- 3. ENCRYPTED COLUMNS FOR VENDOR_ONBOARDING
-- =====================================================================

-- Add encrypted IBAN column (replaces plaintext iban)
alter table public.vendor_onboarding
  add column if not exists iban_encrypted bytea,
  add column if not exists iban_key_id text default 'iban-v1',
  add column if not exists account_holder_name_encrypted bytea,
  add column if not exists account_holder_name_key_id text default 'iban-v1';

-- Add encrypted VAT certificate path (if sensitive)
alter table public.vendor_onboarding
  add column if not exists vat_certificate_path_encrypted bytea,
  add column if not exists vat_certificate_path_key_id text default 'pii-v1';

-- Add encrypted commercial registration (if sensitive)
alter table public.vendor_onboarding
  add column if not exists commercial_registration_encrypted bytea,
  add column if not exists commercial_registration_key_id text default 'pii-v1';

-- =====================================================================
-- 4. ENCRYPTED PAYMENT METHODS
-- =====================================================================

-- Payment methods already store only tokens (provider_payment_method_id)
-- But we may want to encrypt additional metadata
alter table public.payment_methods
  add column if not exists metadata_encrypted bytea,
  add column if not exists metadata_key_id text default 'pii-v1';

-- =====================================================================
-- 5. ENCRYPTED WEBHOOK SECRETS / API KEYS
-- =====================================================================

-- Table for storing encrypted external service credentials
create table if not exists public.external_credentials (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  vendor_id uuid references public.vendors(id) on delete cascade,
  service_name text not null,              -- 'stripe', 'moyasar', 'hyperpay', 'sendgrid', 'twilio', etc.
  credential_type text not null check (credential_type in ('api_key', 'webhook_secret', 'client_secret', 'private_key', 'certificate')),
  key_id text not null,                    -- References encryption_keys.key_id
  encrypted_value bytea not null,          -- The encrypted credential
  encrypted_metadata bytea,                -- Additional encrypted metadata (JSON)
  description text,
  is_active boolean not null default true,
  expires_at timestamptz,
  last_used_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),

  unique (organization_id, vendor_id, service_name, credential_type)
);

create index if not exists external_credentials_org_idx
  on public.external_credentials(organization_id, is_active);
create index if not exists external_credentials_vendor_idx
  on public.external_credentials(vendor_id, is_active);

-- =====================================================================
-- 6. ENCRYPTION HELPER FUNCTIONS (Application-layer wrappers)
-- =====================================================================

-- These functions are called by the application (Node.js) using the service role key
-- They demonstrate the pattern; actual encryption happens in app code for key management
-- NOTE: Encryption is handled in application layer (Node.js crypto). 
-- These SQL helpers are not needed for production use.

-- =====================================================================
-- 7. AUDIT LOG FOR ENCRYPTION OPERATIONS
-- =====================================================================

create table if not exists public.encryption_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (action in ('encrypt', 'decrypt', 'rotate_key', 'revoke_key', 'access_credential')),
  key_id text not null,
  key_purpose text not null,
  target_type text,          -- 'vendor_onboarding', 'payment_method', 'external_credential', etc.
  target_id uuid,
  success boolean not null,
  error_message text,
  ip_address inet,
  user_agent text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists encryption_audit_log_key_idx
  on public.encryption_audit_log(key_id, created_at desc);
create index if not exists encryption_audit_log_actor_idx
  on public.encryption_audit_log(actor_id, created_at desc);

-- =====================================================================
-- 8. RLS POLICIES FOR ENCRYPTION TABLES
-- =====================================================================

alter table public.encryption_keys enable row level security;
alter table public.external_credentials enable row level security;
alter table public.encryption_audit_log enable row level security;

-- Encryption keys: platform staff only
create policy encryption_keys_staff on public.encryption_keys
  for all using (public.is_platform_staff()) with check (public.is_platform_staff());

-- External credentials: org admins + platform staff
create policy external_creds_org_admin on public.external_credentials
  for select using (
    (organization_id is not null and public.is_org_admin(organization_id))
    or (vendor_id is not null and public.is_vendor_owner(vendor_id))
    or public.is_platform_staff()
  );
create policy external_creds_manage on public.external_credentials
  for all using (public.is_platform_staff()) with check (public.is_platform_staff());

-- Encryption audit log: platform staff only
create policy encryption_audit_staff on public.encryption_audit_log
  for select using (public.is_platform_staff());
create policy encryption_audit_insert on public.encryption_audit_log
  for insert with check (public.is_platform_staff());

-- =====================================================================
-- 9. TIMESTAMP TRIGGERS
-- =====================================================================

do $$
declare
  t text;
begin
  foreach t in array array['encryption_keys', 'external_credentials', 'encryption_audit_log']
  loop
    execute format('drop trigger if exists %I_updated_at on public.%I', t, t);
    execute format('create trigger %I_updated_at before update on public.%I for each row execute procedure public.set_updated_at()', t, t);
  end loop;
end;
$$;

-- =====================================================================
-- 10. MIGRATION HELPER: MIGRATE EXISTING PLAINTEXT IBAN TO ENCRYPTED
-- =====================================================================

-- Run this AFTER deploying application code that handles encryption
-- This is a one-time migration script (run manually via psql)
/*
-- Example migration steps (DO NOT RUN AUTOMATICALLY):
-- 1. Ensure app can read/write encrypted IBAN
-- 2. Get KEK from environment
-- 3. For each vendor_onboarding with plaintext iban:
--    UPDATE vendor_onboarding
--    SET iban_encrypted = pgp_sym_encrypt(iban, current_setting('app.encryption_kek')),
--        iban_key_id = 'iban-v1'
--    WHERE iban IS NOT NULL AND iban_encrypted IS NULL;
-- 4. Verify all rows migrated
-- 5. ALTER TABLE vendor_onboarding DROP COLUMN iban; -- After verification
-- 6. Same for account_holder_name, vat_certificate_path, commercial_registration_number
*/

-- =====================================================================
-- 11. COMMENTS
-- =====================================================================

comment on table public.encryption_keys is 'Encrypted Data Encryption Keys (DEKs) per purpose. DEKs are encrypted with KEK derived from MASTER_KEY (env).';
comment on table public.external_credentials is 'Encrypted external service credentials (API keys, webhook secrets) per organization/vendor.';
comment on table public.encryption_audit_log is 'Audit trail for all encryption/decryption/key rotation operations.';

comment on column public.vendor_onboarding.iban_encrypted is 'IBAN encrypted with DEK (key_id references encryption_keys). Plaintext iban column to be dropped after migration.';
comment on column public.vendor_onboarding.account_holder_name_encrypted is 'Account holder name encrypted for privacy.';
comment on column public.vendor_onboarding.vat_certificate_path_encrypted is 'VAT certificate storage path encrypted.';
comment on column public.vendor_onboarding.commercial_registration_encrypted is 'Commercial registration number encrypted.';

comment on column public.payment_methods.metadata_encrypted is 'Encrypted PII metadata for payment method.';
comment on column public.external_credentials.encrypted_value is 'The actual credential (API key, secret) encrypted with DEK.';
comment on column public.external_credentials.encrypted_metadata is 'Additional encrypted metadata (JSON).';