-- alassli platform — Multi-tenancy Subscriptions Layer
-- Run AFTER 202612130001_core_platform.sql
-- No secrets in migrations. Review locally before production.

-- =====================================================================
-- 1. ENUM TYPES (reusable, versioned)
-- =====================================================================

create type public.subscription_status as enum (
  'trialing', 'active', 'past_due', 'paused', 'cancelled', 'expired'
);

create type public.billing_interval as enum (
  'monthly', 'quarterly', 'yearly'
);

create type public.plan_tier as enum (
  'starter', 'growth', 'professional', 'enterprise', 'custom'
);

create type public.invoice_status as enum (
  'draft', 'open', 'paid', 'void', 'uncollectible'
);

create type public.payment_method_type as enum (
  'card', 'bank_transfer', 'apple_pay', 'google_pay', 'stc_pay', 'mada', 'tabby', 'tamara'
);

create type public.usage_metric as enum (
  'products_published', 'services_published', 'storage_gb', 'bandwidth_gb',
  'api_calls', 'staff_seats', 'vendor_stores', 'monthly_orders', 'monthly_revenue_sar'
);

create type public.kyc_status as enum (
  'not_started', 'in_progress', 'pending_review', 'approved', 'rejected', 'expired'
);

create type public.vendor_onboarding_step as enum (
  'basic_info', 'kyc_documents', 'bank_details', 'store_setup', 'commission_agreement', 'completed'
);

-- =====================================================================
-- 2. SUBSCRIPTION PLANS (Catalog of available tiers)
-- =====================================================================

create table public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,              -- e.g., 'starter_monthly', 'growth_yearly'
  name_ar text not null,
  name_en text,
  tier public.plan_tier not null,
  billing_interval public.billing_interval not null,
  price_minor bigint not null check (price_minor >= 0),  -- SAR halalas
  currency text not null default 'SAR' check (currency = 'SAR'),
  trial_days integer not null default 0 check (trial_days >= 0),

  -- Hard limits (null = unlimited)
  max_products_published integer,
  max_services_published integer,
  max_storage_gb integer,
  max_bandwidth_gb integer,
  max_api_calls_per_month integer,
  max_staff_seats integer,
  max_vendor_stores integer,
  max_monthly_orders integer,
  max_monthly_revenue_minor bigint,

  -- Feature flags (JSON for extensibility)
  features jsonb not null default '{}'::jsonb,  -- e.g., {"custom_domain": true, "api_access": false, "priority_support": true}

  -- Metadata
  is_active boolean not null default true,
  is_public boolean not null default true,       -- visible in pricing page
  sort_order integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists subscription_plans_active_public_idx
  on public.subscription_plans(is_active, is_public, tier, billing_interval);

-- Seed default plans (adjust prices/limits as needed)
insert into public.subscription_plans (code, name_ar, name_en, tier, billing_interval, price_minor, trial_days,
  max_products_published, max_services_published, max_storage_gb, max_bandwidth_gb,
  max_api_calls_per_month, max_staff_seats, max_vendor_stores, max_monthly_orders,
  features, sort_order) values
  ('starter_monthly', 'البداية - شهري', 'Starter Monthly', 'starter', 'monthly', 29900, 14,
    50, 10, 5, 50, 10000, 2, 1, 200,
    '{"custom_domain": false, "api_access": false, "priority_support": false, "advanced_analytics": false, "multi_vendor": false}'::jsonb, 10),
  ('starter_yearly', 'البداية - سنوي', 'Starter Yearly', 'starter', 'yearly', 299000, 14,
    50, 10, 5, 50, 10000, 2, 1, 200,
    '{"custom_domain": false, "api_access": false, "priority_support": false, "advanced_analytics": false, "multi_vendor": false}'::jsonb, 11),
  ('growth_monthly', 'النمو - شهري', 'Growth Monthly', 'growth', 'monthly', 79900, 14,
    500, 50, 25, 500, 100000, 5, 2, 1000,
    '{"custom_domain": true, "api_access": true, "priority_support": false, "advanced_analytics": true, "multi_vendor": true}'::jsonb, 20),
  ('growth_yearly', 'النمو - سنوي', 'Growth Yearly', 'growth', 'yearly', 799000, 14,
    500, 50, 25, 500, 100000, 5, 2, 1000,
    '{"custom_domain": true, "api_access": true, "priority_support": false, "advanced_analytics": true, "multi_vendor": true}'::jsonb, 21),
  ('professional_monthly', 'احترافي - شهري', 'Professional Monthly', 'professional', 'monthly', 199900, 14,
    2000, 200, 100, 2000, 500000, 15, 5, 5000,
    '{"custom_domain": true, "api_access": true, "priority_support": true, "advanced_analytics": true, "multi_vendor": true, "dedicated_support": false}'::jsonb, 30),
  ('professional_yearly', 'احترافي - سنوي', 'Professional Yearly', 'professional', 'yearly', 1999000, 14,
    2000, 200, 100, 2000, 500000, 15, 5, 5000,
    '{"custom_domain": true, "api_access": true, "priority_support": true, "advanced_analytics": true, "multi_vendor": true, "dedicated_support": false}'::jsonb, 31),
  ('enterprise_monthly', 'مؤسسي - شهري', 'Enterprise Monthly', 'enterprise', 'monthly', 499900, 30,
    null, null, null, null, null, null, null, null,
    '{"custom_domain": true, "api_access": true, "priority_support": true, "advanced_analytics": true, "multi_vendor": true, "dedicated_support": true, "sla": true, "custom_integrations": true}'::jsonb, 40)
