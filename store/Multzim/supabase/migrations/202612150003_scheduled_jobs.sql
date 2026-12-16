-- alassli platform — Scheduled Jobs (pg_cron)
-- Run AFTER 202612150002_encryption_layer.sql
-- Requires: pg_cron extension (enabled in Supabase Dashboard > Extensions)

-- =====================================================================
-- 1. ENABLE pg_cron EXTENSION
-- =====================================================================
create extension if not exists pg_cron;
-- Note: In Supabase, enable via Dashboard > Extensions > pg_cron

-- =====================================================================
-- 2. JOB DEFINITIONS TABLE (for tracking & manual triggers)
-- =====================================================================

create type public.job_status as enum (
  'scheduled', 'running', 'completed', 'failed', 'timeout', 'cancelled'
);

create type public.job_type as enum (
  'subscription_renewal',
  'invoice_generation',
  'usage_aggregation',
  'usage_alerts',
  'past_due_notification',
  'trial_ending_notification',
  'payout_processing',
  'kyc_expiry_check',
  'cleanup_expired_sessions',
  'custom'
);

create table if not exists public.scheduled_jobs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null unique,           -- e.g., 'daily_subscription_renewal'
  job_type public.job_type not null,
  cron_schedule text not null,             -- cron expression
  payload jsonb not null default '{}'::jsonb,  -- static parameters
  status public.job_status not null default 'scheduled',
  enabled boolean not null default true,
  
  -- Execution tracking
  last_run_at timestamptz,
  last_run_status public.job_status,
  last_run_duration_ms integer,
  last_run_error text,
  next_run_at timestamptz,
  
  -- Concurrency control
  max_concurrent integer not null default 1,
  lock_key text,                           -- for distributed locking
  
  -- Retry policy
  max_retries integer not null default 3,
  retry_delay_minutes integer not null default 5,
  
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists scheduled_jobs_enabled_idx
  on public.scheduled_jobs(enabled, next_run_at) where enabled = true;

-- Job run history
create table if not exists public.job_runs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.scheduled_jobs(id) on delete cascade,
  status public.job_status not null,
  started_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz,
  duration_ms integer,
  result jsonb,
  error_message text,
  retry_count integer not null default 0,
  triggered_by text not null default 'cron',  -- 'cron', 'manual', 'retry'
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists job_runs_job_idx
  on public.job_runs(job_id, started_at desc);
create index if not exists job_runs_status_idx
  on public.job_runs(status, started_at desc) where status in ('running', 'scheduled');

-- =====================================================================
-- 3. HELPER FUNCTIONS FOR JOB MANAGEMENT
-- =====================================================================

-- Register a job in pg_cron and scheduled_jobs table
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
  v_cron_job_id bigint;
begin
  -- Upsert in scheduled_jobs
  insert into public.scheduled_jobs (job_name, cron_schedule, command, job_type, payload, enabled, next_run_at)
  values (p_job_name, p_cron_schedule, p_command, p_job_type, p_payload, p_enabled, 
    (select cron.schedule(p_cron_schedule, p_command) as next_run))
  on conflict (job_name) do update set
    cron_schedule = excluded.cron_schedule,
    command = excluded.command,
    job_type = excluded.job_type,
    payload = excluded.payload,
    enabled = excluded.enabled,
    updated_at = timezone('utc', now())
  returning id into v_job_id;

  -- Schedule in pg_cron (if enabled)
  if p_enabled then
    -- Unschedule existing if any
    perform cron.unschedule(p_job_name);
    -- Schedule new
    select cron.schedule(p_job_name, p_cron_schedule, p_command) into v_cron_job_id;
  else
    perform cron.unschedule(p_job_name);
  end if;

  return v_job_id;
end;
$$;

-- Update job next_run_at from pg_cron
create or replace function public.sync_job_next_run()
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_job record;
begin
  for v_job in select job_name, cron_schedule from public.scheduled_jobs where enabled = true
  loop
    update public.scheduled_jobs
    set next_run_at = (
      select next_run from cron.job where jobname = v_job.job_name
    )
    where job_name = v_job.job_name;
  end loop;
