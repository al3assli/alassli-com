-- alassli platform core
-- Review in local/staging before production. No secrets belong in migrations.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  display_name text not null default '',
  phone text,
  locale text not null default 'ar' check (locale in ('ar', 'en')),
  account_status text not null default 'active' check (account_status in ('active', 'suspended', 'pending_deletion')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.platform_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('operations', 'platform_admin', 'platform_owner')),
  created_at timestamptz not null default timezone('utc', now()),
  primary key (user_id, role)
);

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  legal_name text,
  registration_number text,
  status text not null default 'active' check (status in ('active', 'suspended', 'archived')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'member', 'accountant_viewer')),
  status text not null default 'active' check (status in ('invited', 'active', 'suspended', 'removed')),
  created_at timestamptz not null default timezone('utc', now()),
  primary key (organization_id, user_id)
);

create table if not exists public.vendors (
  id uuid primary key default gen_random_uuid(),
  owner_profile_id uuid references public.profiles(id) on delete restrict,
  organization_id uuid references public.organizations(id) on delete restrict,
  vendor_type text not null check (vendor_type in ('individual', 'company', 'platform')),
  display_name text not null,
  bio text,
  status text not null default 'pending' check (status in ('pending', 'under_review', 'approved', 'rejected', 'suspended', 'offboarded')),
  verification_status text not null default 'pending' check (verification_status in ('pending', 'in_review', 'verified', 'rejected')),
  commission_bps integer not null default 1500 check (commission_bps between 0 and 10000),
  payout_enabled boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  check ((vendor_type = 'individual' and owner_profile_id is not null and organization_id is null) or
         (vendor_type = 'company' and organization_id is not null) or
         (vendor_type = 'platform'))
);

create table if not exists public.vendor_stores (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null unique references public.vendors(id) on delete cascade,
  slug text not null unique,
  name text not null,
  description text,
  status text not null default 'draft' check (status in ('draft', 'published', 'suspended', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.categories(id) on delete restrict,
  slug text not null unique,
  name_ar text not null,
  name_en text,
  sort_order integer not null default 0,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid references public.vendors(id) on delete restrict,
  category_id uuid references public.categories(id) on delete restrict,
  slug text not null unique,
  title text not null,
  summary text,
  description text,
  price_minor bigint not null check (price_minor >= 0),
  currency text not null default 'SAR' check (currency = 'SAR'),
  tax_bps integer not null default 0 check (tax_bps between 0 and 10000),
  version integer not null default 1 check (version > 0),
  license_type text,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'under_review', 'published', 'rejected', 'suspended', 'archived')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.product_assets (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  storage_path text not null unique,
  asset_kind text not null default 'download' check (asset_kind in ('download', 'preview', 'documentation')),
  version integer not null default 1,
  byte_size bigint check (byte_size is null or byte_size >= 0),
  content_type text,
  checksum_sha256 text,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete restrict,
  category_id uuid references public.categories(id) on delete restrict,
  slug text not null unique,
  title text not null,
  summary text,
  description text,
  delivery_days integer check (delivery_days is null or delivery_days > 0),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'under_review', 'published', 'rejected', 'suspended', 'archived')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.service_packages (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id) on delete cascade,
  name text not null,
  description text,
  price_minor bigint not null check (price_minor >= 0),
  currency text not null default 'SAR' check (currency = 'SAR'),
  tax_bps integer not null default 0 check (tax_bps between 0 and 10000),
  delivery_days integer check (delivery_days is null or delivery_days > 0),
  version integer not null default 1 check (version > 0),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.carts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'converted', 'abandoned')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (customer_id, vendor_id, status)
);