on conflict (code) do nothing;

-- =====================================================================
-- 3. ORGANIZATION SUBSCRIPTIONS (The active subscription per org)
-- =====================================================================

create table public.organization_subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete cascade,
  plan_id uuid not null references public.subscription_plans(id) on delete restrict,
  status public.subscription_status not null default 'trialing',

  -- Billing cycle
  current_period_start timestamptz not null default timezone('utc', now()),
  current_period_end timestamptz not null,
  trial_ends_at timestamptz,
  cancelled_at timestamptz,
  ended_at timestamptz,

  -- Payment
  payment_method_id uuid,  -- references payment_methods table (created below)
  auto_renew boolean not null default true,
  billing_email text,

  -- Usage tracking (denormalized for quick limit checks)
  usage jsonb not null default '{}'::jsonb,  -- {"products_published": 12, "storage_gb": 3.5, ...}

  -- Platform-level overrides (for enterprise/custom deals)
  platform_notes text,
  custom_limits jsonb,  -- overrides plan limits, e.g., {"max_products_published": 10000}
  custom_features jsonb, -- overrides plan features

  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),

  check (current_period_end > current_period_start)
);

create index if not exists org_subscriptions_status_idx
  on public.organization_subscriptions(status, current_period_end);

-- Helper function: get effective limit (plan limit OR custom override)
create or replace function public.get_org_limit(p_organization_id uuid, p_metric public.usage_metric)
returns integer
language sql
stable
security definer set search_path = public
as $$
  select coalesce(
    (select (custom_limits->>(p_metric || '_limit'))::integer
     from public.organization_subscriptions
     where organization_id = p_organization_id
       and custom_limits ? (p_metric || '_limit')),
    (select case p_metric
      when 'products_published' then max_products_published
      when 'services_published' then max_services_published
      when 'storage_gb' then max_storage_gb
      when 'bandwidth_gb' then max_bandwidth_gb
      when 'api_calls' then max_api_calls_per_month
      when 'staff_seats' then max_staff_seats
      when 'vendor_stores' then max_vendor_stores
      when 'monthly_orders' then max_monthly_orders
      when 'monthly_revenue_sar' then (max_monthly_revenue_minor / 100)::integer
      end
     from public.organization_subscriptions os
     join public.subscription_plans sp on sp.id = os.plan_id
     where os.organization_id = p_organization_id)
  );
$$;

-- Helper function: check if org can perform action (usage < limit)
create or replace function public.org_can_use(p_organization_id uuid, p_metric public.usage_metric, p_amount integer default 1)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select (
    select coalesce(usage->>p_metric::text, '0')::integer
    from public.organization_subscriptions
    where organization_id = p_organization_id
  ) + p_amount <= public.get_org_limit(p_organization_id, p_metric);
$$;

-- Helper function: increment usage counter
create or replace function public.increment_org_usage(p_organization_id uuid, p_metric public.usage_metric, p_amount integer default 1)
returns void
language plpgsql
security definer set search_path = public
as $$
begin
  update public.organization_subscriptions
  set usage = jsonb_set(
    coalesce(usage, '{}'::jsonb),
    array[p_metric::text],
    to_jsonb(coalesce((usage->>p_metric::text)::integer, 0) + p_amount)
  ),
  updated_at = timezone('utc', now())
  where organization_id = p_organization_id;
