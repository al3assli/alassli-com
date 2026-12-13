# alassli.com — مخطط قاعدة البيانات

**الإصدار:** 0.1 — نموذج منطقي أولي  
**قاعدة البيانات:** PostgreSQL عبر Supabase

## 1. مبادئ التصميم

- UUID للمفاتيح الأساسية.
- `auth.users` هو مصدر هوية المصادقة، و`profiles` ملف التطبيق.
- فصل أدوار المنصة عن عضوية المؤسسة وعن صفة البائع.
- تخزين الأموال بوحدات العملة الصغرى كـ BIGINT لتجنب أخطاء floating point.
- حفظ Snapshot للسعر والعمولة والضريبة في عناصر الطلب.
- لا تخزن بيانات البطاقات.
- سجل مالي append-only؛ التصحيح بقيد عكسي لا بتعديل القيد السابق.
- RLS على جميع الجداول التي يصل إليها العميل.
- SQL في هذا الإصدار نواة تأسيسية، ويحتاج مراجعة قبل تطبيقه على الإنتاج.

## 2. نطاق الجداول

### الهوية والمؤسسات
- profiles
- platform_roles
- organizations
- organization_members

### البائعون والكتالوج
- vendors
- vendor_stores
- categories
- products
- product_assets
- services
- service_packages

### التجارة والمشاريع
- carts (يمكن إبقاؤها client-side مؤقتاً أو إضافتها لاحقاً)
- orders
- order_items
- payments
- projects
- milestones
- deliverables

### المالية والحوكمة
- ledger_accounts
- ledger_entries
- commissions
- payouts
- refund_requests
- disputes
- audit_logs

### التفاعل
- conversations
- conversation_members
- messages
- reviews
- support_tickets
- notifications
- download_events

## 3. العلاقات

- profile 1:N orders
- profile 1:N organization_members
- organization 1:N organization_members
- profile 0:1 vendor
- vendor 1:N products/services/stores
- order 1:N order_items
- order 0:N payments
- order 0:1 project (قد يصبح 1:N إذا دعمنا مشاريع متعددة لكل طلب)
- project 1:N milestones/deliverables
- payment 1:N ledger_entries
- order 0:N refund_requests/disputes

## 4. قواعد مالية

- العملة الافتراضية SAR، مع حقل currency ISO 4217.
- `amount_minor` يمثل الهللات في SAR.
- العمولة تحفظ كنسبة basis points أو مبلغ ثابت مع حفظ قيمة الحساب الفعلية.
- لا يتم حساب مستحق البائع من الواجهة.
- كل حركة مالية يجب أن تحمل مرجعاً خارجياً أو داخلياً فريداً.
- مجموع القيود المدينة والدائنة لكل معاملة يجب أن يتوازن ضمن دفتر القيد المزدوج.
- عمليات الاسترداد الجزئي لا تتجاوز المبلغ المدفوع بعد الاستردادات السابقة.

## 5. سياسات RLS المطلوبة

| الجدول | العميل | البائع | الإدارة |
|---|---|---|---|
| profiles | قراءة/تعديل ملفه المحدود | نفسه | وفق الصلاحية |
| orders | طلباته | الطلبات المسندة إليه فقط | تشغيل مخول |
| order_items | عناصر طلباته | العناصر التابعة له فقط | تشغيل مخول |
| products | المنشور فقط | منتجات متجره | مراجعة/إدارة |
| services | المنشور فقط | خدماته | مراجعة/إدارة |
| projects | مشاريعه | المشاريع المسندة إليه | تشغيل مخول |
| messages | محادثاته | محادثاته | وفق سياسة الدعم |
| ledger_entries | لا وصول مباشر | ملخص مستحقاته فقط | المالية المخولة |

لا تعتبر هذه المصفوفة بديلاً عن سياسات SQL الفعلية. يجب اختبار كل سياسة بمستخدمين مختلفين.

## 6. الترحيلات

- لا تعدل قاعدة الإنتاج يدوياً بعد اعتماد Supabase CLI.
- كل تغيير في `supabase/migrations` بملف مؤرخ.
- اختبر `supabase db reset` محلياً قبل الدمج.
- استخدم بيئة staging قبل production.
- لا تضع مفاتيح أو كلمات مرور داخل ملفات migration.