create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.carts(id) on delete cascade,
  product_id uuid references public.products(id) on delete restrict,
  service_package_id uuid references public.service_packages(id) on delete restrict,
  quantity integer not null default 1 check (quantity between 1 and 1000),
  created_at timestamptz not null default timezone('utc', now()),
  check ((product_id is not null and service_package_id is null) or (product_id is null and service_package_id is not null))
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  organization_id uuid references public.organizations(id) on delete restrict,
  vendor_id uuid references public.vendors(id) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'pending_payment', 'paid', 'in_progress', 'delivered', 'completed', 'cancelled', 'refund_requested', 'partially_refunded', 'refunded', 'disputed')),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'authorized', 'paid', 'failed', 'partially_refunded', 'refunded', 'cancelled')),
  currency text not null default 'SAR' check (currency = 'SAR'),
  subtotal_minor bigint not null default 0 check (subtotal_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  commission_minor bigint not null default 0 check (commission_minor >= 0),
  total_minor bigint not null default 0 check (total_minor >= 0),
  idempotency_key text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (customer_id, idempotency_key)
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  product_id uuid references public.products(id) on delete restrict,
  service_id uuid references public.services(id) on delete restrict,
  service_package_id uuid references public.service_packages(id) on delete restrict,
  quantity integer not null check (quantity between 1 and 1000),
  title_snapshot text not null,
  unit_amount_minor_snapshot bigint not null check (unit_amount_minor_snapshot >= 0),
  subtotal_minor_snapshot bigint not null check (subtotal_minor_snapshot >= 0),
  tax_bps_snapshot integer not null check (tax_bps_snapshot between 0 and 10000),
  tax_minor_snapshot bigint not null check (tax_minor_snapshot >= 0),
  commission_bps_snapshot integer not null check (commission_bps_snapshot between 0 and 10000),
  commission_minor_snapshot bigint not null check (commission_minor_snapshot >= 0),
  currency_snapshot text not null default 'SAR' check (currency_snapshot = 'SAR'),
  catalog_version_snapshot integer not null default 1,
  license_snapshot text,
  created_at timestamptz not null default timezone('utc', now()),
  check ((product_id is not null and service_package_id is null) or (product_id is null and service_package_id is not null))
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider text not null,
  provider_payment_id text,
  status text not null default 'pending' check (status in ('pending', 'authorized', 'paid', 'failed', 'partially_refunded', 'refunded', 'cancelled')),
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null default 'SAR' check (currency = 'SAR'),
  raw_status text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (provider, provider_payment_id)
);

create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  payload jsonb not null,
  status text not null default 'received' check (status in ('received', 'processed', 'ignored', 'failed')),
  error_message text,
  received_at timestamptz not null default timezone('utc', now()),
  processed_at timestamptz,
  unique (provider, provider_event_id)
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete restrict,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  vendor_id uuid not null references public.vendors(id) on delete restrict,
  title text not null,
  brief text,
  status text not null default 'requested' check (status in ('requested', 'quoting', 'contracted', 'in_progress', 'delivered', 'completed', 'cancelled', 'disputed')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  position integer not null check (position > 0),
  title text not null,
  description text,
  amount_minor bigint not null default 0 check (amount_minor >= 0),
  due_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'submitted', 'accepted', 'rejected', 'cancelled')),
  acceptance_criteria text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (project_id, position)
);