end;
$$;

-- =====================================================================
-- 4. INVOICES & BILLING HISTORY
-- =====================================================================

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  subscription_id uuid not null references public.organization_subscriptions(id) on delete restrict,

  -- Invoice details
  number text not null unique,  -- e.g., INV-2026-001234
  status public.invoice_status not null default 'draft',
  currency text not null default 'SAR' check (currency = 'SAR'),

  -- Amounts (minor units)
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null check (total_minor >= 0),
  amount_paid_minor bigint not null default 0 check (amount_paid_minor >= 0),
  amount_due_minor bigint not null check (amount_due_minor >= 0),

  -- Period
  period_start timestamptz not null,
  period_end timestamptz not null,

  -- Dates
  issued_at timestamptz not null default timezone('utc', now()),
  due_at timestamptz not null,
  paid_at timestamptz,
  voided_at timestamptz,

  -- Payment
  payment_method_id uuid,
  payment_provider text,
  payment_provider_invoice_id text,
  payment_intent_id text,

  -- PDF/Document
  pdf_url text,
  pdf_generated_at timestamptz,

  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),

  check (period_end > period_start),
  check (amount_due_minor = total_minor - amount_paid_minor)
);

create index if not exists invoices_org_status_idx
  on public.invoices(organization_id, status, issued_at desc);
create index if not exists invoices_provider_idx
  on public.invoices(payment_provider, payment_provider_invoice_id);

-- Invoice line items (for detailed breakdown)
create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  type text not null check (type in ('subscription', 'usage_overage', 'addon', 'adjustment', 'tax')),
  description_ar text not null,
  description_en text,
  quantity integer not null default 1 check (quantity > 0),
  unit_amount_minor bigint not null check (unit_amount_minor >= 0),
  total_amount_minor bigint not null check (total_amount_minor >= 0),
  tax_bps integer not null default 0 check (tax_bps between 0 and 10000),
  tax_amount_minor bigint not null default 0 check (tax_amount_minor >= 0),
  metadata jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists invoice_items_invoice_idx
  on public.invoice_items(invoice_id, sort_order);

-- =====================================================================
-- 5. PAYMENT METHODS (Stored per organization)
-- =====================================================================

create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  type public.payment_method_type not null,

  -- Provider tokens (never store raw card details)
  provider text not null,  -- 'stripe', 'moyasar', 'hyperpay', 'paytabs', etc.
  provider_payment_method_id text not null,
  provider_customer_id text,

  -- Display info (safe to show)
  brand text,
  last4 text,
  expiry_month integer check (expiry_month between 1 and 12),
  expiry_year integer,
  bank_name text,
  account_last4 text,

  -- Status
  is_default boolean not null default false,
  is_active boolean not null default true,
  verified_at timestamptz,

  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),

  unique (organization_id, provider, provider_payment_method_id)
);

create index if not exists payment_methods_org_default_idx
  on public.payment_methods(organization_id, is_default desc, created_at desc)
  where is_active = true;

-- Ensure only one default per org
create unique index if not exists payment_methods_one_default_per_org
  on public.payment_methods(organization_id)
  where is_default = true and is_active = true;

-- =====================================================================
-- 6. VENDOR ONBOARDING & KYC (Extended from existing vendors table)
-- =====================================================================

