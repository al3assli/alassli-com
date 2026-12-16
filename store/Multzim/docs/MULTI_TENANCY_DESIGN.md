# تصميم Multi-tenancy للاشتراكات — منصة alassli

**الإصدار:** 1.0  
**التاريخ:** 2026-12-15  
**يعتمد على:** `202612130001_core_platform.sql`

---

## 1. نظرة عامة

هذا التصميم يضيف طبقة **الاشتراكات متعددة المستأجرين** فوق البنية الحالية (`organizations`، `organization_members`، `vendors`، `platform_roles`). يدعم الحالات التالية:

| حالة الاستخدام | الجداول/الدوال الرئيسية |
|---|---|
| **إدارة البائعين (Onboarding/KYC/إيقاف)** | `vendor_onboarding`، `review_vendor_kyc()`، `set_vendor_status()` |
| **التسويات المالية والدفعات** | `organization_subscriptions`، `invoices`، `invoice_items`، `payment_methods`، `payouts` (موجود) |
| **دعم العملاء والنزاعات** | `support_tickets` (موجود)، `disputes` (موجود)، `admin_actions` للتدقيق |
| **تقارير وإحصائيات للإدارة** | `org_health_overview`، `platform_metrics`، `mrr_breakdown` |

---

## 2. نموذج البيانات — مخطط مبسط

```
┌─────────────────────┐       ┌──────────────────────────┐
│   organizations     │ 1:1   │ organization_subscriptions │
│   (المستأجر/الشركة) │◄─────►│ (الاشتراك الفعال + الاستخدام) │
└─────────────────────┘       └───────────┬──────────────┘
                                          │
                    ┌─────────────────────┼─────────────────────┐
                    ▼                     ▼                     ▼
            ┌───────────────┐      ┌───────────────┐      ┌───────────────┐
            │ subscription_ │      │    invoices   │      │  payment_     │
            │    plans      │      │  (الفواتير)    │      │   methods     │
            │  (الكتالوج)    │      └───────┬───────┘      └───────────────┘
            └───────────────┘              ▼
                                   ┌───────────────┐
                                   │ invoice_items │
                                   └───────────────┘
```

**جداول مستقلة:**
- `vendor_onboarding` — سير عمل KYC للبائعين (مرتبط بـ `vendors`)
- `usage_events` — أحداث الاستخدام المقاسة (للفوترة بناءً على الاستخدام)
- `admin_actions` — سجل تدقيق لجميع إجراءات فريق العمليات
- `impersonation_sessions` — جلسات انتحال شخصية مؤقتة للدعم

---

## 3. الأدوار والصلاحيات (RBAC) — المصفوفة المحدثة

| الكيان | مالك المنصة (`platform_owner`) | مدير المنصة (`platform_admin`) | عمليات (`operations`) | مالك المؤسسة (`org_owner`) | مدير المؤسسة (`org_manager`) | عضو المؤسسة (`org_member`) | محاسب (`accountant_viewer`) | البائع (`vendor_owner`) | العميل (`customer`) |
|---|---|---|---|---|---|---|---|---|---|
| **subscription_plans** | ر/ك/ت/ح | ر/ك/ت/ح | ر | ر (عام) | ر (عام) | ر (عام) | ر (عام) | ر (عام) | ر (عام) |
| **organization_subscriptions** | ر/ك/ت/ح | ر/ك/ت/ح | ر/ت | ر | ر | — | ر | — | — |
| **invoices / invoice_items** | ر/ك/ت/ح | ر/ك/ت/ح | ر/ت | ر | ر | — | ر | — | ر (فواتيره) |
| **payment_methods** | ر/ك/ت/ح | ر/ك/ت/ح | ر/ت | ر/ك/ت/ح | ر/ك/ت/ح | — | ر | — | — |
| **vendor_onboarding** | ر/ك/ت/ح | ر/ك/ت/ح | ر/ت (مراجعة KYC) | ر (بائعيه) | ر (بائعيه) | — | — | ر (ذاته) | — |
| **usage_events** | ر/ك/ت/ح | ر/ك/ت/ح | ر | ر | ر | — | ر | — | — |
| **admin_actions** | ر | ر | ر | — | — | — | — | — | — |
| **impersonation_sessions** | ر/ك/ح | ر/ك/ح | ر/ك/ح | — | — | — | — | — | — |
| **vendors (status/KYC)** | ر/ك/ت/ح | ر/ك/ت/ح | ر/ت (إيقاف/موافقة) | ر/ت (بائعيه) | ر/ت (بائعيه) | — | — | ر (ملفه) | ر (عام) |
| **orders/disputes/refunds** | ر/ك/ت/ح | ر/ك/ت/ح | ر/ت | ر (بائعيه) | ر (بائعيه) | — | ر (بائعيه) | ر (طلباته) | ر (طلباته) |

