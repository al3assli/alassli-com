/**
 * Scheduled Job Handlers — Application Layer
 * These functions are called by pg_cron via direct SQL or via API triggers
 * Each handler wraps the SQL function and adds application-level logic (notifications, webhooks, etc.)
 */

import { createClient } from '@supabase/supabase-js';

// =====================================================================
// SUPABASE CLIENT (service role for jobs)
// =====================================================================

function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase admin credentials not configured');
  return createClient(url, key, { auth: { persistSession: false } });
}

// =====================================================================
// NOTIFICATION HELPERS (extend with your providers)
// =====================================================================

async function sendNotification(userId, notification) {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from('notifications').insert({
    user_id: userId,
    kind: notification.kind,
    title: notification.title,
    body: notification.body,
    metadata: notification.metadata || {}
  });
  if (error) console.error('Notification insert failed:', error);
}

async function sendEmail(to, subject, html) {
  // Integrate with your email provider (Resend, SendGrid, etc.)
  console.log(`[EMAIL] To: ${to}, Subject: ${subject}`);
  // await emailProvider.send({ to, subject, html });
}

async function triggerWebhook(url, payload) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) console.error(`Webhook failed: ${res.status}`);
  } catch (err) {
    console.error('Webhook error:', err);
  }
}

// =====================================================================
// JOB HANDLERS
// =====================================================================

/**
 * 1. SUBSCRIPTION RENEWAL
 * Runs daily at 02:00
 * Processes auto-renewing subscriptions, creates invoices, charges payment methods
 */
export async function handleSubscriptionRenewal(options = {}) {
  const supabase = getSupabaseAdmin();
  const dryRun = options.dryRun === true;
  
  console.log(`[${new Date().toISOString()}] Starting subscription renewal job${dryRun ? ' (DRY RUN)' : ''}`);
  
  // Call SQL function
  const { data: result, error } = await supabase.rpc('process_subscription_renewals');
  if (error) throw error;
  
  const { processed, succeeded, failed, details } = result;
  
  console.log(`Renewal complete: ${processed} processed, ${succeeded} succeeded, ${failed} failed`);
  
  // Send notifications for failed renewals
  if (!dryRun && failed > 0) {
    for (const detail of details) {
      if (detail.status === 'failed') {
        // Get organization owner
        const { data: members } = await supabase
          .from('organization_members')
          .select('user_id, profiles!inner(email)')
          .eq('organization_id', detail.organization_id)
          .eq('role', 'owner')
          .eq('status', 'active')
          .single();
        
        if (members?.profiles?.email) {
          await sendEmail(members.profiles.email, 'فشل تجديد الاشتراك', `
            <p>عزيزي العميل،</p>
            <p>فشل تجديد اشتراك مؤسستك تلقائياً. يرجى تحديث طريقة الدفع أو التواصل مع الدعم.</p>
            <p>الخطأ: ${detail.error}</p>
          `);
        }
      }
    }
  }
  
  // Trigger webhooks for successful renewals
  if (!dryRun && succeeded > 0) {
    for (const detail of details) {
      if (detail.status === 'renewed') {
        await triggerWebhook(process.env.WEBHOOK_SUBSCRIPTION_RENEWED, {
          event: 'subscription.renewed',
          organization_id: detail.organization_id,
          subscription_id: detail.subscription_id,
          invoice_id: detail.invoice_id,
          timestamp: new Date().toISOString()
        });
      }
    }
  }
  
  return result;
}

/**
 * 2. RECURRING INVOICE GENERATION
 * Runs daily at 02:30
 * Generates invoices for active subscriptions that don't auto-renew
 */
export async function handleInvoiceGeneration(options = {}) {
  const supabase = getSupabaseAdmin();
  const dryRun = options.dryRun === true;
  
  console.log(`[${new Date().toISOString()}] Starting invoice generation job${dryRun ? ' (DRY RUN)' : ''}`);
  
  const { data: result, error } = await supabase.rpc('generate_recurring_invoices');
  if (error) throw error;
  
  const { processed, created, details } = result;
  
  console.log(`Invoice generation complete: ${processed} processed, ${created} invoices created`);
  
  // Notify organization admins of new invoices
  if (!dryRun && created > 0) {
    for (const detail of details) {
      if (detail.invoice_id) {
        const { data: members } = await supabase
          .from('organization_members')
          .select('user_id, profiles!inner(email)')
          .eq('organization_id', detail.organization_id)
          .in('role', ['owner', 'manager', 'accountant_viewer'])
          .eq('status', 'active');
        
        for (const member of members || []) {
          await sendNotification(member.user_id, {
            kind: 'invoice_created',
            title: 'فاتورة جديدة متاحة',
            body: `تم إنشاء فاتورة دورية جديدة لمؤسستك. يرجى مراجعتها ودفعها قبل تاريخ الاستحقاق.`,
            metadata: { invoice_id: detail.invoice_id, organization_id: detail.organization_id }
          });
          
          if (member.profiles?.email) {
            await sendEmail(member.profiles.email, 'فاتورة جديدة', `
              <p>تم إنشاء فاتورة جديدة لمؤسستك.</p>
              <p><a href="${process.env.APP_URL}/admin/invoices/${detail.invoice_id}">عرض الفاتورة</a></p>
            `);
          }
        }
      }
    }
  }
  
  return result;
}

