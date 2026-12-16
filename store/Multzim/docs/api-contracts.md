# عقود API الأساسية

## Checkout

`POST /api/v1/checkout/session`

```json
{
  "currency": "SAR",
  "idempotency_key": "checkout-client-generated-unique-key",
  "items": [
    { "product_id": "uuid", "quantity": 1 },
    { "service_id": "uuid", "service_package_id": "uuid", "quantity": 1 }
  ]
}
```

لا يرسل العميل السعر أو العمولة أو الضريبة كمصدر حقيقة. تعيد RPC قراءة الكتالوج المنشور وتثبت snapshot داخل الطلب.

## حالات الطلب

`draft -> pending_payment -> paid -> in_progress -> delivered -> completed`

المسارات البديلة: `cancelled`, `refund_requested`, `partially_refunded`, `refunded`, `disputed`. لا تسمح الواجهة بإرسال انتقال حر؛ RPC تتحقق من المسار والفاعل.

## Webhook

يجب على Adapter الدفع تحويل حدث المزود إلى `provider`, `event_id`, `payload` موحد. تحفظ قاعدة البيانات الحدث مرة واحدة فقط وفق `(provider,event_id)`، ثم تنفذ المعالجة في وظيفة خادمية لاحقة بعد إضافة Adapter المزود النهائي.

## تنزيل رقمي

لا يعاد `storage_path` للعميل. يستدعي API RPC تتحقق من وجود طلب مدفوع وارتباط الأصل بعنصر الطلب، تسجل `download_events`، ثم يصدر الخادم signed URL قصيرة الصلاحية من bucket خاص.