create table public.vendor_onboarding (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null unique references public.vendors(id) on delete cascade,

  -- Current step
  current_step public.vendor_onboarding_step not null default 'basic_info',
  completed_steps public.vendor_onboarding_step[] not null default '{}',

  -- KYC
  kyc_status public.kyc_status not null default 'not_started',
  kyc_submitted_at timestamptz,
  kyc_reviewed_at timestamptz,
  kyc_reviewed_by uuid references public.profiles(id) on delete set null,
  kyc_rejection_reason text,
  kyc_documents jsonb not null default '[]'::jsonb,  -- [{type, storage_path, verified, ...}]

  -- Business verification
  commercial_registration_number text,
  commercial_registration_expiry date,
  vat_number text,
  vat_certificate_path text,

  -- Bank details (for payouts)
  bank_account_verified boolean not null default false,
  bank_account_verified_at timestamptz,
  bank_name text,
  iban text,  -- encrypted at rest recommended
  account_holder_name text,

  -- Commission agreement
  commission_bps integer not null default 1500 check (commission_bps between 0 and 10000),
  commission_agreed_at timestamptz,
  commission_agreed_by uuid references public.profiles(id) on delete set null,

  -- Platform notes
  platform_notes text,
  risk_score integer check (risk_score between 0 and 100),

  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists vendor_onboarding_kyc_status_idx
  on public.vendor_onboarding(kyc_status, current_step);

-- View: vendor onboarding progress for admin dashboard
create or replace view public.vendor_onboarding_progress as
select
  v.id as vendor_id,
  v.display_name,
  v.vendor_type,
  v.status as vendor_status,
  vo.current_step,
  vo.completed_steps,
  vo.kyc_status,
  vo.kyc_submitted_at,
  vo.kyc_reviewed_at,
  vo.bank_account_verified,
  vo.commission_bps,
  vo.commission_agreed_at,
  vo.risk_score,
  case
    when vo.current_step = 'completed' then 100
    when vo.current_step = 'commission_agreement' then 85
    when vo.current_step = 'store_setup' then 70
    when vo.current_step = 'bank_details' then 55
    when vo.current_step = 'kyc_documents' then 40
    when vo.current_step = 'basic_info' then 20
    else 0
  end as progress_pct
from public.vendors v
left join public.vendor_onboarding vo on vo.vendor_id = v.id;

-- =====================================================================
-- 7. USAGE EVENTS (For metering & overage billing)
-- =====================================================================

create table if not exists public.usage_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  subscription_id uuid not null references public.organization_subscriptions(id) on delete cascade,

  metric public.usage_metric not null,
  quantity integer not null default 1 check (quantity > 0),
  unit text not null default 'count',  -- 'count', 'gb', 'mb', 'request'

  -- Context
  resource_type text,  -- 'product', 'service', 'order', 'api_call', 'download'
  resource_id uuid,
  vendor_id uuid references public.vendors(id) on delete set null,

  -- Billing
  billable boolean not null default true,
  billed_at timestamptz,
  invoice_id uuid references public.invoices(id) on delete set null,

  metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists usage_events_org_metric_time_idx
  on public.usage_events(organization_id, metric, occurred_at desc);
create index if not exists usage_events_billing_idx
  on public.usage_events(billable, billed_at) where billable = true and billed_at is null;

-- =====================================================================
-- 8. ADMIN AUDIT & IMPERSONATION (For operations team)
-- =====================================================================

create table if not exists public.admin_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id) on delete restrict,
  action text not null,  -- 'impersonate', 'suspend_vendor', 'change_plan', 'refund', 'kyc_approve', etc.
  target_type text not null,  -- 'organization', 'vendor', 'subscription', 'invoice', 'user'
  target_id uuid not null,
  reason text not null,
  before_state jsonb,
  after_state jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists admin_actions_actor_idx
  on public.admin_actions(actor_id, created_at desc);
create index if not exists admin_actions_target_idx
  on public.admin_actions(target_type, target_id, created_at desc);

-- Impersonation sessions (short-lived, audited)
create table if not exists public.impersonation_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles(id) on delete restrict,
  target_user_id uuid not null references public.profiles(id) on delete restrict,
  target_organization_id uuid references public.organizations(id) on delete cascade,
  reason text not null,
  started_at timestamptz not null default timezone('utc', now()),
  ended_at timestamptz,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,

  check (expires_at > started_at),
  check (ended_at is null or ended_at >= started_at)
);

create index if not exists impersonation_sessions_active_idx
  on public.impersonation_sessions(admin_id, ended_at) where ended_at is null;

-- =====================================================================
-- 9. RLS POLICIES FOR NEW TABLES
-- =====================================================================

-- Enable RLS on all new tables
alter table public.subscription_plans enable row level security;
alter table public.organization_subscriptions enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
alter table public.payment_methods enable row level security;
alter table public.vendor_onboarding enable row level security;
alter table public.usage_events enable row level security;
alter table public.admin_actions enable row level security;
alter table public.impersonation_sessions enable row level security;

-- Subscription plans: public read (active/public), staff manage
create policy subscription_plans_public on public.subscription_plans
  for select using (is_active = true and is_public = true or public.is_platform_staff());
create policy subscription_plans_staff on public.subscription_plans
  for all using (public.is_platform_staff()) with check (public.is_platform_staff());

