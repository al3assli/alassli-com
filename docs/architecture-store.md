# alassli.com/store.html — المعمارية وهيكل المستودع

## 1. استراتيجية الانتقال التدريجي

الموقع الحالي معروف بأنه static HTML/CSS/JS، ويتضمن:
- `index.html`
- `store.html`
- `styles.css`
- `main.js`
- `ecwid.js`
- `favicon.svg`
- `404.html`
- `robots.txt`
- `sitemap.xml`
- `.htaccess`
- `deploy.sh`

لا تحذف أو تنقل هذه الملفات في البداية. أنشئ التطبيق الجديد داخل مجلد مستقل، ووجّه مسارات محددة إليه بعد الاختبار.

## 2. هيكل مستودع مقترح

```text
alassli-com/
├── legacy/
│   ├── index.html
│   ├── store.html
│   ├── styles.css
│   ├── main.js
│   ├── ecwid.js
│   └── ...
├── apps/
│   └── web/
│       ├── app/
│       ├── components/
│       ├── features/
│       │   ├── auth/
│       │   ├── catalog/
│       │   ├── vendors/
│       │   ├── checkout/
│       │   ├── orders/
│       │   ├── projects/
│       │   ├── messaging/
│       │   └── admin/
│       ├── lib/
│       │   ├── supabase/
│       │   ├── payments/
│       │   └── validation/
│       └── public/
├── packages/
│   ├── ui/
│   ├── types/
│   └── config/
├── supabase/
│   ├── config.toml
│   ├── migrations/
│   ├── seed.sql
│   └── functions/
├── docs/
├── scripts/
│   ├── deploy-ionos.sh
│   └── smoke-test.sh
├── .github/
│   └── workflows/
│       ├── ci.yml
│       └── deploy-ionos.yml
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

هذا هيكل مستهدف وليس وصفاً لما هو موجود حالياً. لا تنقل ملفات legacy فعلياً قبل فحص الروابط وSEO و.htaccess ومسارات Ecwid.

## 3. تقسيم التطبيق إلى وحدات

- Identity: حسابات ومصادقة.
- Organizations: الشركات والعضويات.
- Vendors: ملفات البائعين ومتاجرهم.
- Catalog: المنتجات والخدمات والتصنيفات.
- Checkout: السلة وحساب السعر.
- Orders: الطلبات وحالاتها.
- Projects: المراحل والتسليمات.
- Payments: تكامل مزود الدفع وWebhooks.
- Ledger: دفتر مالي داخلي.
- Downloads: حماية الملفات الرقمية.
- Messaging: المحادثات.
- Reviews: التقييمات.
- Support: التذاكر والنزاعات.
- Admin: أدوات التشغيل والمراجعة.

ابدأ بـ Modular Monolith؛ لا تنشئ Microservices مستقلة في الإصدار الأول.

## 4. فصل البيئات

- Local: Supabase CLI وبيانات اختبار.
- Staging: مشروع Supabase منفصل وموقع معاينة.
- Production: مشروع Supabase إنتاجي وموقع alassli.com.

لا تستخدم قاعدة الإنتاج للاختبارات، ولا تشارك مفاتيح البيئات.

## 5. استراتيجية المسارات

المرحلة الأولى: صفحات الموقع الثابتة تبقى كما هي.  
المرحلة الثانية: صفحات التطبيق الجديدة على مسار أو نطاق فرعي تجريبي.  
المرحلة الثالثة: تحويل مسارات محددة مثل `/store` و`/account` بعد نجاح الاختبارات.  
المرحلة الرابعة: تحديث روابط SEO وsitemap وredirects.  
المرحلة الخامسة: إزالة legacy فقط بعد فترة استقرار ووجود rollback.

## 6. IONOS والنشر

يجب أولاً تحديد منتج IONOS المستخدم:
- Webspace/Shared Hosting: مناسب غالباً للملفات الثابتة وPHP، ولا يفترض دعم Next.js server runtime.
- Deploy Now: يعتمد GitHub Actions ويستهدف المواقع الثابتة وتطبيقات PHP.
- إذا احتاج Next.js إلى Server-Side Rendering أو API routes، استضف runtime في بيئة Node.js مناسبة، واجعل IONOS يستضيف الواجهة الثابتة أو يوجه النطاق حسب البنية المعتمدة.

## 7. النشر المزدوج

### GitHub Actions → IONOS
- CI: lint, typecheck, tests, build.
- لا تنشر من pull request غير موثوق إلى الإنتاج.
- production deployment من `main` بعد الموافقة.
- أسرار النشر في GitHub Secrets/Environment.
- استخدم طريقة النشر التي يحددها إعداد IONOS الفعلي، ولا تخترع schema لـ `.deploy-now/config.yaml`.

### Mac → IONOS
- `deploy.sh` مستقل.
- تحقق من branch وworking tree.
- بناء واختبارات قبل النشر.
- rsync إلى مجلد مؤقت إن أمكن، ثم تبديل آمن.
- لا ترفع `.env` أو ملفات التطوير أو مجلدات الأسرار.
- smoke test بعد النشر.
- سجل commit SHA المنشور.

## 8. معالجة العوائق المعروفة

- كان SSH إلى GitHub يفشل سابقاً برسالة Permission denied / Repository not found؛ يلزم فحص حساب GitHub وremote وصلاحية المستودع.
- كان هناك مجلد `.github/workflows/config` مفقود؛ المسار الصحيح لملفات workflow هو `.github/workflows/`.
- ظهر سابقاً خطأ IONOS بأن `version` مفقود في `.deploy-now/config.yaml`. لا تُضف قيمة تخمينية؛ راجع نوع مشروع Deploy Now وإصدار workflow ومخطط config الموافق له.
- فشل الوصول الحالي إلى ملفات المستودع عبر GitHub connector بـ404؛ يلزم استعادة صلاحية القراءة أو التحقق من اسم المستودع قبل أي commit.

## 9. الأوامر الأولية على Mac

```bash
# من جذر المستودع
git status --short --branch
git remote -v
find . -maxdepth 3 -type f | sort | head -250

# بعد اعتماد Node.js وإعداد التطبيق
node --version
npm --version

# إعداد Supabase محلياً
brew install supabase/tap/supabase
supabase --version
supabase init
supabase start
supabase status
```

لا تنفذ `supabase db push --remote` قبل مراجعة migrations والنسخ الاحتياطي وبيئة staging.
