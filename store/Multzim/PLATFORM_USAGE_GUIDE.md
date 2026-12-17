# 📖 دليل استخدام منصة alassli التجارية وواجهات API

هذا الدليل يشرح كيفية استخدام واجهات المنصة الثلاث (المتجر، لوحة التحكم، الإدارة) وكيفية استدعاء واجهات API للبرمجة والتطبيقات الخارجية.

---

## 🎯 نظرة عامة على المنصة

| الواجهة | الرابط | المستخدم المستهدف | الغرض |
|---|---|---|---|
| واجهة المتجر | `https://alassli.com/shop.html` | العملاء والزوار | تصفح المنتجات، سلة الشراء، إتمام الطلبات |
| لوحة التحكم | `https://alassli.com/store.html` | أصحاب المتاجر | إدارة المنتجات، الطلبات، المؤشرات |
| لوحة الإدارة | `https://alassli.com/admin.html` | الإدارة العليا | إدارة المؤسسات، البائعين، الفواتير، التقارير |
| منصة API | `https://api.alassli.com/api/v1` | المطورين، تطبيقات الجوال | برمجية للتكامل مع المنصة |

---

## 🛍️ الجزء الأول: استخدام واجهات المستخدم

### 1. واجهة المتجر العام (`/shop.html`)

**للزوار والعملاء**

#### ما يمكنك فعله:
- تصفح المنتجات والخدمات المتاحة
- البحث والتصفية حسب النوع والسعر والتقييم
- عرض تفاصيل المنتج (النافذة المنبثقة)
- إضافة منتجات إلى سلة الشراء
- التبديل بين المظهر الفاتح والداكن

#### كيفية الاستخدام:
1. افتح `https://alassli.com/shop.html`
2. استخدم شريط البحث للبحث عن منتج
3. استخدم الفلاتر على اليسار للتصفية حسب الفئة أو السعر
4. انقر على أي منتج لعرض تفاصيله
5. أضف المنتجات إلى السلة باستخدام زر "إضافة للسلة"
6. انتقل إلى السلة لمراجعة الطلب

> ⚠️ حالياً لا توجد عملية دفع فعلية مفعلة. السلة تخزن البيانات محلياً فقط.

---

### 2. لوحة التحكم لأصحاب المتاجر (`/store.html`)

**لأصحاب المتاجر والبائعين**

#### ما يمكنك فعله:
- عرض مؤشرات الأداء (المبيعات، الطلبات، الإيرادات)
- إدارة كتالوج المنتجات والخدمات
- عرض الطلبات الواردة وتحديث حالاتها
- عرض تحليلات السوق والقنوات المبيعاتية

#### كيفية الاستخدام:
1. افتح `https://alassli.com/store.html`
2. انتقل بين الأقسام باستخدام القائمة الجانبية
3. عرض المؤشرات في لوحة القيادة الرئيسية
4. إدارة المنتجات من قسم "الكتالوج"
5. متابعة الطلبات من قسم "الطلبات"

> ⚠️ البيانات تظهر فارغة حالياً لأن لا توجد منتجات أو طلبات في قاعدة البيانات. أضف بيانات عبر Supabase Dashboard أولاً.

---

### 3. لوحة الإدارة العليا (`/admin.html`)

**لموظفي المنصة والإدارة العليا**

#### ما يمكنك فعله:
- إدارة المنظمات والمؤسسات المشتركة
- مراجعة طلبات انضمام البائعين والتحقق من هوياتهم (KYC)
- إدارة الفواتير ووضع علامة "مدفوعة"
- عرض التقارير (MRR، صحة المنظمات، أداء البائعين)
- مراجعة السجل التدريبي لجميع الإجراءات
- إدارة مفاتيح التشفير والبيانات الآمنة

#### كيفية الاستخدام:
1. افتح `https://alassli.com/admin.html`
2. استخدم القائمة الجانبية للانتقال بين الأقسام
3. إدارة المنظمات من قسم "المنظمات"
4. مراجعة البائعين من قسم "البائعين"
5. عرض التقارير من قسم "التقارير"

---

## 🔌 الجزء الثاني: واجهات API (للمطورين)

جميع واجهات API موجودة على:
```
https://api.alassli.com/api/v1
```

### المصادقة (Authentication)

بعض الواجهات تحتاج رمز توثيق (Bearer Token) يُرسل في رأس الطلب:

```http
Authorization: Bearer <YOUR_TOKEN>
```

| نوع الواجهة | تحتاج توثيق؟ |
|---|---|
| `/health` | ❌ لا |
| `/api/v1` (فهرس) | ❌ لا |
| `/api/v1/catalog/products` | ❌ لا |
| `/api/v1/catalog/services` | ❌ لا |
| `/api/v1/dashboard/metrics` | ❌ لا |
| `/api/v1/dashboard/market` | ❌ لا |
| `/api/v1/checkout/session` | ✅ نعم (Bearer token) |
| `/api/v1/orders/:id/transition` | ✅ نعم (Bearer token) |
| `/api/v1/downloads/:assetId/grant` | ✅ نعم (Bearer token + service role) |
| `/api/v1/webhooks/:provider` | ✅ نعم (x-webhook-secret) |
| `/api/v1/admin/*` | ✅ نعم (Bearer token + دور موظف) |

---

### 1. فحص حالة المنصة

```bash
curl https://api.alassli.com/health
```

**الاستجابة:**
```json
{
  "ok": true,
  "service": "alassli-platform",
  "supabaseConfigured": true,
  "ui": ["store-dashboard", "public-storefront"]
}
```

---

### 2. فهرس واجهات API

```bash
curl https://api.alassli.com/api/v1
```

يعيد قائمة بجميع النقاط البرمجية المتاحة.

---

### 3. كتالوج المنتجات

```bash
curl "https://api.alassli.com/api/v1/catalog/products?limit=20&offset=0"
```

**المعلمات:**
| المعلمة | الوصف | افتراضي |
|---|---|---|
| `limit` | عدد المنتجات لكل صفحة (أقصى 100) | 20 |
| `offset` | Número البداية للتصفح | 0 |
| `category_id` | تصفية حسب فئة معينة | غير محدد |

**مثال JavaScript (fetch):**
```javascript
fetch('https://api.alassli.com/api/v1/catalog/products?limit=50')
  .then(res => res.json())
  .then(data => console.log(data.data))
```

---

### 4. كتالوج الخدمات

```bash
curl "https://api.alassli.com/api/v1/catalog/services?limit=20"
```

---

### 5. مؤشرات لوحة التحكم

```bash
curl https://api.alassli.com/api/v1/dashboard/metrics
```

**الاستجابة:**
```json
{
  "data": {
    "metrics": [],
    "currency": "SAR",
    "connected": true
  }
}
```

---

### 6. تحليل السوق

```bash
curl https://api.alassli.com/api/v1/dashboard/market
```

---

### 7. إنشاء جلسة دفع (Checkout)

**تحتاج توثيق (Bearer token)**

```bash
curl -X POST https://api.alassli.com/api/v1/checkout/session \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "items": [
      { "product_id": "prod-123", "quantity": 2 }
    ],
    "currency": "SAR",
    "idempotency_key": "unique-key-001"
  }'
```

**المعلمات المطلوبة:**
| الحقل | النوع | الوصف |
|---|---|---|
| `items` | مصفوفة | قائمة المنتجات المطلوبة |
| `idempotency_key` | نص | مفتاح فريد لمنع التكرار (أقصى 120 حرف) |
| `currency` | نص | العملة (افتراضي: SAR) |

---

### 8. تغيير حالة طلب

**تحتاج توثيق (Bearer token)**

```bash
curl -X POST https://api.alassli.com/api/v1/orders/ORDER_ID/transition \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "to_status": "confirmed"
  }'
```

**الحالات المتاحة:** `pending` → `confirmed` → `shipped` → `delivered` → `cancelled`

---

### 9. منح تحميل أصل رقمي

**تحتاج توثيق + خدمة دور (service role)**

```bash
curl -X POST https://api.alassli.com/api/v1/downloads/ASSET_ID/grant \
  -H "Authorization: Bearer YOUR_TOKEN"
```

---

### 10. استلام webhook من مزود الدفع

```bash
curl -X POST https://api.alassli.com/api/v1/webhooks/stripe \
  -H "Content-Type: application/json" \
  -H "x-webhook-id: evt_123456" \
  -H "x-webhook-secret: YOUR_WEBHOOK_SECRET" \
  -d '{
    "id": "evt_123456",
    "type": "payment_intent.succeeded",
    "data": { ... }
  }'
```

