-- ============================================================================
-- Migration:politiques RLS وأذونات الوصول (نسخة مصححة)
-- المنصة: alassli Platform
-- التاريخ: 17 ديسمبر 2026
-- ملاحظة:这个文件 يُطبق مرة واحدة على Supabase؛ جميع الجمل idempotent.
-- ============================================================================

-- 1) التأكد من تفعيل RLS على الجداول الحساسة الموجودة فعلياً
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles','organizations','organization_members','platform_roles',
    'vendors','vendor_stores','products','services','carts','orders',
    'invoices','invoice_items','conversations','conversation_members',
    'messages','support_tickets','notifications','organization_subscriptions'
  ] loop
    if exists (select 1 from pg_tables where schemaname = 'public' and tablename = t) then
      execute format('alter table public.%I enable row level security', t);
    end if;
  end loop;
end $$;

-- 2) عمود البريد في الملف الشخصي (يستخدمه البحث عن جهة اتصال)
alter table public.profiles add column if not exists email text;

update public.profiles p
   set email = u.email
  from auth.users u
 where p.id = u.id
   and p.email is distinct from u.email;

create unique index if not exists profiles_email_unique
  on public.profiles (lower(email))
  where email is not null;

create index if not exists profiles_role_region_idx
  on public.profiles (account_status, locale);

-- 3) تحديث دالة إنشاء الملف الشخصي لتحفظ الاسم والبريد
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = 'public'
as $function$
begin
  insert into public.profiles (id, display_name, email, locale)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email, ''),
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'locale', ''), 'ar')
  )
  on conflict (id) do update
    set display_name = excluded.display_name,
        email = excluded.email,
        updated_at = timezone('utc', now());
  return new;
end;
$function$;

-- 4) سحب صلاحيات التعديل المباشرة من anon مع الإبقاء على القراءة العامة للكتالوج
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles','organizations','organization_members','platform_roles',
    'vendors','vendor_stores','products','services','carts','orders',
    'invoices','invoice_items','conversations','conversation_members',
    'messages','support_tickets','notifications','organization_subscriptions'
  ] loop
    if exists (select 1 from pg_tables where schemaname = 'public' and tablename = t) then
      execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from anon', t);
    end if;
  end loop;
end $$;

grant select on public.products, public.services, public.categories, public.service_packages to anon;
grant select, insert, update on public.profiles, public.organizations, public.organization_members to authenticated;
grant select, insert on public.support_tickets, public.conversations, public.conversation_members, public.messages to authenticated;
grant select on public.invoices, public.invoice_items, public.notifications to authenticated;

-- 5) سياسات قراءة آمنة للملف الشخصي (المستخدم أو موظفو المنصة فقط)
drop policy if exists profiles_self_select on public.profiles;
create policy profiles_self_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_platform_staff());

drop policy if exists profiles_self_update on public.profiles;
create policy profiles_self_update on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_platform_staff())
  with check (id = auth.uid() or public.is_platform_staff());

-- نهاية الهجرة