/**
 * 3. USAGE AGGREGATION
 * Runs hourly
 * Aggregates billable usage events into subscription usage counters
 */
export async function handleUsageAggregation(options = {}) {
  const supabase = getSupabaseAdmin();
  const hoursBack = options.hoursBack || 2;
  const dryRun = options.dryRun === true;
  
  console.log(`[${new Date().toISOString()}] Starting usage aggregation job (${hoursBack}h)${dryRun ? ' (DRY RUN)' : ''}`);
  
  const { data: result, error } = await supabase.rpc('aggregate_usage_events', { p_hours_back: hoursBack });
  if (error) throw error;
  
  const { aggregated, details } = result;
  
  console.log(`Usage aggregation complete: ${aggregated} metric-subscriptions aggregated`);
  
  // Check for alerts after aggregation
  if (!dryRun) {
    await handleUsageAlerts({ silent: true });
  }
  
  return result;
}

/**
 * 4. USAGE ALERTS
 * Runs every 6 hours
 * Checks usage against limits, generates alerts at 80%/95%/100%
 */
export async function handleUsageAlerts(options = {}) {
  const supabase = getSupabaseAdmin();
  const silent = options.silent === true;
  const dryRun = options.dryRun === true;
  
  if (!silent) console.log(`[${new Date().toISOString()}] Starting usage alerts check${dryRun ? ' (DRY RUN)' : ''}`);
  
  const { data: result, error } = await supabase.rpc('check_usage_alerts');
  if (error) throw error;
  
  const { alerts_generated, alerts } = result;
  
  if (!silent) console.log(`Usage alerts check complete: ${alerts_generated} alerts generated`);
  
  // Process alerts - send notifications
  if (!dryRun && alerts_generated > 0) {
    for (const alert of alerts) {
      const { organization_id, subscription_id, metric, level, usage_pct, used, limit, message } = alert;
      
      // Get organization admins
      const { data: members } = await supabase
        .from('organization_members')
        .select('user_id, profiles!inner(email), role')
        .eq('organization_id', organization_id)
        .in('role', ['owner', 'manager'])
        .eq('status', 'active');
      
      for (const member of members || []) {
        const kind = level === 'critical' ? 'usage_limit_exceeded' : 
                     level === 'warning' ? 'usage_limit_warning' : 'usage_limit_info';
        
        await sendNotification(member.user_id, {
          kind,
          title: level === 'critical' ? 'تم تجاوز الحد المسموح' : 
                 level === 'warning' ? 'اقتراب من الحد المسموح' : 'معلومات استخدام',
          body: message,
          metadata: { organization_id, subscription_id, metric, level, usage_pct, used, limit }
        });
        
        // Email for critical/warning
        if (level !== 'info' && member.profiles?.email) {
          await sendEmail(member.profiles.email, 
            level === 'critical' ? 'تنبيه: تم تجاوز حد الخطة' : 'تحذير: اقتراب من حد الخطة',
            `<p>${message}</p>
             <p>المetric: ${metric}</p>
             <p>الاستخدام: ${used}/${limit} (${usage_pct}%)</p>
             <p><a href="${process.env.APP_URL}/admin/organizations/${organization_id}">عرض التفاصيل</a></p>`
          );
        }
      }
      
      // Trigger webhook
      await triggerWebhook(process.env.WEBHOOK_USAGE_ALERT, {
        event: 'usage.alert',
        level,
        organization_id,
        subscription_id,
        metric,
        usage_pct,
        used,
        limit,
        timestamp: new Date().toISOString()
      });
    }
  }
  
  return result;
}

/**
 * 5. PAST DUE NOTIFICATIONS
 * Runs daily at 03:00
 * Notifies organizations with overdue subscriptions
 */
