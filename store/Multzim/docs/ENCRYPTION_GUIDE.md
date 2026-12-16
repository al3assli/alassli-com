# دليل التشفير — منصة alassli

**الإصدار:** 1.0  
**التاريخ:** 2026-12-15  
**يعتمد على:** `202612150001_multi_tenancy_subscriptions.sql`، `202612150002_encryption_layer.sql`

---

## 1. نظرة عامة

طبقة التشفير تحمي البيانات الحساسة في المنصة:
- **IBAN والتفاصيل البنكية** للبائعين (`vendor_onboarding`)
- **مفاتيح API** وأسرار الويب هوكس للخدمات الخارجية
- **معلومات تعريف شخصية (PII)**: أسماء، سجل تجاري، شهادة ضريبية
- **بيانات تعريف طرق الدفع** الحساسة

### مبادئ التصميم
1. **التشفير في طبقة التطبيق** — المفاتيح لا تلمس قاعدة البيانات أبداً
2. **تسلسل هرمي للمفاتيح** — MASTER_KEY → KEK → DEKs (مخزنة مشفرة)
3. **تدقيق كامل** — كل عملية تشفير/فك تشفير/تدوير مفتاح مسجلة
4. **دوران المفاتيح** — دعم استبدال المفاتيح دون فقدان البيانات
5. **RLS صارم** — فقط فريق المنصة (`platform_staff`) يدير المفاتيح

---

## 2. تسلسل المفاتيح (Key Hierarchy)

```
MASTER_KEY (متغير بيئة، 32+ حرف، إنتروبيا عالية)
    │
    ▼ PBKDF2-SHA256 (salt ثابت للفصل)
KEK (Key Encryption Key) — 32 بايت
    │
    ├──▶ DEK: iban-v1 (للتفاصيل البنكية)
    │       └── مشفرة بـ KEK → تخزن في encryption_keys.encrypted_dek
    │
    ├──▶ DEK: api_key-v1 (لمفاتيح API الخارجية)
    │       └── مشفرة بـ KEK
    │
    ├──▶ DEK: webhook_secret-v1 (لأسرار الويب هوكس)
    │       └── مشفرة بـ KEK
    │
    └──▶ DEK: pii-v1 (لمعلومات التعريف الشخصية)
            └── مشفرة بـ KEK
```

**ملاحظة:** `MASTER_KEY` لا يُخزن في قاعدة البيانات أبداً. يُمرر للتطبيق عبر متغير بيئة عند البدء.

---

## 3. الجداول المضافة

| الجدول | الغرض |
|---|---|
| `encryption_keys` | مفاتيح تشفير البيانات (DEKs) مشفرة بـ KEK |
| `external_credentials` | بيانات اعتماد الخدمات الخارجية مشفرة |
| `encryption_audit_log` | سجل تدقيق لجميع عمليات التشفير |
| `vendor_onboarding.*_encrypted` | أعمدة مشفرة للـ IBAN، الاسم، السجل التجاري، الشهادة الضريبية |
| `payment_methods.metadata_encrypted` | بيانات تعريف مشفرة لطرق الدفع |

---

## 4. إعداد متغيرات البيئة

```bash
# المطلوبة
export SUPABASE_URL="https://xxx.supabase.co"
export SUPABASE_ANON_KEY="eyJ..."
export SUPABASE_SERVICE_ROLE_KEY="eyJ..."

# مفتاح التشفير الرئيسي (يجب أن يكون 32+ حرف، إنتروبيا عالية)
# توليد: openssl rand -base64 48
export MASTER_KEY="your-very-long-high-entropy-master-key-here-32-chars-min"

# اختيارية
export PAYMENT_WEBHOOK_SECRET="webhook-secret-for-provider-verification"
export DOWNLOAD_URL_TTL_SECONDS="300"
```

**تحذير:** 
- لا تشارك `MASTER_KEY` أبداً
- خزنه في مدير أسرار (Vault، AWS Secrets Manager، Doppler)
- دورة الحياة: تدوير سنوياً على الأقل

---

## 5. تهيئة المفاتيح الافتراضية

