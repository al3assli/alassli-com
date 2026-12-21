-- ============================================================================
-- Migration: المحادثات المباشرة وأرقام الفواتير
-- المنصة: alassli Platform
-- التاريخ: 17 ديسمبر 2026
-- ============================================================================

-- 1) السماح بمحادثات مباشرة (بدون طلب أو مشروع) للتواصل مع العملاء والدعم
alter table public.conversations drop constraint if exists conversations_check;
alter table public.conversations add column if not exists subject text;

-- 2) دالة توليد أرقام الفواتير التسلسلية (تُستخدم من الخادم عبر service role)
create or replace function public.next_invoice_number()
returns text
language sql
volatile
security definer
set search_path = 'public'
as $function$
  select 'INV-' || to_char(timezone('utc', now()), 'YYYYMMDD') || '-' ||
         lpad(nextval('public.invoice_number_seq')::text, 6, '0');
$function$;

grant execute on function public.next_invoice_number() to authenticated, service_role;

-- 3) سياسة تحديث للتذاكر: الموظفون يديرون الحالة والتعيين
drop policy if exists support_tickets_staff_update on public.support_tickets;
create policy support_tickets_staff_update on public.support_tickets
  for update to authenticated
  using (public.is_platform_staff())
  with check (public.is_platform_staff());

-- نهاية الهجرة