-- Organization subscriptions: org admins + platform staff
create policy org_subscriptions_select on public.organization_subscriptions
  for select using (public.is_org_admin(organization_id) or public.is_platform_staff());
create policy org_subscriptions_manage on public.organization_subscriptions
  for all using (public.is_platform_staff()) with check (public.is_platform_staff());

-- Invoices: org admins (read), platform staff (all)
create policy invoices_org_admin on public.invoices
  for select using (public.is_org_admin(organization_id) or public.is_platform_staff());
create policy invoices_staff on public.invoices
  for all using (public.is_platform_staff()) with check (public.is_platform_staff());

-- Invoice items: same as invoices
create policy invoice_items_org_admin on public.invoice_items
  for select using (
    exists (select 1 from public.invoices i where i.id = invoice_id and public.is_org_admin(i.organization_id))
    or public.is_platform_staff()
  );
create policy invoice_items_staff on public.invoice_items
  for all using (public.is_platform_staff()) with check (public.is_platform_staff());

-- Payment methods: org admins only (sensitive)
create policy payment_methods_org_admin on public.payment_methods
  for all using (public.is_org_admin(organization_id) or public.is_platform_staff())
  with check (public.is_org_admin(organization_id) or public.is_platform_staff());

-- Vendor onboarding: vendor owner + platform staff
create policy vendor_onboarding_owner_staff on public.vendor_onboarding
  for select using (public.is_vendor_owner(vendor_id) or public.is_platform_staff());
create policy vendor_onboarding_manage on public.vendor_onboarding
  for all using (public.is_platform_staff()) with check (public.is_platform_staff());

-- Usage events: org admins + platform staff
create policy usage_events_org_admin on public.usage_events
  for select using (public.is_org_admin(organization_id) or public.is_platform_staff());
create policy usage_events_staff on public.usage_events
  for all using (public.is_platform_staff()) with check (public.is_platform_staff());

-- Admin actions: platform staff only (audit trail)
create policy admin_actions_staff on public.admin_actions
  for select using (public.is_platform_staff());
create policy admin_actions_insert_staff on public.admin_actions
  for insert with check (public.is_platform_staff());

-- Impersonation sessions: platform staff only
create policy impersonation_staff on public.impersonation_sessions
  for all using (public.is_platform_staff()) with check (public.is_platform_staff());

-- =====================================================================
-- 10. HELPER FUNCTIONS FOR ADMIN OPERATIONS
-- =====================================================================

-- Record admin action with audit trail
create or replace function public.record_admin_action(
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_reason text,
  p_before_state jsonb default null,
  p_after_state jsonb default null
)
returns uuid
language plpgsql
security definer set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_platform_staff() then
    raise exception 'platform staff only' using errcode = '42501';
  end if;

  insert into public.admin_actions(actor_id, action, target_type, target_id, reason, before_state, after_state, ip_address, user_agent)
  values (auth.uid(), p_action, p_target_type, p_target_id, p_reason, p_before_state, p_after_state, inet_client_addr(), current_setting('request.user_agent', true))
  returning id into v_id;

  return v_id;
end;
$$;

-- Change organization subscription plan (with proration logic placeholder)
create or replace function public.change_org_plan(
  p_organization_id uuid,
  p_new_plan_id uuid,
  p_reason text,
  p_prorate boolean default true
)
returns public.organization_subscriptions
language plpgsql
security definer set search_path = public
as $$
declare
  v_sub public.organization_subscriptions;
  v_old_plan_id uuid;
  v_new_plan public.subscription_plans;
begin
  if not public.is_platform_staff() then
    raise exception 'platform staff only' using errcode = '42501';
  end if;

  select * into v_sub from public.organization_subscriptions where organization_id = p_organization_id for update;
  if not found then raise exception 'subscription not found' using errcode = 'P0002'; end if;

  v_old_plan_id := v_sub.plan_id;
  select * into v_new_plan from public.subscription_plans where id = p_new_plan_id;
  if not found then raise exception 'plan not found' using errcode = 'P0002'; end if;

  -- Record admin action
  perform public.record_admin_action(
    'change_plan', 'subscription', v_sub.id, p_reason,
    jsonb_build_object('old_plan_id', v_old_plan_id, 'old_plan_code', (select code from public.subscription_plans where id = v_old_plan_id)),
    jsonb_build_object('new_plan_id', p_new_plan_id, 'new_plan_code', v_new_plan.code, 'prorate', p_prorate)
  );

  update public.organization_subscriptions
  set plan_id = p_new_plan_id,
      updated_at = timezone('utc', now())
  where id = v_sub.id
  returning * into v_sub;

  return v_sub;
