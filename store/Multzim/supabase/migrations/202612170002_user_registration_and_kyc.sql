-- ============================================================================
-- Migration: طلبات التسجيل والتحقق من المستندات (KYC)
-- المنصة: alassli Platform
-- التاريخ: 17 ديسمبر 2026
-- ملاحظة: الجداول تُدار من الخادم عبر service role؛ سياسات القراءة للمستخدم/الإدارة فقط.
-- ============================================================================

create table if not exists public.registration_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null,
  phone text,
  role text not null check (role in ('customer','vendor','developer')),
  plan_code text,
  status text not null default 'approved' check (status in ('pending','under_review','approved','rejected')),
  rejection_reason text,
  region text not null default 'saudi_arabia',
  commercial_register_number text,
  freelance_document_number text,
  developer_proof_url text,
  documents_submitted boolean not null default false,
  documents_verified boolean not null default false,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.kyc_documents (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registration_requests(id) on delete cascade,
  document_type text not null check (document_type in (
    'commercial_register','freelance_document','developer_proof','id_card','other'
  )),
  file_url text not null,
  file_name text,
  file_size integer,
  mime_type text,
  is_verified boolean not null default false,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  uploaded_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.developer_proofs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  github_url text,
  portfolio_url text,
  experience_years integer,
  skills text[] not null default '{}',
  proof_description text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.registration_requests enable row level security;
alter table public.kyc_documents enable row level security;
alter table public.developer_proofs enable row level security;

-- القراءة: صاحب الطلب أو موظفو المنصة فقط. الكتابة تتم من الخادم عبر service role.
drop policy if exists registration_requests_read on public.registration_requests;
create policy registration_requests_read on public.registration_requests
  for select to authenticated
  using (user_id = auth.uid() or public.is_platform_staff());

drop policy if exists registration_requests_staff_manage on public.registration_requests;
create policy registration_requests_staff_manage on public.registration_requests
  for all to authenticated
  using (public.is_platform_staff())
  with check (public.is_platform_staff());

drop policy if exists kyc_documents_read on public.kyc_documents;
create policy kyc_documents_read on public.kyc_documents
  for select to authenticated
  using (
    public.is_platform_staff()
    or exists (
      select 1 from public.registration_requests r
      where r.id = kyc_documents.registration_id and r.user_id = auth.uid()
    )
  );

drop policy if exists kyc_documents_staff_manage on public.kyc_documents;
create policy kyc_documents_staff_manage on public.kyc_documents
  for all to authenticated
  using (public.is_platform_staff())
  with check (public.is_platform_staff());

drop policy if exists developer_proofs_owner on public.developer_proofs;
create policy developer_proofs_owner on public.developer_proofs
  for all to authenticated
  using (user_id = auth.uid() or public.is_platform_staff())
  with check (user_id = auth.uid() or public.is_platform_staff());

create index if not exists registration_requests_user_idx on public.registration_requests(user_id);
create index if not exists registration_requests_email_idx on public.registration_requests(email);
create index if not exists registration_requests_status_idx on public.registration_requests(status);
create index if not exists kyc_documents_registration_idx on public.kyc_documents(registration_id);
create index if not exists developer_proofs_user_idx on public.developer_proofs(user_id);

-- نهاية الهجرة
