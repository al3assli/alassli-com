-- alassli.com foundational schema — draft 0.1
-- Review and test in a disposable local Supabase project before production.
create extension if not exists pgcrypto;

create type public.vendor_status as enum ('pending','under_review','approved','rejected','suspended','offboarded');
create type public.listing_status as enum ('draft','submitted','under_review','published','rejected','suspended','archived');
create type public.order_status as enum ('draft','pending_payment','paid','in_progress','delivered','completed','cancelled','refund_requested','partially_refunded','refunded','disputed');
create type public.project_status as enum ('quoted','accepted','in_progress','delivered','completed','cancelled','disputed');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  phone text,
  locale text not null default 'ar',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.platform_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('customer','vendor','support','catalog_manager','finance','admin','super_admin')),
  granted_at timestamptz not null default now(),
  granted_by uuid references public.profiles(id),
  primary key (user_id, role)
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  legal_name text not null,
  display_name text not null,
  registration_number text,
  country_code char(2) not null default 'SA',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner','manager','member','finance','viewer')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references public.profiles(id),
  organization_id uuid references public.organizations(id),
  vendor_type text not null check (vendor_type in ('individual','company')),
  display_name text not null,
  status public.vendor_status not null default 'pending',
  verification_reference text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  check ((owner_user_id is not null) or (organization_id is not null))
);

create table public.vendor_stores (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null unique references public.vendors(id) on delete cascade,
  slug text not null unique,
  title text not null,
  description text,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.categories(id),
  slug text not null unique,
  name_ar text not null,
  name_en text,
  sort_order int not null default 0,
  is_active boolean not null default true
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid references public.vendors(id),
  category_id uuid references public.categories(id),
  slug text not null unique,
  title text not null,
  description text not null,
  status public.listing_status not null default 'draft',
  price_minor bigint not null check (price_minor >= 0),
  currency char(3) not null default 'SAR',
  tax_rate_bps int not null default 0 check (tax_rate_bps between 0 and 10000),
  license_type text,
  version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.product_assets (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  storage_path text not null,
  asset_kind text not null check (asset_kind in ('preview','download','documentation')),
  version text,
  created_at timestamptz not null default now()
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid references public.vendors(id),
  category_id uuid references public.categories(id),
  slug text not null unique,
  title text not null,
  description text not null,
  status public.listing_status not null default 'draft',
  pricing_model text not null check (pricing_model in ('fixed','starting_at','quote')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.service_packages (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id) on delete cascade,
  name text not null,
  description text,
  price_minor bigint not null check (price_minor >= 0),
  currency char(3) not null default 'SAR',
  delivery_days int check (delivery_days is null or delivery_days > 0),
  revisions_included int not null default 0 check (revisions_included >= 0),
  created_at timestamptz not null default now()
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_user_id uuid not null references public.profiles(id),
  organization_id uuid references public.organizations(id),
  status public.order_status not null default 'pending_payment',
  currency char(3) not null default 'SAR',
  subtotal_minor bigint not null default 0 check (subtotal_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null default 0 check (total_minor >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  vendor_id uuid references public.vendors(id),
  product_id uuid references public.products(id),
  service_id uuid references public.services(id),
  item_title_snapshot text not null,
  quantity int not null default 1 check (quantity > 0),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  commission_minor bigint not null default 0 check (commission_minor >= 0),
  vendor_net_minor bigint not null default 0 check (vendor_net_minor >= 0),
  currency char(3) not null default 'SAR',
  check (num_nonnulls(product_id, service_id) = 1)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider text not null,
  provider_payment_id text,
  status text not null check (status in ('created','pending','succeeded','failed','cancelled','partially_refunded','refunded')),
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null default 'SAR',
  idempotency_key text not null unique,
  raw_event_reference text,
  created_at timestamptz not null default now(),
  unique(provider, provider_payment_id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id),
  customer_user_id uuid not null references public.profiles(id),
  vendor_id uuid references public.vendors(id),
  title text not null,
  scope_of_work text not null,
  status public.project_status not null default 'quoted',
  target_date date,
  created_at timestamptz not null default now()
);

create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null,
  description text,
  sequence_no int not null,
  amount_minor bigint not null default 0 check (amount_minor >= 0),
  due_at timestamptz,
  status text not null default 'pending' check (status in ('pending','in_progress','submitted','accepted','rework','cancelled')),
  accepted_at timestamptz,
  unique(project_id, sequence_no)
);

create table public.deliverables (
  id uuid primary key default gen_random_uuid(),
  milestone_id uuid not null references public.milestones(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id),
  storage_path text not null,
  version_no int not null default 1,
  notes text,
  created_at timestamptz not null default now(),
  unique(milestone_id, version_no)
);

create table public.refund_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  requested_by uuid not null references public.profiles(id),
  amount_minor bigint not null check (amount_minor > 0),
  reason text not null,
  status text not null default 'submitted' check (status in ('submitted','under_review','approved','rejected','processed')),
  decision_note text,
  created_at timestamptz not null default now()
);

create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  opened_by uuid not null references public.profiles(id),
  reason text not null,
  status text not null default 'open' check (status in ('open','investigating','resolved','rejected','closed')),
  resolution text,
  created_at timestamptz not null default now()
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id),
  project_id uuid references public.projects(id),
  created_at timestamptz not null default now()
);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (conversation_id, user_id)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_user_id uuid not null references public.profiles(id),
  body text not null,
  created_at timestamptz not null default now()
);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id),
  reviewer_user_id uuid not null references public.profiles(id),
  vendor_id uuid references public.vendors(id),
  rating int not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  unique(order_item_id, reviewer_user_id)
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_user_id uuid references public.profiles(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index idx_orders_customer_created on public.orders(customer_user_id, created_at desc);
create index idx_orders_status_created on public.orders(status, created_at desc);
create index idx_products_status_category on public.products(status, category_id);
create index idx_services_status_category on public.services(status, category_id);
create index idx_projects_vendor_status on public.projects(vendor_id, status);
create index idx_messages_conversation_created on public.messages(conversation_id, created_at);
create index idx_vendor_status on public.vendors(status);

-- Enable RLS; production policies must be added and tested before exposing these tables.
alter table public.profiles enable row level security;
alter table public.platform_roles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.vendors enable row level security;
alter table public.vendor_stores enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_assets enable row level security;
alter table public.services enable row level security;
alter table public.service_packages enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.projects enable row level security;
alter table public.milestones enable row level security;
alter table public.deliverables enable row level security;
alter table public.refund_requests enable row level security;
alter table public.disputes enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.reviews enable row level security;
alter table public.audit_logs enable row level security;

-- Minimal self-profile policy only. Remaining policies are intentionally not
-- generated here: they depend on final ownership, vendor membership and admin
-- authorization rules. Do not expose tables until their policies are complete.
create policy "profiles_select_self" on public.profiles
for select to authenticated using (id = (select auth.uid()));

create policy "profiles_update_self" on public.profiles
for update to authenticated using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- Never grant client access to financial/admin tables without reviewed policies.