عند أول تشغيل للتطبيق:

```javascript
import { initializeDefaultKeys } from './src/crypto/encryption.js';
import { createSupabaseClient } from './src/adapters/supabase-rest.js';

const db = createSupabaseClient({ serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY });
const encryptionService = await initializeDefaultKeys(db, process.env.MASTER_KEY);
```

هذا ينشئ 4 مفاتيح افتراضية:
- `iban-v1` — للتفاصيل البنكية
- `api_key-v1` — لمفاتيح API
- `webhook_secret-v1` — لأسرار الويب هوكس
- `pii-v1` — للمعلومات الشخصية

---

## 6. استخدام خدمة التشفير

### تشفير IBAN البائع
```javascript
import { getEncryptionService, encryptVendorBankDetails } from './src/crypto/encryption.js';

const encryptionService = getEncryptionService(process.env.MASTER_KEY, db);

// عند حفظ تفاصيل بنكية جديدة
const updates = await encryptVendorBankDetails(encryptionService, vendorId, {
  iban: 'SA1234567890123456789012',
  accountHolderName: 'أحمد محمد علي'
});

// تحديث قاعدة البيانات
await db.update('vendor_onboarding', { vendor_id: `eq.${vendorId}` }, updates);
```

### فك تشفير IBAN (للدفعات)
```javascript
import { decryptVendorBankDetails } from './src/crypto/encryption.js';

const vendor = await db.select('vendor_onboarding', { 
  select: 'iban_encrypted,iban_key_id,account_holder_name_encrypted,account_holder_name_key_id',
  vendor_id: `eq.${vendorId}` 
});

const bankDetails = await decryptVendorBankDetails(encryptionService, vendor[0]);
// { iban: 'SA123...', accountHolderName: 'أحمد محمد علي' }
```

### تخزين مفتاح API خارجي
```javascript
import { encryptExternalCredential } from './src/crypto/encryption.js';

const credential = await encryptExternalCredential(
  encryptionService,
  organizationId,  // أو null
  vendorId,        // أو null
  'stripe',        // service_name
  'api_key',       // credential_type
  'sk_live_abc123', // credential_value
  { description: 'Stripe live secret key for production' }
);

await db.insert('external_credentials', credential);
```

### فك تشفير مفتاح API (مُدقق)
```javascript
import { decryptExternalCredential } from './src/crypto/encryption.js';

const cred = await db.select('external_credentials', { 
  select: '*', 
  id: `eq.${credentialId}` 
});

const decrypted = await decryptExternalCredential(encryptionService, cred[0]);
// { decrypted_value: 'sk_live_abc123', decrypted_metadata: {...} }
```

---

## 7. Endpoints إدارة التشفير (API)

جميع endpoints تتطلب دور `platform_staff`:

| Endpoint | Method | الوصف |
|---|---|---|
| `/api/v1/admin/encryption/keys` | GET | قائمة جميع مفاتيح التشفير |
| `/api/v1/admin/encryption/keys` | POST | إنشاء DEK جديد |
| `/api/v1/admin/encryption/keys/:keyId/rotate` | POST | تدوير مفتاح (إنشاء نسخة جديدة) |
| `/api/v1/admin/encryption/audit` | GET | سجل تدقيق التشفير |
| `/api/v1/admin/encryption/decrypt-test` | POST | اختبار فك تشفير (للتحقق) |
| `/api/v1/admin/external-credentials` | GET | قائمة بيانات الاعتماد الخارجية |
| `/api/v1/admin/external-credentials` | POST | تخزين اعتماد مشفر جديد |
| `/api/v1/admin/external-credentials/:id/decrypt` | GET | فك تشفير اعتماد (مُدقق) |
| `/api/v1/admin/external-credentials/:id` | PATCH | تحديث وصف/حالة |
| `/api/v1/admin/external-credentials/:id` | DELETE | إلغاء اعتماد |

### مثال: إنشاء مفتاح جديد
```bash
curl -X POST http://localhost:3000/api/v1/admin/encryption/keys \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"key_id": "custom-key-v1", "key_purpose": "custom", "metadata": {"description": "Custom encryption for feature X"}}'
```