end;
$$;

-- Mark job as running
create or replace function public.job_started(p_job_name text, p_run_id uuid default null)
returns uuid
language plpgsql
security definer set search_path = public
as $$
declare
  v_run_id uuid := p_run_id;
  v_job_id uuid;
begin
  select id into v_job_id from public.scheduled_jobs where job_name = p_job_name;
  if v_job_id is null then
    raise exception 'Job not found: %', p_job_name;
  end if;

  if v_run_id is null then
    insert into public.job_runs (job_id, status, started_at, triggered_by)
    values (v_job_id, 'running', timezone('utc', now()), 'cron')
    returning id into v_run_id;
  else
    update public.job_runs set status = 'running', started_at = timezone('utc', now()) where id = v_run_id;
  end if;

  update public.scheduled_jobs
  set status = 'running', last_run_at = timezone('utc', now())
  where id = v_job_id;

  return v_run_id;
end;
$$;

-- Mark job as completed/failed
create or replace function public.job_finished(
  p_run_id uuid,
  p_status public.job_status,
  p_result jsonb default null,
  p_error text default null
)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_duration_ms integer;
  v_job_id uuid;
begin
  select job_id, started_at into v_job_id, v_duration_ms from public.job_runs where id = p_run_id;
  if not found then
    raise exception 'Job run not found: %', p_run_id;
  end if;

  v_duration_ms := floor(extract(epoch from (timezone('utc', now()) - v_duration_ms)) * 1000);

  update public.job_runs
  set status = p_status,
      completed_at = timezone('utc', now()),
      duration_ms = v_duration_ms,
      result = p_result,
      error_message = p_error
  where id = p_run_id;

  update public.scheduled_jobs
  set status = 'scheduled',
      last_run_status = p_status,
      last_run_duration_ms = v_duration_ms,
      last_run_error = p_error,
      last_run_at = timezone('utc', now())
  where id = v_job_id;
end;
$$;

