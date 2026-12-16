# 🚀 النشر السريع — Railway (5 دقائق)

## المتطلبات
- حساب [Railway](https://railway.app) (مجاني $5/شهر كحد أقصى)
- مشروع Supabase جاهز (تم تطبيق الـ migrations)
- Node.js 20+ محلياً

---

## الخطوة 1: تثبيت Railway CLI
```bash
npm i -g @railway/cli
railway login
```

## الخطوة 2: النشر
```bash
cd /Users/alassli/Desktop/alassli.com/store/Multzim
./deploy-railway.sh
```

السكريبت سيقوم بـ:
- ✅ توليد مفاتيح آمنة (`MASTER_KEY`, `PAYMENT_WEBHOOK_SECRET`)
- ✅ تشغيل الاختبارات (73 test)
- ✅ فحص الكود
- ✅ إعطاؤك المتغيرات المطلوبة لـ Railway

## الخطوة 3: في Railway Dashboard

### 3.1 إنشاء المشروع
```bash
railway init
# اختر "Empty Project" أو ربط GitHub repo
```

### 3.2 إضافة متغيرات البيئة (Settings → Variables)
| المتغير | القيمة | مطلوب؟ |
|---|---|---|
| `SUPABASE_URL` | `https://tbyxujrmzvkzpcxvbffp.supabase.co` | ✅ |
| `SUPABASE_ANON_KEY` | من Supabase Dashboard → Settings → API | ✅ |
| `SUPABASE_SERVICE_ROLE_KEY` | من Supabase Dashboard → Settings → API | ✅ |
| `MASTER_KEY` | المولدة من السكريبت | ✅ |
| `PAYMENT_WEBHOOK_SECRET` | المولدة من السكريبت | ✅ |
| `APP_URL` | `https://api.alassli.com` | ✅ |

### 3.3 النشر
```bash
railway up
```
أو ادفع للـ GitHub وفعّل Auto-Deploy.

## الخطوة 4: تهيئة مفاتيح التشفير (مرة واحدة فقط)
```bash
railway run node scripts/init-encryption-keys.mjs
```
> المتطلب: وجود `scripts/init-encryption-keys.mjs` (يستخدم Supabase REST adapter، وليس `supabase-js` مباشرة). لا تستخدم `node -e` بصيغة ESM هنا.

## الخطوة 5: تسجيل Cron Jobs في Supabase
> المتطلب: تطبيق `202612160001_fix_scheduled_jobs.sql` (يضيف عمود `command` ويصلح `register_cron_job` وأرقام الفواتير). الأوقات أدناه بتوقيت UTC.

في Supabase Dashboard → SQL Editor:
```sql
-- Daily 02:00 UTC - تجديد الاشتراكات
SELECT public.register_cron_job('daily_subscription_renewal', '0 2 * * *', 'SELECT public.process_subscription_renewals();', 'subscription_renewal', '{}'::jsonb, true);

-- Daily 02:30 UTC - فواتير دورية
SELECT public.register_cron_job('daily_invoice_generation', '30 2 * * *', 'SELECT public.generate_recurring_invoices();', 'invoice_generation', '{}'::jsonb, true);

-- Hourly - تجميع الاستخدام
SELECT public.register_cron_job('hourly_usage_aggregation', '0 * * * *', 'SELECT public.aggregate_usage_events(2);', 'usage_aggregation', '{}'::jsonb, true);

-- Every 6h - تنبيهات الاستخدام
SELECT public.register_cron_job('usage_alerts_check', '0 */6 * * *', 'SELECT public.check_usage_alerts();', 'usage_alerts', '{}'::jsonb, true);

-- Daily 03:00 UTC - متأخرات
SELECT public.register_cron_job('daily_past_due_notification', '0 3 * * *', 'SELECT public.notify_past_due();', 'past_due_notification', '{}'::jsonb, true);

-- Daily 03:30 UTC - تجارب تنتهي
SELECT public.register_cron_job('daily_trial_ending_notification', '30 3 * * *', 'SELECT public.notify_trial_ending();', 'trial_ending_notification', '{}'::jsonb, true);

-- Daily 04:00 UTC - دفعات بائعين
SELECT public.register_cron_job('daily_payout_processing', '0 4 * * *', 'SELECT public.process_pending_payouts();', 'payout_processing', '{}'::jsonb, true);

-- Weekly Mon 05:00 UTC - KYC
SELECT public.register_cron_job('weekly_kyc_expiry_check', '0 5 * * 1', 'SELECT public.check_kyc_expiry();', 'kyc_expiry_check', '{}'::jsonb, true);

-- Daily 05:30 UTC - تنظيف
SELECT public.register_cron_job('daily_cleanup_sessions', '30 5 * * *', 'SELECT public.cleanup_expired_sessions();', 'cleanup_expired_sessions', '{}'::jsonb, true);

-- تحقق: يجب أن يُرجع 9
SELECT count(*) AS cron_jobs FROM cron.job;
SELECT job_name, cron_schedule, enabled FROM public.scheduled_jobs ORDER BY job_name;
```

## ✅ التحقق
| المسار | الوصف |
|---|---|
| `https://<app>.up.railway.app/health` | Health check |
| `https://<app>.up.railway.app/api/v1` | API index |
| `https://<app>.up.railway.app/admin/` | لوحة الإدارة |
| `https://<app>.up.railway.app/api/v1/admin/jobs` | حالة المهام |

## 🔗 Webhooks (اختياري)
أضف في Railway Variables:
```
WEBHOOK_SUBSCRIPTION_RENEWED=https://<app>.up.railway.app/api/v1/webhooks/subscription-renewed
WEBHOOK_USAGE_ALERT=https://<app>.up.railway.app/api/v1/webhooks/usage-alert
WEBHOOK_SUBSCRIPTION_PAST_DUE=https://<app>.up.railway.app/api/v1/webhooks/past-due
WEBHOOK_KYC_EXPIRY=https://<app>.up.railway.app/api/v1/webhooks/kyc-expiry
```

---

## 🆘 استكشاف الأخطاء

| المشكلة | الحل |
|---|---|
| `SUPABASE_NOT_CONFIGURED` | تأكد من Variables في Railway |
| `MASTER_KEY not configured` | أضف MASTER_KEY في Variables |
| `pg_cron not enabled` | Supabase Dashboard → Extensions → Enable pg_cron |
| `column "command" of relation "scheduled_jobs" does not exist` | طبّق `202612160001_fix_scheduled_jobs.sql` ثم أعد `register_cron_job` |
| Build fails | `railway logs` للتفاصيل |

---

## 📞 الدعم
- Railway Docs: https://docs.railway.app
- Supabase Docs: https://supabase.com/docs
- Issues: GitHub repo