create table if not exists public.deliverables (
  id uuid primary key default gen_random_uuid(),
  milestone_id uuid not null references public.milestones(id) on delete cascade,
  version integer not null default 1,
  title text not null,
  storage_path text,
  notes text,
  submitted_by uuid not null references public.profiles(id) on delete restrict,
  status text not null default 'submitted' check (status in ('submitted', 'accepted', 'changes_requested', 'rejected')),
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.ledger_accounts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  account_type text not null check (account_type in ('asset', 'liability', 'revenue', 'expense', 'equity')),
  currency text not null default 'SAR' check (currency = 'SAR'),
  active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  transaction_ref text not null,
  account_id uuid not null references public.ledger_accounts(id) on delete restrict,
  direction text not null check (direction in ('debit', 'credit')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'SAR' check (currency = 'SAR'),
  order_id uuid references public.orders(id) on delete restrict,
  payment_id uuid references public.payments(id) on delete restrict,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.commissions (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id) on delete restrict,
  vendor_id uuid not null references public.vendors(id) on delete restrict,
  rate_bps integer not null check (rate_bps between 0 and 10000),
  amount_minor bigint not null check (amount_minor >= 0),
  status text not null default 'pending' check (status in ('pending', 'eligible', 'paid', 'reversed')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.payouts (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete restrict,
  provider text,
  provider_payout_id text,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'SAR' check (currency = 'SAR'),
  status text not null default 'blocked_pending_provider' check (status in ('blocked_pending_provider', 'pending', 'processing', 'paid', 'failed', 'reversed')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.refund_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  requested_by uuid not null references public.profiles(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  reason text not null,
  evidence jsonb not null default '[]'::jsonb,
  status text not null default 'requested' check (status in ('requested', 'under_review', 'approved', 'rejected', 'processed')),
  decision_reason text,
  decided_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.disputes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  opened_by uuid not null references public.profiles(id) on delete restrict,
  reason text not null,
  evidence jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open', 'under_review', 'resolved_customer', 'resolved_vendor', 'closed')),
  resolution text,
  resolved_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete restrict,
  project_id uuid references public.projects(id) on delete restrict,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default timezone('utc', now()),
  check (order_id is not null or project_id is not null)
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete restrict,
  body text not null check (length(body) between 1 and 10000),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  reviewer_id uuid not null references public.profiles(id) on delete restrict,
  vendor_id uuid not null references public.vendors(id) on delete restrict,
  rating smallint not null check (rating between 1 and 5),
  body text,
  status text not null default 'published' check (status in ('published', 'hidden', 'reported')),
  created_at timestamptz not null default timezone('utc', now()),
  unique (order_id, reviewer_id)
);

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete restrict,
  order_id uuid references public.orders(id) on delete restrict,
  subject text not null,
  body text not null,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'pending', 'resolved', 'closed')),
  assigned_to uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  read_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.download_events (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.product_assets(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  ip_hash text,
  user_agent text,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  before_data jsonb,
  after_data jsonb,
  reason text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists products_public_idx on public.products(status, category_id, created_at desc);
create index if not exists services_public_idx on public.services(status, category_id, created_at desc);
create index if not exists products_vendor_idx on public.products(vendor_id, status);
create index if not exists services_vendor_idx on public.services(vendor_id, status);
create index if not exists orders_customer_idx on public.orders(customer_id, created_at desc);
create index if not exists orders_vendor_idx on public.orders(vendor_id, created_at desc);
create index if not exists order_items_order_idx on public.order_items(order_id);
create index if not exists ledger_entries_ref_idx on public.ledger_entries(transaction_ref);
create index if not exists messages_conversation_idx on public.messages(conversation_id, created_at);
create index if not exists downloads_user_idx on public.download_events(user_id, created_at desc);

-- Keep application profile creation tied to Supabase Auth.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, locale)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email, ''), 'ar')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.is_platform_staff()
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from public.platform_roles
    where user_id = auth.uid()
      and role in ('operations', 'platform_admin', 'platform_owner')
  );
$$;

create or replace function public.is_org_member(p_organization_id uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id
      and user_id = auth.uid()
      and status = 'active'
  );
$$;

create or replace function public.is_org_admin(p_organization_id uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id
      and user_id = auth.uid()
      and status = 'active'
      and role in ('owner', 'manager')
  );
$$;

create or replace function public.is_vendor_owner(p_vendor_id uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from public.vendors v
    left join public.organization_members om on om.organization_id = v.organization_id and om.user_id = auth.uid() and om.status = 'active'
    where v.id = p_vendor_id
      and (v.owner_profile_id = auth.uid() or om.role in ('owner', 'manager'))
  );
$$;

create or replace function public.is_conversation_member(p_conversation_id uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from public.conversation_members
    where conversation_id = p_conversation_id
      and user_id = auth.uid()
  );
$$;

create or replace function public.can_read_order(p_order_id uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select public.is_platform_staff() or exists (
    select 1 from public.orders o
    where o.id = p_order_id
      and (o.customer_id = auth.uid() or public.is_vendor_owner(o.vendor_id))
  );
$$;

create or replace function public.create_checkout_order(
  p_items jsonb,
  p_currency text default 'SAR',
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_customer_id uuid := auth.uid();
  v_existing public.orders;
  v_order public.orders;
  v_item jsonb;
  v_product public.products;
  v_service_package public.service_packages;
  v_service public.services;
  v_vendor_id uuid;
  v_commission_bps integer;
  v_quantity integer;
  v_subtotal bigint;
  v_tax bigint;
  v_commission bigint;
  v_item_id uuid;
begin
  if v_customer_id is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_currency <> 'SAR' then raise exception 'only SAR is enabled'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 120 then raise exception 'valid idempotency key is required'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then raise exception 'items must contain between 1 and 50 entries'; end if;

  select * into v_existing from public.orders where customer_id = v_customer_id and idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('order', to_jsonb(v_existing), 'replayed', true); end if;

  insert into public.orders(customer_id, status, payment_status, currency, idempotency_key)
  values (v_customer_id, 'pending_payment', 'pending', p_currency, p_idempotency_key)
  returning * into v_order;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_quantity := greatest(1, least(1000, coalesce((v_item->>'quantity')::integer, 1)));
    if v_item ? 'product_id' and nullif(v_item->>'product_id', '') is not null then
      select p.* into v_product from public.products p where p.id = (v_item->>'product_id')::uuid and p.status = 'published' and (p.vendor_id is null or exists (select 1 from public.vendors v where v.id = p.vendor_id and v.status = 'approved'));
      if not found then raise exception 'published product not found'; end if;
      v_vendor_id := v_product.vendor_id;
      select coalesce(commission_bps, 0) into v_commission_bps from public.vendors where id = v_vendor_id;
      v_subtotal := v_product.price_minor * v_quantity;
      v_tax := floor(v_subtotal * v_product.tax_bps / 10000.0)::bigint;
      v_commission := floor(v_subtotal * coalesce(v_commission_bps, 0) / 10000.0)::bigint;
      insert into public.order_items(order_id, product_id, quantity, title_snapshot, unit_amount_minor_snapshot, subtotal_minor_snapshot, tax_bps_snapshot, tax_minor_snapshot, commission_bps_snapshot, commission_minor_snapshot, currency_snapshot, catalog_version_snapshot, license_snapshot)
      values (v_order.id, v_product.id, v_quantity, v_product.title, v_product.price_minor, v_subtotal, v_product.tax_bps, v_tax, coalesce(v_commission_bps, 0), v_commission, v_product.currency, v_product.version, v_product.license_type)
      returning id into v_item_id;
    elsif v_item ? 'service_package_id' and nullif(v_item->>'service_package_id', '') is not null then
      select * into v_service_package from public.service_packages where id = (v_item->>'service_package_id')::uuid and status = 'active';
      if not found then raise exception 'active service package not found'; end if;
      select * into v_service from public.services where id = v_service_package.service_id and status = 'published';
      if not found then raise exception 'published service not found'; end if;
      v_vendor_id := v_service.vendor_id;
      select coalesce(commission_bps, 0) into v_commission_bps from public.vendors where id = v_vendor_id;
      v_subtotal := v_service_package.price_minor * v_quantity;
      v_tax := floor(v_subtotal * v_service_package.tax_bps / 10000.0)::bigint;
      v_commission := floor(v_subtotal * coalesce(v_commission_bps, 0) / 10000.0)::bigint;
      insert into public.order_items(order_id, service_id, service_package_id, quantity, title_snapshot, unit_amount_minor_snapshot, subtotal_minor_snapshot, tax_bps_snapshot, tax_minor_snapshot, commission_bps_snapshot, commission_minor_snapshot, currency_snapshot, catalog_version_snapshot)
      values (v_order.id, v_service.id, v_service_package.id, v_quantity, v_service.title || ' - ' || v_service_package.name, v_service_package.price_minor, v_subtotal, v_service_package.tax_bps, v_tax, coalesce(v_commission_bps, 0), v_commission, v_service_package.currency, v_service_package.version)
      returning id into v_item_id;
    else
      raise exception 'each item must reference product_id or service_package_id';
    end if;

    if v_order.vendor_id is null then
      update public.orders set vendor_id = v_vendor_id where id = v_order.id returning * into v_order;
    elsif v_order.vendor_id <> v_vendor_id then
      raise exception 'checkout must contain one vendor';
    end if;

    insert into public.commissions(order_item_id, vendor_id, rate_bps, amount_minor)
    values (v_item_id, v_vendor_id, coalesce(v_commission_bps, 0), v_commission);

    update public.orders
      set subtotal_minor = subtotal_minor + v_subtotal,
          tax_minor = tax_minor + v_tax,
          commission_minor = commission_minor + v_commission,
          total_minor = total_minor + v_subtotal + v_tax
      where id = v_order.id
      returning * into v_order;
  end loop;

  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data)
  values (v_customer_id, 'checkout_order_created', 'order', v_order.id, to_jsonb(v_order));

  return jsonb_build_object('order', to_jsonb(v_order), 'replayed', false);
end;
$$;

create or replace function public.transition_order(p_order_id uuid, p_to_status text)
returns public.orders
language plpgsql
security definer set search_path = public
as $$
declare
  v_order public.orders;
  v_from text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0002'; end if;
  if not public.can_read_order(p_order_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  v_from := v_order.status;
  if not (
    (v_from = 'draft' and p_to_status in ('pending_payment', 'cancelled')) or
    (v_from = 'pending_payment' and p_to_status in ('paid', 'cancelled')) or
    (v_from = 'paid' and p_to_status in ('in_progress', 'refund_requested', 'disputed', 'cancelled')) or
    (v_from = 'in_progress' and p_to_status in ('delivered', 'refund_requested', 'disputed')) or
    (v_from = 'delivered' and p_to_status in ('completed', 'refund_requested', 'disputed')) or
    (v_from = 'completed' and p_to_status in ('refund_requested', 'disputed')) or
    (v_from = 'refund_requested' and p_to_status in ('partially_refunded', 'refunded', 'disputed')) or
    (v_from = 'partially_refunded' and p_to_status in ('refunded', 'disputed')) or
    (v_from = 'disputed' and p_to_status in ('in_progress', 'partially_refunded', 'refunded', 'completed'))
  ) then raise exception 'invalid order transition % -> %', v_from, p_to_status; end if;

  update public.orders set status = p_to_status where id = p_order_id returning * into v_order;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data)
  values (auth.uid(), 'order_status_changed', 'order', p_order_id, jsonb_build_object('status', v_from), jsonb_build_object('status', p_to_status));
  return v_order;
end;
$$;

create or replace function public.create_download_grant(p_asset_id uuid)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_asset public.product_assets;
  v_order_id uuid;
  v_event_id uuid;
begin
  if v_user_id is null then raise exception 'authentication required' using errcode = '42501'; end if;
  select * into v_asset from public.product_assets where id = p_asset_id and is_active = true;
  if not found then raise exception 'asset not found' using errcode = 'P0002'; end if;
  select o.id into v_order_id
  from public.orders o
  join public.order_items oi on oi.order_id = o.id and oi.product_id = v_asset.product_id
  where o.customer_id = v_user_id and o.payment_status = 'paid' and o.status not in ('cancelled', 'refunded')
  order by o.created_at desc limit 1;
  if v_order_id is null then raise exception 'paid entitlement not found' using errcode = '42501'; end if;

  insert into public.download_events(asset_id, product_id, order_id, user_id)
  values (p_asset_id, v_asset.product_id, v_order_id, v_user_id)
  returning id into v_event_id;
  return jsonb_build_object('download_event_id', v_event_id, 'storage_path', v_asset.storage_path);
end;
$$;

create or replace function public.record_payment_webhook(p_provider text, p_event_id text, p_payload jsonb)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_id uuid;
  v_inserted boolean;
begin
  if p_provider is null or length(p_provider) > 64 or p_event_id is null or length(p_event_id) > 255 then raise exception 'invalid webhook identity'; end if;
  insert into public.webhook_events(provider, provider_event_id, payload)
  values (p_provider, p_event_id, coalesce(p_payload, '{}'::jsonb))
  on conflict (provider, provider_event_id) do nothing
  returning id into v_id;
  v_inserted := v_id is not null;
  if not v_inserted then
    select id into v_id from public.webhook_events where provider = p_provider and provider_event_id = p_event_id;
  end if;
  return jsonb_build_object('webhook_event_id', v_id, 'replayed', not v_inserted, 'status', case when v_inserted then 'received' else 'already_received' end);
end;
$$;

-- Timestamp triggers.
do $$
declare
  t text;
begin
  foreach t in array array['profiles','organizations','vendors','vendor_stores','categories','products','services','service_packages','carts','orders','payments','projects','milestones','commissions','payouts','refund_requests','disputes','support_tickets']
  loop
    execute format('drop trigger if exists %I_updated_at on public.%I', t, t);
    execute format('create trigger %I_updated_at before update on public.%I for each row execute procedure public.set_updated_at()', t, t);
  end loop;
end;
$$;

-- RLS: all client-visible tables are protected. Financial/audit tables intentionally have no client policies.

do $$
declare
  t text;
begin
  foreach t in array array['profiles','platform_roles','organizations','organization_members','vendors','vendor_stores','categories','products','product_assets','services','service_packages','carts','cart_items','orders','order_items','payments','webhook_events','projects','milestones','deliverables','ledger_accounts','ledger_entries','commissions','payouts','refund_requests','disputes','conversations','conversation_members','messages','reviews','support_tickets','notifications','download_events','audit_logs']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

create policy profiles_select on public.profiles for select using (id = auth.uid() or public.is_platform_staff());
create policy profiles_update on public.profiles for update using (id = auth.uid() or public.is_platform_staff()) with check (id = auth.uid() or public.is_platform_staff());
create policy organizations_select on public.organizations for select using (public.is_org_member(id) or public.is_platform_staff());
create policy organizations_insert on public.organizations for insert with check (auth.uid() is not null);
create policy organizations_update on public.organizations for update using (public.is_org_admin(id) or public.is_platform_staff()) with check (public.is_org_admin(id) or public.is_platform_staff());
create policy organization_members_select on public.organization_members for select using (user_id = auth.uid() or public.is_org_member(organization_id) or public.is_platform_staff());
create policy organization_members_manage on public.organization_members for all using (public.is_org_admin(organization_id) or public.is_platform_staff()) with check (public.is_org_admin(organization_id) or public.is_platform_staff());

create policy vendors_public_or_owner on public.vendors for select using (status = 'approved' or public.is_vendor_owner(id) or public.is_platform_staff());
create policy vendors_apply on public.vendors for insert with check (owner_profile_id = auth.uid() or public.is_platform_staff());
create policy vendors_update_owner_or_staff on public.vendors for update using (public.is_vendor_owner(id) or public.is_platform_staff()) with check (public.is_platform_staff() or (public.is_vendor_owner(id) and status in ('pending', 'under_review')));
create policy vendor_stores_public_or_owner on public.vendor_stores for select using (status = 'published' or public.is_vendor_owner(vendor_id) or public.is_platform_staff());
create policy vendor_stores_manage on public.vendor_stores for all using (public.is_vendor_owner(vendor_id) or public.is_platform_staff()) with check (public.is_platform_staff() or (public.is_vendor_owner(vendor_id) and status <> 'published'));

create policy categories_public on public.categories for select using (status = 'active' or public.is_platform_staff());
create policy categories_staff on public.categories for all using (public.is_platform_staff()) with check (public.is_platform_staff());
create policy products_public_or_owner on public.products for select using (status = 'published' or public.is_vendor_owner(vendor_id) or public.is_platform_staff());
create policy products_manage on public.products for all using (public.is_vendor_owner(vendor_id) or public.is_platform_staff()) with check (public.is_platform_staff() or (public.is_vendor_owner(vendor_id) and status <> 'published'));
create policy product_assets_owner_or_staff on public.product_assets for select using (public.is_vendor_owner((select vendor_id from public.products p where p.id = product_id)) or public.is_platform_staff());
create policy product_assets_manage on public.product_assets for all using (public.is_vendor_owner((select vendor_id from public.products p where p.id = product_id)) or public.is_platform_staff()) with check (public.is_vendor_owner((select vendor_id from public.products p where p.id = product_id)) or public.is_platform_staff());
create policy services_public_or_owner on public.services for select using (status = 'published' or public.is_vendor_owner(vendor_id) or public.is_platform_staff());
create policy services_manage on public.services for all using (public.is_vendor_owner(vendor_id) or public.is_platform_staff()) with check (public.is_platform_staff() or (public.is_vendor_owner(vendor_id) and status <> 'published'));
create policy service_packages_public_or_owner on public.service_packages for select using (status = 'active' or public.is_vendor_owner((select vendor_id from public.services s where s.id = service_id)) or public.is_platform_staff());
create policy service_packages_manage on public.service_packages for all using (public.is_vendor_owner((select vendor_id from public.services s where s.id = service_id)) or public.is_platform_staff()) with check (public.is_vendor_owner((select vendor_id from public.services s where s.id = service_id)) or public.is_platform_staff());

create policy carts_owner on public.carts for all using (customer_id = auth.uid() or public.is_platform_staff()) with check (customer_id = auth.uid() or public.is_platform_staff());
create policy cart_items_owner on public.cart_items for all using (exists (select 1 from public.carts c where c.id = cart_id and (c.customer_id = auth.uid() or public.is_platform_staff()))) with check (exists (select 1 from public.carts c where c.id = cart_id and (c.customer_id = auth.uid() or public.is_platform_staff())));
create policy orders_participant on public.orders for select using (customer_id = auth.uid() or public.is_vendor_owner(vendor_id) or public.is_platform_staff());
create policy orders_staff_manage on public.orders for all using (public.is_platform_staff()) with check (public.is_platform_staff());
create policy order_items_participant on public.order_items for select using (public.can_read_order(order_id));
create policy payments_participant on public.payments for select using (exists (select 1 from public.orders o where o.id = order_id and public.can_read_order(o.id)));

create policy projects_participant on public.projects for select using (customer_id = auth.uid() or public.is_vendor_owner(vendor_id) or public.is_platform_staff());
create policy projects_create_participant on public.projects for insert with check (customer_id = auth.uid() or public.is_platform_staff());
create policy milestones_participant on public.milestones for select using (exists (select 1 from public.projects p where p.id = project_id and (p.customer_id = auth.uid() or public.is_vendor_owner(p.vendor_id) or public.is_platform_staff())));
create policy deliverables_participant on public.deliverables for select using (exists (select 1 from public.milestones m join public.projects p on p.id = m.project_id where m.id = milestone_id and (p.customer_id = auth.uid() or public.is_vendor_owner(p.vendor_id) or public.is_platform_staff())));

create policy conversations_member on public.conversations for select using (public.is_conversation_member(id) or public.is_platform_staff());
create policy conversation_members_member on public.conversation_members for select using (user_id = auth.uid() or public.is_conversation_member(conversation_id) or public.is_platform_staff());
create policy messages_member on public.messages for select using (public.is_conversation_member(conversation_id) or public.is_platform_staff());
create policy messages_send_member on public.messages for insert with check (sender_id = auth.uid() and public.is_conversation_member(conversation_id));
create policy reviews_public on public.reviews for select using (status = 'published' or reviewer_id = auth.uid() or public.is_platform_staff());
create policy reviews_create_eligible on public.reviews for insert with check (reviewer_id = auth.uid() and exists (select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid() and o.status = 'completed' and o.vendor_id = reviews.vendor_id));
create policy support_requester_or_staff on public.support_tickets for select using (requester_id = auth.uid() or assigned_to = auth.uid() or public.is_platform_staff());
create policy support_create on public.support_tickets for insert with check (requester_id = auth.uid());
create policy notifications_owner on public.notifications for select using (user_id = auth.uid());
create policy notifications_update_owner on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy download_events_owner on public.download_events for select using (user_id = auth.uid() or public.is_platform_staff());

-- Seed-safe account names used by future ledger adapters.
insert into public.ledger_accounts(code, name, account_type) values
  ('cash_clearing', 'Cash clearing', 'asset'),
  ('platform_revenue', 'Platform revenue', 'revenue'),
  ('vendor_payable', 'Vendor payable', 'liability'),
  ('tax_payable', 'Tax payable', 'liability'),
  ('payment_fees', 'Payment gateway fees', 'expense')
on conflict (code) do nothing;