export async function handlePastDueNotifications(options = {}) {
  const supabase = getSupabaseAdmin();
  const dryRun = options.dryRun === true;
  
  console.log(`[${new Date().toISOString()}] Starting past due notifications${dryRun ? ' (DRY RUN)' : ''}`);
  
  const { data: result, error } = await supabase.rpc('notify_past_due');
  if (error) throw error;
  
  const { notified, details } = result;
  
  console.log(`Past due notifications: ${notified} organizations notified`);
  
  if (!dryRun && notified > 0) {
    for (const detail of details) {
      const { data: members } = await supabase
        .from('organization_members')
        .select('user_id, profiles!inner(email)')
        .eq('organization_id', detail.organization_id)
        .eq('role', 'owner')
        .eq('status', 'active')
        .single();
      
      if (members?.profiles?.email) {
        await sendEmail(members.profiles.email, 'اشتراك متأخر - إجراء مطلوب', `
          <p>اشتراك مؤسستك <strong>${detail.organization_name}</strong> متأخر منذ ${detail.days_overdue} يوم.</p>
          <p>يرجى سداد الفواتير المستحقة لتجنب تعليق الخدمات.</p>
          <p><a href="${process.env.APP_URL}/admin/organizations/${detail.organization_id}">عرض الفواتير</a></p>
        `);
      }
      
      await triggerWebhook(process.env.WEBHOOK_SUBSCRIPTION_PAST_DUE, {
        event: 'subscription.past_due',
        organization_id: detail.organization_id,
        subscription_id: detail.subscription_id,
        days_overdue: detail.days_overdue,
        timestamp: new Date().toISOString()
      });
    }
  }
  
  return result;
}

/**
 * 6. TRIAL ENDING NOTIFICATIONS
 * Runs daily at 03:30
 * Notifies organizations with trials ending in 3 days
 */
export async function handleTrialEndingNotifications(options = {}) {
  const supabase = getSupabaseAdmin();
  const dryRun = options.dryRun === true;
  
  console.log(`[${new Date().toISOString()}] Starting trial ending notifications${dryRun ? ' (DRY RUN)' : ''}`);
  
  const { data: result, error } = await supabase.rpc('notify_trial_ending');
  if (error) throw error;
  
  const { notified, details } = result;
  
  console.log(`Trial ending notifications: ${notified} organizations notified`);
  
  if (!dryRun && notified > 0) {
    for (const detail of details) {
      const { data: members } = await supabase
        .from('organization_members')
        .select('user_id, profiles!inner(email)')
        .eq('organization_id', detail.organization_id)
        .eq('role', 'owner')
        .eq('status', 'active')
        .single();
      
      if (members?.profiles?.email) {
        await sendEmail(members.profiles.email, 'تنبيه: تجربتك المجانية تنتهي قريباً', `
          <p>التجربة المجانية لمؤسستك <strong>${detail.organization_name}</strong> ستنتهي خلال ${detail.days_remaining} يوم.</p>
          <p>للاستمرار في استخدام المنصة، يرجى اختيار خطة اشتراك قبل انتهاء التجربة.</p>
          <p><a href="${process.env.APP_URL}/pricing">اختر خطة</a></p>
        `);
      }
    }
  }
  
  return result;
}

/**
 * 7. PAYOUT PROCESSING
 * Runs daily at 04:00
 * Processes pending vendor payouts
 */
export async function handlePayoutProcessing(options = {}) {
  const supabase = getSupabaseAdmin();
  const dryRun = options.dryRun === true;
  
  console.log(`[${new Date().toISOString()}] Starting payout processing${dryRun ? ' (DRY RUN)' : ''}`);
  
  const { data: result, error } = await supabase.rpc('process_pending_payouts');
  if (error) throw error;
  
  const { processed, succeeded, failed, details } = result;
  
  console.log(`Payout processing: ${processed} processed, ${succeeded} succeeded, ${failed} failed`);
  
  // In production: integrate with payment provider (Stripe Connect, Moyasar, etc.)
  // For now, just log
  
  return result;
}

/**
 * 8. KYC EXPIRY CHECK
 * Runs weekly Monday 05:00
 * Checks for KYC approvals older than 1 year
 */