**مفاتيح:** ر = قراءة، ك = إنشاء، ت = تعديل، ح = حذف

> **ملاحظة:** السياسات الفعلية مطبقة في الـ SQL عبر `public.is_platform_staff()`، `public.is_org_admin()`، `public.is_vendor_owner()`.

---

## 4. سير العمل الرئيسية

### 4.1 تسجيل مؤسسة جديدة واشتراك تجريبي
```sql
-- 1. إنشاء المؤسسة (يتم عبر API أو دعوة)
INSERT INTO organizations (name, legal_name) VALUES ('شركة المثال', 'مثال للتجارة ذ.م.م')
RETURNING id;  -- لنفترض 'org-uuid'

-- 2. إضافة المالك كعضو
INSERT INTO organization_members (organization_id, user_id, role)
VALUES ('org-uuid', 'user-uuid', 'owner');

-- 3. إنشاء اشتراك تجريبي (14 يوم افتراضي للخطة Starter)
INSERT INTO organization_subscriptions (organization_id, plan_id, status, current_period_end, trial_ends_at)
SELECT 'org-uuid', id, 'trialing',
       now() + interval '14 days',
       now() + interval '14 days'
FROM subscription_plans WHERE code = 'starter_monthly';
```

### 4.2 ترقية/تخفيض الخطة (مع Proration)
```sql
-- يستدعيها فريق العمليات عبر RPC
SELECT public.change_org_plan(
  'org-uuid',
  (SELECT id FROM subscription_plans WHERE code = 'growth_monthly'),
  true,  -- prorate
  'ترقية بطلب العميل عبر الدعم'
);
```

### 4.3 سير عمل Onboarding البائع (KYC)
```mermaid
flowchart TD
    A[basic_info] --> B[kyc_documents]
    B --> C{مراجعة المنصة}
    C -->|موافقة| D[bank_details]
    C -->|رفض| B
    D --> E[store_setup]
    E --> F[commission_agreement]
    F --> G[completed]
    G --> H[vendor.status = approved]
```

**API لفريق العمليات:**
```sql
-- مراجعة KYC
SELECT public.review_vendor_kyc('vendor-uuid', true, 'المستندات مكتملة وصحيحة');
-- أو رفض
SELECT public.review_vendor_kyc('vendor-uuid', false, 'السجل التجاري منتهي الصلاحية');

-- إيقاف/إعادة تفعيل بائع
SELECT public.set_vendor_status('vendor-uuid', 'suspended', 'مخالفة سياسة المنصة');
SELECT public.set_vendor_status('vendor-uuid', 'approved', 'تم حل المخالفة');
```

### 4.4 الفوترة والدفعات
```sql
-- إنشاء فاتورة دورية (يتم عبر Job شهري)
INSERT INTO invoices (organization_id, subscription_id, number, status, ...)
VALUES ('org-uuid', 'sub-uuid', 'INV-2026-001234', 'open', ...);

-- تسجيل دفع (Webhook من مزود الدفع)
UPDATE invoices
SET status = 'paid', amount_paid_minor = 79900, amount_due_minor = 0, paid_at = now()
WHERE id = 'invoice-uuid';

-- تسوية البائع (مستقل عن اشتراك المؤسسة)
-- يستخدم الجداول الموجودة: commissions, payouts, ledger_entries
```

### 4.5 تتبع الاستخدام (للحدود والفوترة الزائدة)
```sql
-- عند نشر منتج جديد
SELECT public.increment_org_usage('org-uuid', 'products_published', 1);

-- التحقق من الحد قبل السماح بالنشر
SELECT public.org_can_use('org-uuid', 'products_published', 1);
-- إذا false → إرجاع خطأ 403 "تم تجاوز حد الخطة"

-- أحداث مقاسة (للإضافات والفوترة بناءً على الاستخدام)
INSERT INTO usage_events (organization_id, subscription_id, metric, quantity, resource_type, resource_id)
VALUES ('org-uuid', 'sub-uuid', 'storage_gb', 5, 'product_asset', 'asset-uuid');
```

---

## 5. التقارير ولوحة الإدارة (Views)

| View | الوصف | الاستخدام |
|---|---|---|
| `org_health_overview` | صحة كل مؤسسة: الاشتراك، الاستخدام، الفواتير، البائعين، الأعضاء | قائمة المؤسسات في لوحة الإدارة |
| `platform_metrics` | مؤشرات المنصة ككل: منظمات نشطة، MRR، طلبات، تذاكر، نزاعات | كروت الملخص (Dashboard Header) |
| `mrr_breakdown` | MRR مقسم حسب الخطة والدورة | رسم بياني للإيرادات المتكررة |
| `vendor_onboarding_progress` | تقدم Onboarding لكل بائع | قائمة البائعين مع شريط تقدم |

