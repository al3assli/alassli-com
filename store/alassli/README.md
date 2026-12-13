# alassli Platform Core

هذه نسخة منصة alassli كما وردت في ملف المتطلبات، وتحتوي على واجهتين عربيتين حديثتين: لوحة تشغيل في `/store`، ومتجر عام للعملاء في `/shop`. ما زالت البيانات التجارية الحقيقية تحتاج ربط Supabase، ولا توجد تطبيقات جوال في هذه المرحلة.

## ما تم بناؤه

- لوحة RTL متجاوبة على `/store` بتصميم حديث (بطاقات زجاجية، تدرجات، رسوم بيانية متحركة بلمسات Gamma) تشمل المؤشرات والكتالوج والطلبات والتحليلات وتحليل السوق والإجراءات السريعة، مع فلترة وبحث، وتجلب مؤشراتها من مسارات API مخصصة، وتعرض حالات فارغة صريحة إلى حين ربط Supabase.
- متجر عام RTL على `/shop` بواجهة حديثة: بطل تفاعلي، كتالوج قابل للبحث والتصفية والترتيب، نافذة تفاصيل، سلة شراء، ومظهر فاتح/داكن. يعرض بيانات API عند توفر Supabase وحالات فارغة صريحة عند غيابها، دون إتمام دفع فعلي أو أي بيانات توضيحية.
- دليل تصميم بصيغة عرض شرائح تفاعلي على `/design` يوثّق الرؤية، الهوية البصرية، المكوّنات، ومعاينات الشاشات (تنقّل بالأسهم وقابل للطباعة). النسخة المولّدة عبر Gamma: https://gamma.app/docs/3bqd5jb1e2uyuom
- API Node.js مع `GET /health` وكتالوج وCheckout وانتقالات الطلبات والتنزيلات وWebhook.
- Supabase REST adapter يمرر Bearer token إلى RLS، ويستخدم service role فقط لمسارات الخادم.
- migration PostgreSQL واسعة تشمل الهوية والمؤسسات والبائعين والكتالوج والطلبات والمشاريع والمدفوعات والدفتر المالي والدعم والتدقيق.
- RLS وسياسات عزل مبدئية، ووظائف `create_checkout_order` و`transition_order` و`create_download_grant` و`record_payment_webhook`.
- اختبارات نقية للمبالغ والعمولة والقيد المزدوج وانتقالات الحالات.

## التشغيل المحلي

```bash
cp .env.example .env
# املأ بيانات Supabase المحلية أو staging
npm test
npm run check
npm start
```

الخادم يستمع على `PORT` الافتراضي 3000. نقطة الصحة لا تحتاج قاعدة بيانات، بينما المسارات التجارية تحتاج Supabase مضبوطًا.

صورة التشغيل تستخدم `Dockerfile` وتعرض `GET /health` كمسار readiness. لا تحتوي الصورة على أسرار أو ملفات `.env`.

يدعم الخادم الآن البادئة `/store`؛ لذلك تعمل عقود API مثل `/store/health` و`/store/api/v1` عند تمريرها إليه. وبما أن النطاق الحالي على IONOS، فإن جعل `alassli.com/store` عامًا يحتاج Reverse Proxy من موقع IONOS إلى النشر أو ربط `alassli.com` نفسه بالمشروع المنشور. سجل DNS وحده لا يستطيع توجيه مسار URL. استضافة IONOS المشتركة لا تفترض تشغيل Node.js أو Reverse Proxy؛ يلزم منتج IONOS يدعم ذلك أو خادم/حاوية مناسبة.

## مسارات API

- `GET /health`
- `GET /api/v1` — فهرس JSON لعقود API.
- `GET /api/v1/dashboard/metrics` — مؤشرات لوحة التشغيل (قوائم فارغة إلى حين ربط Supabase، دون أرقام توضيحية).
- `GET /api/v1/dashboard/market` — تحليل السوق والقنوات (قيم فارغة إلى حين ربط Supabase، دون أرقام توضيحية).
- `GET /store` — لوحة تشغيل المتجر المرئية.
- `GET /shop` — المتجر العام للعملاء.
- `GET /design` — دليل التصميم التفاعلي.
- `GET /api/v1/catalog/products?limit=20&offset=0`
- `GET /api/v1/catalog/services?limit=20`
- `POST /api/v1/checkout/session` — يحتاج Bearer token و`items` و`idempotency_key`.
- `POST /api/v1/orders/:id/transition` — يحتاج Bearer token.
- `POST /api/v1/downloads/:assetId/grant` — يحتاج Bearer token وservice role للتوقيع من Storage.
- `POST /api/v1/webhooks/:provider` — يحتاج `PAYMENT_WEBHOOK_SECRET` و`x-webhook-id`.

تدفق التسوية المعتمد موثق في [مخطط الدفع والعمولة وتسوية البائع](docs/financial-settlement-flow.mmd): نجاح دفع العميل يسجل المعاملة أولًا، ثم تحسب العمولة ويسجل مستحق البائع، وبعد تحقق شروط الاستحقاق فقط تنفذ التسوية ويسجل القيد المالي.

الهيكل الإداري والتشغيلي المقترح موثق في [مخطط الهيكل الإداري](docs/organization-structure.mmd)، وهو مرجع لتقسيم صلاحيات العمليات والتقنية والمالية والتسويق دون إنشاء واجهات إدارية في هذه المرحلة.

![تدفق التسوية المالي](docs/rendered/financial-settlement-flow.png)

![الهيكل الإداري والتشغيلي](docs/rendered/organization-structure.png)

## تطبيق قاعدة البيانات

استخدم Supabase CLI على بيئة محلية أو staging فقط أولًا:

```bash
supabase db reset
# بعد مراجعة واختبار staging فقط:
supabase db push --linked
```

لا تنفذ migration على الإنتاج قبل مراجعة RLS والنسخ الاحتياطي واعتماد سياسة الدفع والخصوصية.

## نقاط لازمة قبل الإنتاج

1. إنشاء مشروع Supabase منفصل لـ staging والإنتاج وضبط Auth وStorage bucket خاص باسم `digital-assets`.
2. إضافة مزود دفع يدعم marketplace/sub-merchants/payouts عبر Adapter مستقل، واعتماد Webhook signature الفعلي بدل السر العام التجريبي الموجود في API.
3. مراجعة سياسات RLS باختبارات مستخدمين متعددة، خصوصًا المؤسسات والبائعين والرسائل والدفتر المالي.
4. مراجعة قانونية سعودية لعقود البائعين والملكية الفكرية والاسترداد وKYC.
5. إضافة مزود بريد transactional ومراقبة وتنبيهات، ثم إعداد GitHub Actions وبيئة IONOS المناسبة.
6. بناء واجهة منفصلة لاحقًا فوق هذه العقود، دون نقل منطق التسعير أو الصلاحيات إلى المتصفح.
