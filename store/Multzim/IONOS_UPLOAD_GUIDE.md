# 📋 دليل رفع ملفات واجهة المنصة على IONOS

هذا الدليل يشرح كيفية رفع واجهة المتجر ولوحة التحكم والإدارة من جهازك إلى استضافة `alassli.com` على IONOS.

---

## 📁 الملفات الجاهزة للرفع

الموجودة في مجلد `ionos_upload/` على جهازك:

```
ionos_upload/
├── store/          → صفحة المتجر الثابتة (معلوماتية: أخبار/كوبونات)
│   ├── store.html  (انسخها كما هي إلى public_html/store.html)
│   ├── styles.css
│   └── app.js
├── shop/           → واجهة المتجر (للعملاء)
│   ├── shop.html
│   ├── styles.css
│   └── app.js
├── admin/          → لوحة الإدارة العليا
│   ├── admin.html
│   ├── styles.css
│   └── app.js
└── auth/           → صفحات التسجيل/الدخول (إن لزم)
    ├── register.html
    ├── register.css
    └── register.js
```

كل ملف تم تعديله ليتصل بـ **منصة API على `https://api.alassli.com`**.

---

## 🔐 الخطوة 1: الدخول إلى لوحة تحكم IONOS

1. افتح متصفحك وانتقل إلى: [https://www.ionos.com](https://www.ionos.com)
2. اضغط على **Login** (تسجيل الدخول)
3. ادخل بيانات حسابك (البريد الإلكتروني وكلمة المرور)
4. بعد الدخول، اضغط على اسم حسابك في الأعلى واختر **Contracts** (العقود)
5. اختر عقد الاستضافة الخاص بموقع `alassli.com`

---

## 📂 الخطوة 2: فتح File Manager (مدير الملفات)

1. في لوحة التحكم، ابحث عن زر **Websites & Domains** أو **Hosting**
2. اضغط على **File Manager** (أو "مدير الملفات")
3. ستفتح نافذة تظهر ملفات موقع `alassli.com`
4. تأكد أنك في المجلد الرئيسي للموقع، 보통 يكون اسمه:
   - `public_html`
   - أو `httpdocs`
   - أو `www`

---

## 📤 الخطوة 3: رفع واجهة لوحة التحكم (store.html)

### الطريقة أ (موصى بها): الرفع كملف واحد

1. في File Manager، اضغط على زر **Upload** (رفع)
2. ارفع ملف `store.html` من مجلد `ionos_upload/store/` إلى المجلد الرئيسي `public_html`
3. الرابط النهائي سيكون: `https://alassli.com/store.html`

> **ملاحظة:** نسخة `store.html` في الجذر هي الصفحة الثابتة المعلوماتية (أخبار الأسواق/الكوبونات) وتستخدم `styles.css` و`main.js` من الجذر — لا ترفع `store/styles.css` أو `store/app.js` إلى الجذر حتى لا تستبدل ملفات الموقع. لوحة التحكم التفاعلية متاحة على `https://api.alassli.com/store`.

---

## 🛍️ الخطوة 4: رفع واجهة المتجر (shop.html)

كرر نفس الخطوات أعلاه مع ملفات مجلد `ionos_upload/shop/`:

### الطريقة أ (ملف واحد):
- ارفع `shop.html` إلى `public_html`
- الرابط: `https://alassli.com/shop.html`

### الطريقة ب (مجلد):
- أنشئ مجلد `shop`
- ارفع `shop.html` وأعد تسميته إلى `index.html`
- ارفع `styles.css` و `app.js`
- الرابط: `https://alassli.com/shop/`

---

## ⚙️ الخطوة 5: رفع لوحة الإدارة (admin.html)

كرر نفس الخطوات مع ملفات مجلد `ionos_upload/admin/`:

### الطريقة أ (ملف واحد):
- ارفع `admin.html` إلى `public_html`
- الرابط: `https://alassli.com/admin.html`

### الطريقة ب (مجلد):
- أنشئ مجلد `admin`
- ارفع `admin.html` وأعد تسميته إلى `index.html`
- ارفع `styles.css` و `app.js`
- الرابط: `https://alassli.com/admin/`

---

## 🔗 الروابط النهائية المتوقعة

بعد الرفع، ستكون واجهاتك متاحة على:

| الواجهة | الرابط | الغرض |
|---|---|---|
| لوحة التحكم | `https://alassli.com/store.html` أو `/store/` | لأصحاب المتاجر |
| واجهة المتجر | `https://alassli.com/shop.html` أو `/shop/` | للعملاء والزوار |
| لوحة الإدارة | `https://alassli.com/admin.html` أو `/admin/` | للإدارة العليا |
| منصة API | `https://api.alassli.com` | للبيانات والعمليات (مفعل مسبقاً) |

---

## ⚠️ ملاحظات مهمة

### 1. الملفات يجب أن ترفع معًا
لكل واجهة، يجب رفع الملفات الثلاثة معًا في نفس المجلد:
- `.html` (الواجهة)
- `.css` (التصميم)
- `.js` (التفاعلات والاتصال بـ API)

إذا رفعت `.html` فقط دون `.js` و `.css`، الواجهة لن تعمل بشكل صحيح.

### 2. API منفصل عن الواجهة
- الواجهة (HTML/CSS/JS) ستكون على `alassli.com`
- جميع طلبات البيانات ستذهب تلقائياً إلى `api.alassli.com`
- تأكد أن نطاق `api.alassli.com` يعمل (هو مفعل بالفعل على Railway)

### 3. البيانات فارغة حالياً
بعد الرفع، ستلاحظ أن الواجهات تظهر فارغة (لا منتجات، لا فواتير). هذا طبيعي لأن قاعدة بيانات Supabase فارغة.

لإضافة بيانات:
1. اذهب إلى [Supabase Dashboard](https://app.supabase.com)
2. اختر مشروع `tbyxujrmzvkzpcxvbffp`
3. اذهب إلى **Table Editor**
4. أضف بيانات في جداول: `products`, `services`, `organizations`, `invoices`

### 4. لا يوجد تسجيل دخول مفعّل بعد
أي شخص يمكنه فتح `alassli.com/store.html` أو `/admin.html`. قبل تشغيل المنصة تجارياً، تحتاج إلى:
- تفعيل **Supabase Auth** (تسجيل الدخول)
- إنشاء أدوار المستخدمين (إدارة، بائع، عميل)
- ضبط سياسات **RLS** (أمان البيانات)

---

## 🧪 كيف تختبر بعد الرفع

1. افتح متصفحاً جديداً
2. اذهب إلى: `https://alassli.com/store.html`
3. يجب أن تظهر واجهة لوحة التحكم باللغة العربية (RTL)
4. افتح: `https://alassli.com/shop.html`
5. يجب أن تظهر واجهة المتجر
6. افتح: `https://alassli.com/admin.html`
7. يجب أن تظهر لوحة الإدارة

إذا ظهرت أي من هذه الصفحات بشكل صحيح، فإن الرفع نجح.

---

## 🆘 إذا واجهت مشكلة

| المشكلة | الحل |
|---|---|
| لا تظهر الصفحة | تأكد من رفع الملفات إلى المجلد الصحيح (`public_html`) |
| التصميم مكسور | تأكد من رفع `styles.css` في نفس مجلد `.html` |
| التفاعلات لا تعمل | تأكد من رفع `app.js` في نفس مجلد `.html` |
| API لا يستجيب | تأكد من أن `api.alassli.com` يعمل (افتح `https://api.alassli.com/health`) |

---

## 📞 الدعم

- IONOS Support: لوحة التحكم → Support → Contact Support
- Supabase Dashboard: https://app.supabase.com
- Railway Project: https://railway.com/project/0a7fd46c-75f5-40b2-9db6-83c1a41f1499

---

**تم إعداد هذا الدليل لـ:** منصة alassli التجارية  
**النطاق الأساسي:** `alassli.com` (على IONOS)  
**منصة API:** `api.alassli.com` (على Railway)