end;
$$;

-- Suspend/Reactivate vendor (by platform staff)
create or replace function public.set_vendor_status(
  p_vendor_id uuid,
  p_new_status text,
  p_reason text
)
returns public.vendors
language plpgsql
security definer set search_path = public
as $$
declare
  v_vendor public.vendors;
  v_old_status text;
begin
  if not public.is_platform_staff() then
    raise exception 'platform staff only' using errcode = '42501';
  end if;

  if p_new_status not in ('pending', 'under_review', 'approved', 'rejected', 'suspended', 'offboarded') then
    raise exception 'invalid vendor status' using errcode = '22023';
  end if;

  select * into v_vendor from public.vendors where id = p_vendor_id for update;
  if not found then raise exception 'vendor not found' using errcode = 'P0002'; end if;

  v_old_status := v_vendor.status;

  perform public.record_admin_action(
    'set_vendor_status', 'vendor', p_vendor_id, p_reason,
    jsonb_build_object('old_status', v_old_status),
    jsonb_build_object('new_status', p_new_status)
  );

  update public.vendors
  set status = p_new_status,
      updated_at = timezone('utc', now())
  where id = p_vendor_id
  returning * into v_vendor;

  return v_vendor;
end;
$$;

-- Approve/Reject KYC
create or replace function public.review_vendor_kyc(
  p_vendor_id uuid,
  p_approve boolean,
  p_reason text
)
returns public.vendor_onboarding
language plpgsql
security definer set search_path = public
as $$
declare
  v_onboarding public.vendor_onboarding;
  v_new_status public.kyc_status;
begin
  if not public.is_platform_staff() then
    raise exception 'platform staff only' using errcode = '42501';
  end if;

  select * into v_onboarding from public.vendor_onboarding where vendor_id = p_vendor_id for update;
  if not found then raise exception 'vendor onboarding not found' using errcode = 'P0002'; end if;

  v_new_status := case when p_approve then 'approved' else 'rejected' end;

  perform public.record_admin_action(
    'review_kyc', 'vendor_onboarding', v_onboarding.id, p_reason,
    jsonb_build_object('old_kyc_status', v_onboarding.kyc_status),
    jsonb_build_object('new_kyc_status', v_new_status)
  );

  update public.vendor_onboarding
  set kyc_status = v_new_status,
      kyc_reviewed_at = timezone('utc', now()),
      kyc_reviewed_by = auth.uid(),
      kyc_rejection_reason = case when p_approve then null else p_reason end,
      current_step = case when p_approve then 'bank_details' else 'kyc_documents' end,
      updated_at = timezone('utc', now())
  where vendor_id = p_vendor_id
  returning * into v_onboarding;

  -- If approved, also update vendor status
  if p_approve then
    update public.vendors
    set status = 'approved',
        verification_status = 'verified',
        updated_at = timezone('utc', now())
    where id = p_vendor_id;
  else
    update public.vendors
    set status = 'rejected',
        verification_status = 'rejected',
        updated_at = timezone('utc', now())
    where id = p_vendor_id;
  end if;

  return v_onboarding;
end;
$$;

-- =====================================================================
-- 11. ANALYTICS VIEWS (For admin dashboard reports)
-- =====================================================================

-- Organization health overview
create or replace view public.org_health_overview as
select
  o.id as organization_id,
  o.name as organization_name,
  o.status as organization_status,
  os.status as subscription_status,
  sp.tier as plan_tier,
  sp.code as plan_code,
  os.current_period_end,
  os.trial_ends_at,
  os.cancelled_at,
  -- Usage vs limits
  coalesce(os.usage->>'products_published', '0')::integer as products_used,
  public.get_org_limit(o.id, 'products_published') as products_limit,
  coalesce(os.usage->>'storage_gb', '0')::numeric as storage_used_gb,
  public.get_org_limit(o.id, 'storage_gb') as storage_limit_gb,
  coalesce(os.usage->>'staff_seats', '0')::integer as seats_used,
  public.get_org_limit(o.id, 'staff_seats') as seats_limit,
  -- Financial
  (select count(*) from public.invoices i where i.organization_id = o.id and i.status = 'open') as open_invoices,
  (select sum(amount_due_minor) from public.invoices i where i.organization_id = o.id and i.status = 'open') as total_due_minor,
  -- Vendor count
  (select count(*) from public.vendors v where v.organization_id = o.id) as vendor_count,
  (select count(*) from public.vendors v where v.organization_id = o.id and v.status = 'approved') as approved_vendors,
  -- Member count
  (select count(*) from public.organization_members om where om.organization_id = o.id and om.status = 'active') as active_members