### مثال: تدوير مفتاح
```bash
curl -X POST http://localhost:3000/api/v1/admin/encryption/keys/iban-v1/rotate \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"key_purpose": "iban", "metadata": {"reason": "Annual key rotation"}}'
```

---

## 8. سكريبت ترحيل البيانات الموجودة

```bash
# تشغيل مرة واحدة بعد نشر طبقة التشفير
MASTER_KEY="$MASTER_KEY" node scripts/migrate-encrypt.js
```

هذا السكريبت:
1. يقرأ البيانات النصية من `vendor_onboarding` و `payment_methods`
2. يشفرها ويكتب للأعمدة المشفرة
3. يتحقق من فك التشفير
4. بعد التحقق اليدوي، اسقط الأعمدة النصية:
```sql
ALTER TABLE vendor_onboarding 
  DROP COLUMN iban, 
  DROP COLUMN account_holder_name, 
  DROP COLUMN vat_certificate_path, 
  DROP COLUMN commercial_registration_number;

ALTER TABLE payment_methods 
  DROP COLUMN metadata;
```

---

## 9. أفضل الممارسات الأمنية

| الممارسة | التوصية |
|---|---|
| **MASTER_KEY** | 256+ بت إنتروبيا، مخزن في مدير أسرار، متداول سنوياً |
| **DEK Rotation** | كل 90-180 يوم للمفاتيح عالية الخطورة (API keys, webhooks) |
| **Access Control** | فقط `platform_staff` يدير المفاتيح؛ `org_admin` يرى بيانات مؤسسته مشفرة |
| **Audit Logging** | راجع `encryption_audit_log` أسبوعياً للأنشطة المشبوهة |
| **Key Compromise** | إذا انكشف DEK: دوّره فوراً، تحقق من `encryption_audit_log` للوصول غير المصرح |
| **Backup** | اخزن نسخة مشفرة من MASTER_KEY في مكان آمن منفصل |
| **Monitoring** | أليرت على: محاولات فك تشفير فاشلة، إنشاء مفاتيح غير متوقع، وصول لبيانات حساسة |

---

## 10. استكشاف الأخطاء

| المشكلة | السبب المحتمل | الحل |
|---|---|---|
| `MASTER_KEY not configured` | متغير البيئة غير مضبوط | أضف `MASTER_KEY` لـ environment |
| `No active DEK found` | المفتاح غير موجود أو مُتقاعد | شغّل `initializeDefaultKeys` أو أنشئ مفتاح جديد |
| `Invalid encrypted data format` | البيانات تالفة أو مفتاح خاطئ | تحقق من `key_id` المستخدم، تأكد من عدم تلف البيانات |
| `Decryption failed` | KEK خاطئ أو auth tag تالف | تأكد من MASTER_KEY الصحيح، تحقق من سلامة البيانات |
| `Key rotation not reflected` | الكاش محلي | استدعي `encryptionService.clearCache()` بعد التدوير |

---

## 11. المراجع

- [NIST SP 800-57 Key Management](https://csrc.nist.gov/publications/detail/sp/800-57-part-1/rev-5/final)
- [OWASP Key Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html)
- [pgcrypto Documentation](https://www.postgresql.org/docs/current/pgcrypto.html)
- [Node.js Crypto API](https://nodejs.org/api/crypto.html)

---

## 12. قائمة التحقق قبل الإنتاج

- [ ] `MASTER_KEY` مولد بـ `openssl rand -base64 48` ومخزن في مدير أسرار
- [ ] مفاتيح افتراضية مهيأة (`initializeDefaultKeys`)
- [ ] بيانات نصية موجودة مُرحّلة (`migrate-encrypt.js`)
- [ ] أعمدة نصية محذوفة بعد التحقق
- [ ] `encryption_audit_log` مُراقب بأليرتات
- [ ] خطة تدوير مفاتيح موثقة (كل 90 يوم للـ API keys)
- [ ] فريق العمليات مُدرّب على endpoints التشفير
- [ ] خطة استجابة لانكشاف مفتاح (Key Compromise Response Plan)