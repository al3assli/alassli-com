-- alassli platform — Fix scheduled jobs migration
-- Corrects 202612150003_scheduled_jobs.sql:
--   1. scheduled_jobs had no `command` column but register_cron_job inserted into it
--   2. register_cron_job scheduled each job twice and used the 2-arg cron.schedule()
--      (which returns a job id, not next_run_at)
--   3. sync_job_next_run() read a non-existent cron.job.next_run column
--   4. job functions used invoices_id_seq, but invoices.id is uuid (no such sequence)

-- =====================================================================
-- 1. MISSING COLUMN
-- =====================================================================

alter table public.scheduled_jobs add column if not exists command text;

-- =====================================================================
-- 2. CORRECT register_cron_job
-- =====================================================================

create or replace function public.register_cron_job(
  p_job_name text,
  p_cron_schedule text,
  p_command text,
  p_job_type public.job_type,
  p_payload jsonb default '{}'::jsonb,
  p_enabled boolean default true
) returns uuid
language plpgsql
security definer set search_path = public
as $$
declare
  v_job_id uuid;
begin
  insert into public.scheduled_jobs (job_name, cron_schedule, command, job_type, payload, enabled, next_run_at)
  values (p_job_name, p_cron_schedule, p_command, p_job_type, p_payload, p_enabled, null)
  on conflict (job_name) do update set
    cron_schedule = excluded.cron_schedule,
    command = excluded.command,
    job_type = excluded.job_type,
    payload = excluded.payload,
    enabled = excluded.enabled,
    updated_at = timezone('utc', now())
  returning id into v_job_id;

  -- pg_cron has no public "next run" column; avoid the broken sync helper.
  -- Re-schedule atomically so re-registering a job never creates duplicates.
  if exists (select 1 from cron.job where jobname = p_job_name) then
    perform cron.unschedule(p_job_name);
  end if;

  if p_enabled then
    perform cron.schedule(p_job_name, p_cron_schedule, p_command);
  end if;

  return v_job_id;
end;
$$;

-- sync_job_next_run() referenced cron.job.next_run, which does not exist.
-- pg_cron does not expose the next run time, so the helper is removed.
drop function if exists public.sync_job_next_run();

-- =====================================================================
-- 3. INVOICE NUMBER SEQUENCE
-- =====================================================================

create sequence if not exists public.invoice_number_seq;

-- =====================================================================
-- 4. FIX INVOICE-GENERATING JOB FUNCTIONS
-- =====================================================================

create or replace function public.process_subscription_renewals()
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_processed integer := 0;
  v_succeeded integer := 0;
  v_failed integer := 0;
  v_results jsonb := '[]'::jsonb;
  v_sub record;
begin
  for v_sub in
    select os.*, sp.price_minor, sp.billing_interval, sp.tier
    from public.organization_subscriptions os
    join public.subscription_plans sp on sp.id = os.plan_id
    where os.status = 'active'
      and os.auto_renew = true
      and os.current_period_end <= timezone('utc', now()) + interval '1 day'
      and (os.ended_at is null or os.ended_at > timezone('utc', now()))
  loop
    v_processed := v_processed + 1;
    begin
      declare
        v_new_start timestamptz := v_sub.current_period_end;
        v_new_end timestamptz;
        v_amount_minor bigint := v_sub.price_minor;
        v_invoice_id uuid;
      begin
        v_new_end := case v_sub.billing_interval
          when 'monthly' then v_new_start + interval '1 month'
          when 'quarterly' then v_new_start + interval '3 months'
          when 'yearly' then v_new_start + interval '1 year'
          else v_new_start + interval '1 month'
        end;

        insert into public.invoices (organization_id, subscription_id, number, status, currency,
          subtotal_minor, tax_minor, total_minor, amount_due_minor,
          period_start, period_end, issued_at, due_at, payment_method_id)
        select v_sub.organization_id, v_sub.id,
          'INV-' || to_char(timezone('utc', now()), 'YYYYMMDD') || '-' || lpad(nextval('public.invoice_number_seq'::regclass)::text, 6, '0'),
          'open', 'SAR', v_amount_minor, 0, v_amount_minor, v_amount_minor,
          v_new_start, v_new_end, timezone('utc', now()), v_new_end,
          pm.id
        from public.payment_methods pm
        where pm.organization_id = v_sub.organization_id and pm.is_default = true and pm.is_active = true
        limit 1
        returning id into v_invoice_id;

        update public.organization_subscriptions
        set current_period_start = v_new_start,
            current_period_end = v_new_end,
            updated_at = timezone('utc', now())
        where id = v_sub.id;

        v_succeeded := v_succeeded + 1;
        v_results := v_results || jsonb_build_object('subscription_id', v_sub.id, 'invoice_id', v_invoice_id, 'status', 'renewed');
      exception when others then
        v_failed := v_failed + 1;
        v_results := v_results || jsonb_build_object('subscription_id', v_sub.id, 'status', 'failed', 'error', sqlerrm);
      end;
    end;
  end loop;

  return jsonb_build_object(
    'processed', v_processed,
    'succeeded', v_succeeded,
    'failed', v_failed,
    'details', v_results
  );
end;
$$;

create or replace function public.generate_recurring_invoices()
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_processed integer := 0;
  v_created integer := 0;
  v_results jsonb := '[]'::jsonb;
  v_sub record;
begin
  for v_sub in
    select os.*, sp.price_minor, sp.billing_interval
    from public.organization_subscriptions os
    join public.subscription_plans sp on sp.id = os.plan_id
    where os.status = 'active'
      and (os.auto_renew = false or os.auto_renew is null)
      and os.current_period_end <= timezone('utc', now()) + interval '3 days'
      and (os.ended_at is null or os.ended_at > timezone('utc', now()))
  loop
    v_processed := v_processed + 1;
    begin
      declare
        v_new_start timestamptz := v_sub.current_period_end;
        v_new_end timestamptz;
        v_amount_minor bigint := v_sub.price_minor;
        v_invoice_id uuid;
      begin
        v_new_end := case v_sub.billing_interval
          when 'monthly' then v_new_start + interval '1 month'
          when 'quarterly' then v_new_start + interval '3 months'
          when 'yearly' then v_new_start + interval '1 year'
          else v_new_start + interval '1 month'
        end;

        insert into public.invoices (organization_id, subscription_id, number, status, currency,
          subtotal_minor, tax_minor, total_minor, amount_due_minor,
          period_start, period_end, issued_at, due_at)
        values (v_sub.organization_id, v_sub.id,
          'INV-' || to_char(timezone('utc', now()), 'YYYYMMDD') || '-' || lpad(nextval('public.invoice_number_seq'::regclass)::text, 6, '0'),
          'open', 'SAR', v_amount_minor, 0, v_amount_minor, v_amount_minor,
          v_new_start, v_new_end, timezone('utc', now()), v_new_end)
        returning id into v_invoice_id;

        v_created := v_created + 1;
        v_results := v_results || jsonb_build_object('subscription_id', v_sub.id, 'invoice_id', v_invoice_id);
      exception when others then
        v_results := v_results || jsonb_build_object('subscription_id', v_sub.id, 'status', 'failed', 'error', sqlerrm);
      end;
    end;
  end loop;

  return jsonb_build_object('processed', v_processed, 'created', v_created, 'details', v_results);
end;
$$;

-- =====================================================================
-- 5. GRANTS (registration is called by the service role)
-- =====================================================================

grant execute on function public.register_cron_job(text, text, text, public.job_type, jsonb, boolean) to service_role, authenticated;
grant select, insert, update on public.scheduled_jobs to service_role;