---

## 🔐 الجزء الثالث: المصادقة والأمان

### كيفية الحصول على رمز توثيق (Bearer Token)

حالياً لا يوجد واجهة تسجيل دخول مفعلة. للحصول على رمز توثيق:

1. اذهب إلى **Supabase Dashboard → Authentication → Users**
2. أنشئ مستخدماً جديداً
3. استخدم رمز الجلسة (session token) من Supabase في رأس الطلب:
   ```http
   Authorization: Bearer <supabase_session_token>
   ```

### أدوار المستخدمين المتوقعة

| الدور | الصلاحيات |
|---|---|
| `admin` | الوصول الكامل لجميع واجهات الإدارة |
| `vendor` | إدارة منتجاته وطلباته فقط |
| `customer` | عرض المنتجات وإنشاء طلبات |
| `platform_staff` | الوصول لواجهة الإدارة العليا |

---

## 📱 الجزء الرابع: تطبيقات الجوال

تطبيقات الجوال المستقبلية ستتصل بـ:

```
https://api.alassli.com/api/v1/*
```

### مثال على استدعاء API من تطبيق جوال (JavaScript/React Native):

```javascript
const API_BASE = 'https://api.alassli.com/api/v1';

// جلب المنتجات
async function getProducts() {
  const res = await fetch(`${API_BASE}/catalog/products?limit=20`);
  const data = await res.json();
  return data.data;
}

// إنشاء طلب دفع
async function createCheckout(token, items) {
  const res = await fetch(`${API_BASE}/checkout/session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      items: items,
      idempotency_key: Date.now().toString()
    })
  });
  return await res.json();
}
```

---

## ⚠️ أكواد الأخطاء الشائعة

| الكود | المعنى | الحل |
|---|---|---|
| `200` |成功 | الطلب نجح |
| `400` | طلب خاطئ | تحقق من البيانات المرسلة |
| `401` | غير مصرح | تحتاج رمز توثيق (Bearer token) |
| `403` | ممنوع | لا تملك الصلاحية لهذا الإجراء |
| `404` | غير موجود | الرابط غير صحيح أو المنتج غير موجود |
| `409` | تعارض | طلب مكرر أو مورد موجود بالفعل |
| `429` | عدد طلبات كبير جداً | انتظر وحاول مرة أخرى |
| `500` | خطأ داخلي في الخادم | جرب مرة أخرى أو تواصل مع الدعم |
| `503` | الخدمة غير متاحة | Supabase غير مضبط أو الخادم متوقف |

---

## 🧪 كيف تختبر الواجهات

### باستخدام المتصفح:
افتح أي من الروابط التالية مباشرة:
- `https://api.alassli.com/health`
- `https://api.alassli.com/api/v1`
- `https://api.alassli.com/api/v1/catalog/products`

### باستخدام curl (سطر الأوامر):
```bash
# فحص الحالة
curl https://api.alassli.com/health

# عرض المنتجات
curl "https://api.alassli.com/api/v1/catalog/products?limit=10"

# عرض الخدمات
curl "https://api.alassli.com/api/v1/catalog/services?limit=10"
```

---

## 🔧 استكشاف الأخطاء

### الواجهة تظهر فارغة
- تأكد من إضافة بيانات في Supabase Dashboard → Table Editor
- تأكد أن Supabase متصل: `https://api.alassli.com/health` يجب أن يظهر `supabaseConfigured: true`

### خطأ 401 في API
- تأكد من إرسال رأس `Authorization: Bearer <token>`
- تأكد أن الرمز صحيح ولم ينتهِ صلاحيته

### الرابط لا يعمل مع `/` في النهاية
- تأكد من عدم وضع `/` في نهاية روابط API
- ✅ صحيح: `.../catalog/products`
- ❌ خطأ: `.../catalog/products/`

---

## 📞 الدعم

| العنصر | الرابط/الوسيلة |
|---|---|
| منصة API | `https://api.alassli.com` |
| Supabase Dashboard | https://app.supabase.com |
| Railway Dashboard | https://railway.com/project/0a7fd46c-75f5-40b2-9db6-83c1a41f1499 |
| IONOS Control Panel | https://www.ionos.com |

---

**إصدار الدليل:** 1.0  
**التاريخ:** ديسمبر 2026  
**المنصة:** alassli التجارية على `api.alassli.com`