export async function handleKycExpiryCheck(options = {}) {
  const supabase = getSupabaseAdmin();
  const dryRun = options.dryRun === true;
  
  console.log(`[${new Date().toISOString()}] Starting KYC expiry check${dryRun ? ' (DRY RUN)' : ''}`);
  
  const { data: result, error } = await supabase.rpc('check_kyc_expiry');
  if (error) throw error;
  
  const { alerts } = result;
  
  console.log(`KYC expiry check: ${alerts.length} vendors need re-verification`);
  
  if (!dryRun && alerts.length > 0) {
    for (const alert of alerts) {
      // Notify platform operations team
      const { data: opsMembers } = await supabase
        .from('organization_members')
        .select('user_id, profiles!inner(email)')
        .eq('organization_id', alert.organization_id)
        .in('role', ['owner', 'manager'])
        .eq('status', 'active');
      
      for (const member of opsMembers || []) {
        await sendNotification(member.user_id, {
          kind: 'kyc_review_required',
          title: 'مراجعة KYC مطلوبة',
          body: `البائع ${alert.vendor_name} يحتاج لمراجعة KYC (منتهية منذ ${alert.days_expired} يوم)`,
          metadata: alert
        });
      }
      
      await triggerWebhook(process.env.WEBHOOK_KYC_EXPIRY, {
        event: 'kyc.expiry',
        ...alert,
        timestamp: new Date().toISOString()
      });
    }
  }
  
  return result;
}

/**
 * 9. CLEANUP EXPIRED SESSIONS
 * Runs daily at 05:30
 * Cleans up expired impersonation sessions and old events
 */
export async function handleCleanupSessions(options = {}) {
  const supabase = getSupabaseAdmin();
  const dryRun = options.dryRun === true;
  
  console.log(`[${new Date().toISOString()}] Starting cleanup job${dryRun ? ' (DRY RUN)' : ''}`);
  
  const { data: result, error } = await supabase.rpc('cleanup_expired_sessions');
  if (error) throw error;
  
  console.log(`Cleanup complete: ${result.imperersonation_sessions_ended || 0} impersonation sessions ended`);
  
  return result;
}

// =====================================================================
// JOB REGISTRY & RUNNER
// =====================================================================

export const JOB_HANDLERS = {
  subscription_renewal: handleSubscriptionRenewal,
  invoice_generation: handleInvoiceGeneration,
  usage_aggregation: handleUsageAggregation,
  usage_alerts: handleUsageAlerts,
  past_due_notification: handlePastDueNotifications,
  trial_ending_notification: handleTrialEndingNotifications,
  payout_processing: handlePayoutProcessing,
  kyc_expiry_check: handleKycExpiryCheck,
  cleanup_expired_sessions: handleCleanupSessions,
};

export async function runJob(jobName, options = {}) {
  const handler = JOB_HANDLERS[jobName];
  if (!handler) {
    const errorMsg = `Unknown job: ${jobName}. Available: ${Object.keys(JOB_HANDLERS).join(', ')}`;
    console.error(`[JOB:${jobName}] ${errorMsg}`);
    return { success: false, error: errorMsg, duration_ms: 0 };
  }
  
  const startTime = Date.now();
  try {
    const result = await handler(options);
    const duration = Date.now() - startTime;
    console.log(`[JOB:${jobName}] Completed in ${duration}ms`);
    return { success: true, result, duration_ms: duration };
  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`[JOB:${jobName}] Failed after ${duration}ms:`, error);
    return { success: false, error: error.message, duration_ms: duration };
  }
}

// =====================================================================
// MANUAL TRIGGER API HELPER
// =====================================================================

export async function triggerJobViaAPI(jobName, payload = {}) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc('trigger_job', { 
    p_job_name: jobName, 
    p_payload: payload 
  });
  if (error) throw error;
  return data; // returns run_id
}

// Export for CLI usage
if (import.meta.url === `file://${process.argv[1]}`) {
  const jobName = process.argv[2];
  const options = {};
  
  if (process.argv.includes('--dry-run')) options.dryRun = true;
  if (process.argv.includes('--hours-back')) {
    const idx = process.argv.indexOf('--hours-back');
    options.hoursBack = parseInt(process.argv[idx + 1], 10);
  }
  
  if (!jobName || !JOB_HANDLERS[jobName]) {
    console.error('Usage: node handlers.js <job_name> [--dry-run] [--hours-back N]');
    console.error('Available jobs:', Object.keys(JOB_HANDLERS).join(', '));
    process.exit(1);
  }
  
  runJob(jobName, options)
    .then(result => {
      console.log('Result:', JSON.stringify(result, null, 2));
      process.exit(result.success ? 0 : 1);
    })
    .catch(err => {
      console.error('Fatal error:', err);
      process.exit(1);
    });
}