**مثال استعلام للوحة الإدارة:**
```sql
-- جميع المؤسسات مع حالة الاشتراك والاستخدام
SELECT * FROM org_health_overview
WHERE subscription_status IN ('trialing', 'active', 'past_due')
ORDER BY
  CASE subscription_status WHEN 'past_due' THEN 1 WHEN 'trialing' THEN 2 ELSE 3 END,
  current_period_end;

-- مؤشرات المنصة العامة
SELECT * FROM platform_metrics;
```

---

## 6. الأمان والعزل (RLS)

- **جميع الجداول الجديدة مفعّل عليها RLS** (Row Level Security).
- السياسات تتبع نفس النمط المثبت في `core_platform.sql`:
  - `public.is_platform_staff()` — للمنصة (owner/admin/operations)
  - `public.is_org_admin(organization_id)` — لمالك/مدير المؤسسة
  - `public.is_vendor_owner(vendor_id)` — لمالك البائع (فرد أو عبر المؤسسة)
- **البيانات المالية الحساسة** (`payment_methods`، `ledger_entries`، `commissions`) لا تظهر للعملاء العاديين أبدًا.
- **سجل التدقيق** (`admin_actions`، `impersonation_sessions`) متاح فقط لفريق المنصة.

---

## 7. الترحيل والنشر

```bash
# 1. محليًا: اختبر الـ reset الكامل
supabase db reset

# 2. تحقق من عدم وجود أخطاء في الـ migration
supabase migration list

# 3. انشر على Staging
supabase db push --project-ref <staging-ref>

# 4. بعد المراجعة، انشر على Production
supabase db push --project-ref <prod-ref>
```

**ملفات مرتبطة:**
- `supabase/migrations/202612130001_core_platform.sql` — الأساس (يجب أن يسبق هذا الـ migration)
- `supabase/seed.sql` — بيانات بذرة للخطط الافتراضية (يمكن إضافة خطط مخصصة)

---

## 8. نقاط التكامل الخارجية (Before Production)

| المكون | المطلوب | ملاحظات |
|---|---|---|
| **مزود الدفع** | Stripe / Moyasar / HyperPay / PayTabs | تطبيق `payment_provider` adapter في الـ Backend |
| **تخزين KYC** | S3-compatible bucket مشفر | مسارات المستندات في `vendor_onboarding.kyc_documents` |
| **إرسال الفواتير** | Email provider (Resend, SendGrid) | توليد PDF للفواتير وإرسالها عند الإصدار |
| **الويب هوكس** | Endpoint آمن مع التحقق من التوقيع | `webhook_events` الجدول موجود، يحتاج معالج لكل مزود |
| **مراقبة الاستخدام** | Cron job يومي/ساعي | تجميع `usage_events` → تحديث `organization_subscriptions.usage` |

---

## 9. خطوات تالية مقترحة

1. **Backend API** — إضافة endpoints لـ:
   - `POST /api/v1/admin/organizations/:id/subscription/change-plan`
   - `POST /api/v1/admin/vendors/:id/kyc/review`
   - `POST /api/v1/admin/vendors/:id/status`
   - `GET /api/v1/admin/reports/org-health`
   - `GET /api/v1/admin/reports/platform-metrics`

2. **Frontend Dashboard** — صفحات:
   - `/admin/organizations` — قائمة مع فلاتر، إجراءات جماعية
   - `/admin/organizations/:id` — تفصيل: اشتراك، فواتير، استخدام، بائعين، أعضاء
   - `/admin/vendors` — مع فلتر حالة KYC، إجراءات موافقة/رفض/إيقاف
   - `/admin/revenue` — MRR، فواتير مفتوحة، تسويات بائعين

3. **Automation** — Jobs مجدولة:
   - تجديد الاشتراكات المنتهية (مع retry للدفع)
   - إصدار الفواتير الدورية
   - تجميع الاستخدام وإرسال تنبيهات عند 80% من الحد
   - إلغاء الاشتراكات المتأخرة بعد فترة سماح

4. **الامتثال** —
   - تشفير `iban` في `vendor_onboarding` (pgcrypto أو تطبيق)
   - الاحتفاظ بالسجلات وفق متطلبات SAMA/ZATCA
   - سياسة احتفاظ بـ `admin_actions` (سنة على الأقل)

---

## 10. المراجع

- [Supabase RLS Guide](https://supabase.com/docs/guides/auth/row-level-security)
- [PostgreSQL JSONB Functions](https://www.postgresql.org/docs/current/functions-json.html)
- [Stripe Billing Best Practices](https://stripe.com/docs/billing/subscriptions)
- [ZATCA E-invoicing Requirements](https://zatca.gov.sa/ar/E-Invoicing/SystemDevelopers/Pages/default.aspx)