from public.organizations o
left join public.organization_subscriptions os on os.organization_id = o.id
left join public.subscription_plans sp on sp.id = os.plan_id;

-- Platform-wide metrics (for admin dashboard)
create or replace view public.platform_metrics as
select
  (select count(*) from public.organizations where status = 'active') as active_organizations,
  (select count(*) from public.organization_subscriptions where status in ('trialing', 'active')) as active_subscriptions,
  (select count(*) from public.organization_subscriptions where status = 'trialing') as trialing_subscriptions,
  (select count(*) from public.organization_subscriptions where status = 'past_due') as past_due_subscriptions,
  (select count(*) from public.vendors where status = 'approved') as approved_vendors,
  (select count(*) from public.vendors where status = 'pending') as pending_vendors,
  (select count(*) from public.orders where status = 'paid' and created_at >= now() - interval '30 days') as paid_orders_30d,
  (select sum(total_minor) from public.orders where status = 'paid' and created_at >= now() - interval '30 days') as revenue_minor_30d,
  (select sum(commission_minor) from public.orders where status = 'paid' and created_at >= now() - interval '30 days') as platform_commission_minor_30d,
  (select count(*) from public.support_tickets where status in ('open', 'pending')) as open_support_tickets,
  (select count(*) from public.disputes where status in ('open', 'under_review')) as open_disputes,
  (select count(*) from public.refund_requests where status in ('requested', 'under_review')) as pending_refunds;

-- Monthly recurring revenue (MRR) approximation
create or replace view public.mrr_breakdown as
select
  sp.tier,
  sp.billing_interval,
  count(os.id) as subscription_count,
  sum(sp.price_minor / case sp.billing_interval when 'monthly' then 1 when 'quarterly' then 3 when 'yearly' then 12 end) as mrr_minor
from public.organization_subscriptions os
join public.subscription_plans sp on sp.id = os.plan_id
where os.status in ('active', 'trialing')
group by sp.tier, sp.billing_interval
order by sp.tier, sp.billing_interval;

-- =====================================================================
-- 12. TIMESTAMP TRIGGERS
-- =====================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'subscription_plans', 'organization_subscriptions', 'invoices', 'invoice_items',
    'payment_methods', 'vendor_onboarding', 'usage_events', 'admin_actions', 'impersonation_sessions'
  ]
  loop
    execute format('drop trigger if exists %I_updated_at on public.%I', t, t);
    execute format('create trigger %I_updated_at before update on public.%I for each row execute procedure public.set_updated_at()', t, t);
  end loop;
end;
$$;

-- =====================================================================
-- 13. COMMENTS FOR DOCUMENTATION
-- =====================================================================

comment on table public.subscription_plans is 'Catalog of available subscription tiers and billing intervals';
comment on table public.organization_subscriptions is 'Active subscription per organization with usage tracking';
comment on table public.invoices is 'Billing invoices for subscriptions and overages';
comment on table public.invoice_items is 'Line items for invoice breakdown';
comment on table public.payment_methods is 'Stored payment methods per organization (tokenized, no raw card data)';
comment on table public.vendor_onboarding is 'Extended KYC and onboarding workflow for vendors';
comment on table public.usage_events is 'Metered usage events for billing and limit enforcement';
comment on table public.admin_actions is 'Audit log of all platform staff actions';
comment on table public.impersonation_sessions is 'Short-lived impersonation sessions for support/debugging';

comment on column public.organization_subscriptions.usage is 'Denormalized usage counters for quick limit checks: {"products_published": 12, "storage_gb": 3.5, "staff_seats": 3}';
comment on column public.organization_subscriptions.custom_limits is 'Platform-level limit overrides for enterprise/custom deals';
comment on column public.organization_subscriptions.custom_features is 'Platform-level feature overrides for enterprise/custom deals';