-- Manual job trigger
create or replace function public.trigger_job(p_job_name text, p_payload jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security definer set search_path = public
as $$
declare
  v_run_id uuid;
  v_job_id uuid;
begin
  select id into v_job_id from public.scheduled_jobs where job_name = p_job_name;
  if v_job_id is null then
    raise exception 'Job not found: %', p_job_name;
  end if;

  insert into public.job_runs (job_id, status, started_at, triggered_by, metadata)
  values (v_job_id, 'scheduled', timezone('utc', now()), 'manual', p_payload)
  returning id into v_run_id;

  -- For async execution, this would queue to a worker
  -- For now, return run_id for tracking
  return v_run_id;
end;
$$;

-- =====================================================================
-- 4. CORE JOB LOGIC FUNCTIONS (called by application handlers)
-- =====================================================================

-- Process subscription renewals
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
  -- Find subscriptions due for renewal (active, auto_renew, period ending soon)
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
      -- Calculate new period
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

        -- Create renewal invoice
        insert into public.invoices (organization_id, subscription_id, number, status, currency,
          subtotal_minor, tax_minor, total_minor, amount_due_minor,
          period_start, period_end, issued_at, due_at, payment_method_id)
        select v_sub.organization_id, v_sub.id, 
          'INV-' || to_char(timezone('utc', now()), 'YYYYMMDD') || '-' || lpad(nextval('invoices_id_seq'::regclass)::text, 6, '0'),
          'open', 'SAR', v_amount_minor, 0, v_amount_minor, v_amount_minor,
          v_new_start, v_new_end, timezone('utc', now()), v_new_end,
          pm.id
        from public.payment_methods pm
        where pm.organization_id = v_sub.organization_id and pm.is_default = true and pm.is_active = true
        limit 1
        returning id into v_invoice_id;

        -- Update subscription period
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

-- Generate recurring invoices (for subscriptions not auto-renewed but still active)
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
          'INV-' || to_char(timezone('utc', now()), 'YYYYMMDD') || '-' || lpad(nextval('invoices_id_seq'::regclass)::text, 6, '0'),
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

-- Aggregate usage events into subscription usage counters
create or replace function public.aggregate_usage_events(p_hours_back integer default 24)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_aggregated integer := 0;
  v_results jsonb := '[]'::jsonb;
  v_event record;
begin
  -- Aggregate billable events not yet billed
  for v_event in
    select ue.organization_id, ue.subscription_id, ue.metric, sum(ue.quantity) as total_qty
    from public.usage_events ue
    where ue.billable = true
      and ue.billed_at is null
      and ue.occurred_at >= timezone('utc', now()) - (p_hours_back || ' hours')::interval
    group by ue.organization_id, ue.subscription_id, ue.metric
  loop
    begin
      -- Update subscription usage counter
      update public.organization_subscriptions
      set usage = jsonb_set(
        coalesce(usage, '{}'::jsonb),
        array[v_event.metric::text],
        to_jsonb(coalesce((usage->>v_event.metric)::integer, 0) + v_event.total_qty)
      ),
      updated_at = timezone('utc', now())
      where id = v_event.subscription_id;

      -- Mark events as billed
      update public.usage_events
      set billed_at = timezone('utc', now())
      where organization_id = v_event.organization_id
        and subscription_id = v_event.subscription_id
        and metric = v_event.metric
        and billable = true
        and billed_at is null
        and occurred_at >= timezone('utc', now()) - (p_hours_back || ' hours')::interval;

      v_aggregated := v_aggregated + 1;
      v_results := v_results || jsonb_build_object(
        'subscription_id', v_event.subscription_id,
        'metric', v_event.metric,
        'quantity', v_event.total_qty
      );
    exception when others then
      v_results := v_results || jsonb_build_object('subscription_id', v_event.subscription_id, 'error', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('aggregated', v_aggregated, 'details', v_results);
end;
$$;

-- Check usage limits and send alerts (80%, 95%, 100%)
create or replace function public.check_usage_alerts()
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_alerts jsonb := '[]'::jsonb;
  v_sub record;
  v_limit integer;
  v_used_val integer;
  v_pct numeric;
  v_metric text;
begin
  for v_sub in
    select os.*, 
      coalesce(os.usage->>'products_published', '0')::integer as products_used,
      coalesce(os.usage->>'services_published', '0')::integer as services_used,
      coalesce(os.usage->>'storage_gb', '0')::integer as storage_used,
      coalesce(os.usage->>'staff_seats', '0')::integer as seats_used,
      coalesce(os.usage->>'monthly_orders', '0')::integer as orders_used
    from public.organization_subscriptions os
    where os.status in ('active', 'trialing')
  loop
    -- Check each metric using separate checks (VALUES loop not supported in PL/pgSQL)
    -- products_published
    v_metric := 'products_published';
    v_limit := public.get_org_limit(v_sub.organization_id, v_metric);
    v_used_val := v_sub.products_used;
    if v_limit is not null and v_limit > 0 then
      v_pct := round((v_used_val::numeric / v_limit) * 100, 1);
      if v_pct >= 100 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'critical', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Limit exceeded for %s: %s/%s (%s%%)', v_metric, v_used_val, v_limit, v_pct));
      elsif v_pct >= 95 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'warning', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Approaching limit for %s: %s/%s (%s%%)', v_metric, v_used_val, v_limit, v_pct));
      elsif v_pct >= 80 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'info', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Usage at %s%% for %s: %s/%s', v_pct, v_metric, v_used_val, v_limit));
      end if;
    end if;

    -- services_published
    v_metric := 'services_published';
    v_limit := public.get_org_limit(v_sub.organization_id, v_metric);
    v_used_val := v_sub.services_used;
    if v_limit is not null and v_limit > 0 then
      v_pct := round((v_used_val::numeric / v_limit) * 100, 1);
      if v_pct >= 100 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'critical', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Limit exceeded for %s: %s/%s (%s%%)', v_metric, v_used_val, v_limit, v_pct));
      elsif v_pct >= 95 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'warning', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Approaching limit for %s: %s/%s (%s%%)', v_metric, v_used_val, v_limit, v_pct));
      elsif v_pct >= 80 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'info', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Usage at %s%% for %s: %s/%s', v_pct, v_metric, v_used_val, v_limit));
      end if;
    end if;

    -- storage_gb
    v_metric := 'storage_gb';
    v_limit := public.get_org_limit(v_sub.organization_id, v_metric);
    v_used_val := v_sub.storage_used;
    if v_limit is not null and v_limit > 0 then
      v_pct := round((v_used_val::numeric / v_limit) * 100, 1);
      if v_pct >= 100 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'critical', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Limit exceeded for %s: %s/%s (%s%%)', v_metric, v_used_val, v_limit, v_pct));
      elsif v_pct >= 95 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'warning', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Approaching limit for %s: %s/%s (%s%%)', v_metric, v_used_val, v_limit, v_pct));
      elsif v_pct >= 80 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'info', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Usage at %s%% for %s: %s/%s', v_pct, v_metric, v_used_val, v_limit));
      end if;
    end if;

    -- staff_seats
    v_metric := 'staff_seats';
    v_limit := public.get_org_limit(v_sub.organization_id, v_metric);
    v_used_val := v_sub.seats_used;
    if v_limit is not null and v_limit > 0 then
      v_pct := round((v_used_val::numeric / v_limit) * 100, 1);
      if v_pct >= 100 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'critical', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Limit exceeded for %s: %s/%s (%s%%)', v_metric, v_used_val, v_limit, v_pct));
      elsif v_pct >= 95 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'warning', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Approaching limit for %s: %s/%s (%s%%)', v_metric, v_used_val, v_limit, v_pct));
      elsif v_pct >= 80 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'info', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Usage at %s%% for %s: %s/%s', v_pct, v_metric, v_used_val, v_limit));
      end if;
    end if;

    -- monthly_orders
    v_metric := 'monthly_orders';
    v_limit := public.get_org_limit(v_sub.organization_id, v_metric);
    v_used_val := v_sub.orders_used;
    if v_limit is not null and v_limit > 0 then
      v_pct := round((v_used_val::numeric / v_limit) * 100, 1);
      if v_pct >= 100 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'critical', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Limit exceeded for %s: %s/%s (%s%%)', v_metric, v_used_val, v_limit, v_pct));
      elsif v_pct >= 95 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'warning', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Approaching limit for %s: %s/%s (%s%%)', v_metric, v_used_val, v_limit, v_pct));
      elsif v_pct >= 80 then
        v_alerts := v_alerts || jsonb_build_object('organization_id', v_sub.organization_id, 'subscription_id', v_sub.id, 'metric', v_metric, 'level', 'info', 'usage_pct', v_pct, 'used', v_used_val, 'limit', v_limit, 'message', format('Usage at %s%% for %s: %s/%s', v_pct, v_metric, v_used_val, v_limit));
      end if;
    end if;
  end loop;

  -- In production, this would trigger notifications (email, in-app, webhook)
  -- For now, return alerts for application to process
  return jsonb_build_object('alerts_generated', jsonb_array_length(v_alerts), 'alerts', v_alerts);
end;
$$;

-- Notify past due subscriptions
create or replace function public.notify_past_due()
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_notified integer := 0;
  v_results jsonb := '[]'::jsonb;
  v_sub record;
begin
  for v_sub in
    select os.*, o.name as org_name, o.status as org_status
    from public.organization_subscriptions os
    join public.organizations o on o.id = os.organization_id
    where os.status = 'past_due'
      and os.current_period_end < timezone('utc', now())
  loop
    v_notified := v_notified + 1;
    v_results := v_results || jsonb_build_object(
      'organization_id', v_sub.organization_id,
      'organization_name', v_sub.org_name,
      'subscription_id', v_sub.id,
      'days_overdue', floor(extract(day from timezone('utc', now()) - v_sub.current_period_end)),
      'action', 'notification_sent'
    );
    -- In production: send email, create notification, trigger webhook
  end loop;

  return jsonb_build_object('notified', v_notified, 'details', v_results);
end;
$$;

-- Notify trials ending soon
create or replace function public.notify_trial_ending()
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_notified integer := 0;
  v_results jsonb := '[]'::jsonb;
  v_sub record;
begin
  for v_sub in
    select os.*, o.name as org_name
    from public.organization_subscriptions os
    join public.organizations o on o.id = os.organization_id
    where os.status = 'trialing'
      and os.trial_ends_at between timezone('utc', now()) and timezone('utc', now()) + interval '3 days'
  loop
    v_notified := v_notified + 1;
    v_results := v_results || jsonb_build_object(
      'organization_id', v_sub.organization_id,
      'organization_name', v_sub.org_name,
      'subscription_id', v_sub.id,
      'trial_ends_at', v_sub.trial_ends_at,
      'days_remaining', floor(extract(day from v_sub.trial_ends_at - timezone('utc', now()))),
      'action', 'trial_ending_notification_sent'
    );
    -- In production: send email, create notification
  end loop;

  return jsonb_build_object('notified', v_notified, 'details', v_results);
end;
$$;

-- Process pending payouts
create or replace function public.process_pending_payouts()
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_processed integer := 0;
  v_succeeded integer := 0;
  v_failed integer := 0;
  v_results jsonb := '[]'::jsonb;
  v_payout record;
begin
  for v_payout in
    select p.*, v.organization_id, v.commission_bps
    from public.payouts p
    join public.vendors v on v.id = p.vendor_id
    where p.status = 'pending'
      and p.provider is not null
      and v.payout_enabled = true
      and v.status = 'approved'
  loop
    v_processed := v_processed + 1;
    begin
      -- In production: call payment provider API
      -- For now, mark as processing
      update public.payouts
      set status = 'processing', updated_at = timezone('utc', now())
      where id = v_payout.id;

      v_succeeded := v_succeeded + 1;
      v_results := v_results || jsonb_build_object('payout_id', v_payout.id, 'status', 'processing');
    exception when others then
      v_failed := v_failed + 1;
      v_results := v_results || jsonb_build_object('payout_id', v_payout.id, 'status', 'failed', 'error', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('processed', v_processed, 'succeeded', v_succeeded, 'failed', v_failed, 'details', v_results);
end;
$$;

-- Check KYC expiries
create or replace function public.check_kyc_expiry()
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_alerts jsonb := '[]'::jsonb;
  v_onboarding record;
begin
  for v_onboarding in
    select vo.*, v.display_name, v.organization_id
    from public.vendor_onboarding vo
    join public.vendors v on v.id = vo.vendor_id
    where vo.kyc_status = 'approved'
      and vo.kyc_reviewed_at is not null
      and vo.kyc_reviewed_at < timezone('utc', now()) - interval '1 year'
      and v.status = 'approved'
  loop
    v_alerts := v_alerts || jsonb_build_object(
      'vendor_id', v_onboarding.vendor_id,
      'vendor_name', v_onboarding.display_name,
      'organization_id', v_onboarding.organization_id,
      'kyc_reviewed_at', v_onboarding.kyc_reviewed_at,
      'days_expired', floor(extract(day from timezone('utc', now()) - v_onboarding.kyc_reviewed_at - interval '1 year')),
      'action', 'kyc_review_required'
    );
  end loop;

  return jsonb_build_object('alerts', v_alerts);
end;
$$;

-- Cleanup expired impersonation sessions
create or replace function public.cleanup_expired_sessions()
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_cleaned integer;
begin
  -- End expired impersonation sessions
  update public.impersonation_sessions
  set ended_at = timezone('utc', now())
  where ended_at is null
    and expires_at < timezone('utc', now());

  get diagnostics v_cleaned = row_count;

  -- Clean old webhook events (older than 90 days, processed)
  delete from public.webhook_events
  where status = 'processed'
    and processed_at < timezone('utc', now()) - interval '90 days';

  -- Clean old download events (older than 1 year)
  delete from public.download_events
  where created_at < timezone('utc', now()) - interval '1 year';

  return jsonb_build_object('impersonation_sessions_ended', v_cleaned);
end;
$$;

-- =====================================================================
-- 5. DEFAULT JOB REGISTRATIONS (run once after migration)
-- =====================================================================
-- 
-- Run these manually after migration to register cron jobs:
-- 
-- Daily at 02:00 - Process subscription renewals
-- select public.register_cron_job('daily_subscription_renewal', '0 2 * * *', 'select public.process_subscription_renewals();', 'subscription_renewal', '{}'::jsonb, true);
-- 
-- Daily at 02:30 - Generate recurring invoices
-- select public.register_cron_job('daily_invoice_generation', '30 2 * * *', 'select public.generate_recurring_invoices();', 'invoice_generation', '{}'::jsonb, true);
-- 
-- Every hour - Aggregate usage events
-- select public.register_cron_job('hourly_usage_aggregation', '0 * * * *', 'select public.aggregate_usage_events(2);', 'usage_aggregation', '{}'::jsonb, true);
-- 
-- Every 6 hours - Check usage alerts
-- select public.register_cron_job('usage_alerts_check', '0 */6 * * *', 'select public.check_usage_alerts();', 'usage_alerts', '{}'::jsonb, true);
-- 
-- Daily at 03:00 - Notify past due
-- select public.register_cron_job('daily_past_due_notification', '0 3 * * *', 'select public.notify_past_due();', 'past_due_notification', '{}'::jsonb, true);
-- 
-- Daily at 03:30 - Notify trial ending
-- select public.register_cron_job('daily_trial_ending_notification', '30 3 * * *', 'select public.notify_trial_ending();', 'trial_ending_notification', '{}'::jsonb, true);
-- 
-- Daily at 04:00 - Process payouts
-- select public.register_cron_job('daily_payout_processing', '0 4 * * *', 'select public.process_pending_payouts();', 'payout_processing', '{}'::jsonb, true);
-- 
-- Weekly Monday 05:00 - KYC expiry check
-- select public.register_cron_job('weekly_kyc_expiry_check', '0 5 * * 1', 'select public.check_kyc_expiry();', 'kyc_expiry_check', '{}'::jsonb, true);
-- 
-- Daily at 05:30 - Cleanup expired sessions
-- select public.register_cron_job('daily_cleanup_sessions', '30 5 * * *', 'select public.cleanup_expired_sessions();', 'cleanup_expired_sessions', '{}'::jsonb, true);

-- =====================================================================
-- 6. RLS POLICIES
-- =====================================================================

alter table public.scheduled_jobs enable row level security;
alter table public.job_runs enable row level security;

create policy scheduled_jobs_staff on public.scheduled_jobs
  for all using (public.is_platform_staff()) with check (public.is_platform_staff());

create policy job_runs_staff on public.job_runs
  for select using (public.is_platform_staff());

-- =====================================================================
-- 7. TIMESTAMP TRIGGERS
-- =====================================================================

do $$
declare
  t text;
begin
  foreach t in array array['scheduled_jobs']
  loop
    execute format('drop trigger if exists %I_updated_at on public.%I', t, t);
    execute format('create trigger %I_updated_at before update on public.%I for each row execute procedure public.set_updated_at()', t, t);
  end loop;
end;
$$;

-- =====================================================================
-- 8. COMMENTS
-- =====================================================================

comment on table public.scheduled_jobs is 'Registered scheduled jobs with pg_cron integration';
comment on table public.job_runs is 'Execution history for scheduled jobs';
comment on function public.process_subscription_renewals() is 'Processes auto-renewing subscriptions, creates invoices, updates periods';
comment on function public.generate_recurring_invoices() is 'Generates invoices for non-auto-renew subscriptions';
comment on function public.aggregate_usage_events(integer) is 'Aggregates billable usage events into subscription usage counters';
comment on function public.check_usage_alerts() is 'Checks usage against limits, generates alerts at 80%/95%/100%';
comment on function public.notify_past_due() is 'Notifies organizations with past due subscriptions';
comment on function public.notify_trial_ending() is 'Notifies organizations with trials ending soon';
comment on function public.process_pending_payouts() is 'Processes pending vendor payouts';
comment on function public.check_kyc_expiry() is 'Checks for KYC approvals older than 1 year';
comment on function public.cleanup_expired_sessions() is 'Cleans up expired impersonation sessions and old events';