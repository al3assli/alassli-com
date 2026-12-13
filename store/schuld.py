from pathlib import Path
import zipfile, textwrap, os

base = Path(__file__).resolve().parents[1] / "platform-blueprint"
(base / "docs").mkdir(parents=True, exist_ok=True)
(base / "supabase" / "migrations").mkdir(parents=True, exist_ok=True)
(base / "project-skeleton" / ".github" / "workflows").mkdir(parents=True, exist_ok=True)

docs = {}

docs["01-PRD.md"] = r"""# alassli.com — وثيقة متطلبات المنتج (PRD)

**الإصدار:** 0.1 — مسودة تأسيسية  
**الحالة:** جاهزة للمراجعة والاعتماد قبل التنفيذ  
**العلامة:** alassli  
**النموذج:** Hybrid Marketplace  
**الجمهور:** الأفراد والشركات  
**الانتقال:** Gradual Migration  
**البنية الخلفية المعتمدة:** Supabase

## 1. الملخص التنفيذي

alassli منصة تجارة وخدمات تقنية تجمع بين متجر تملكه المنصة وسوق متعدد البائعين. تتيح شراء المنتجات الرقمية، وطلب الخدمات التقنية، والتعاقد على مشاريع برمجية مخصصة، مع إدارة دورة الطلب والتواصل والتسليم والتقييم والاسترداد.

تُبنى المنصة تدريجياً فوق الموقع الحالي دون إيقافه أو استبداله دفعة واحدة. يحتفظ الموقع الحالي بصفحات العرض الثابتة أثناء بناء التطبيق الجديد، ثم تُحوّل المسارات والوظائف على دفعات بعد اجتياز اختبارات القبول.

## 2. المشكلة والفرصة

يحتاج العملاء إلى مكان موحد لاكتشاف منتجات المطورين وخدماتهم وطلب مشاريع تقنية، بينما يحتاج المطورون والشركات إلى قناة بيع وإدارة طلبات ومدفوعات وعملاء. وتوفر alassli طبقة سوق موحدة مع ضوابط الجودة والحقوق والتسليم.

## 3. الرؤية والأهداف

### الرؤية
أن تصبح alassli سوقاً موثوقاً للمنتجات الرقمية والخدمات والحلول البرمجية في السوق السعودي، قابلاً للتوسع إقليمياً.

### أهداف الإصدار الأول
- بيع منتجات رقمية تابعة للمنصة وبائعين معتمدين.
- نشر خدمات تقنية بباقات وأسعار واضحة أو بطلب عرض سعر.
- استقبال طلبات المشاريع المخصصة وإدارتها بمراحل.
- دعم حسابات الأفراد والشركات والبائعين.
- توفير إدارة مركزية للمنتجات والبائعين والطلبات والنزاعات.
- ربط الدفع بمزود يدعم نموذج السوق أو التسويات النظامية.
- توفير سجل مالي وتدقيقي لكل حركة حساسة.
- الحفاظ على استمرارية الموقع الحالي أثناء الانتقال.

### خارج النطاق في الإصدار الأول
- تطبيقات iOS وAndroid أصلية.
- محفظة مالية داخلية أو حفظ أموال العملاء نيابة عنهم.
- نظام ضمان/escrow مستقل دون شريك مرخص ومراجعة قانونية.
- بنية Microservices موزعة.
- سوق عالمي متعدد العملات والضرائب.
- نظام توظيف أو إدارة موارد بشرية كامل.

## 4. شرائح المستخدمين

1. زائر: يتصفح المنتجات والخدمات والمطورين.
2. عميل فرد: يشتري ويطلب الخدمات ويتابع طلباته.
3. عميل شركة: يدير مؤسسة وأعضاء وطلبات وفواتير.
4. بائع/مطور مستقل: ينشئ ملفاً ومتجراً وينشر عروضه ويدير الطلبات.
5. بائع شركة تقنية: يدير ملف شركة وأعضاء وخدمات ومنتجات.
6. موظف تشغيل: يراجع المحتوى والطلبات والدعم ضمن صلاحيات محددة.
7. مدير المنصة: يدير السياسات والاعتمادات والنزاعات والتقارير.
8. مالك المنصة: صلاحيات عليا وإدارة الإعدادات الحساسة.

## 5. نطاق الوظائف

### 5.1 الكتالوج
- تصنيفات متعددة المستويات.
- منتجات رقمية: ملفات، إصدارات، ترخيص، تعليمات تثبيت.
- خدمات تقنية: وصف، نطاق، مخرجات، مدة، باقات، إضافات.
- ملفات تعريف المطورين والشركات.
- بحث ومرشحات حسب النوع والتخصص والسعر والتقييم.
- حالات نشر: مسودة، قيد المراجعة، منشور، مرفوض، مؤرشف.

### 5.2 التجارة والطلبات
- سلة وCheckout.
- إنشاء طلب وعناصر طلب مع تثبيت نسخة السعر والعمولة وقت الشراء.
- حالات دفع منفصلة عن حالات التنفيذ.
- قسائم/خصومات في إصدار لاحق أو بعد ضبط قواعدها.
- إشعارات تأكيد الطلب وتحديثاته.

### 5.3 المشاريع المخصصة
- نموذج طلب مشروع وملفات مرفقة.
- طلب عرض سعر ومناقشة النطاق.
- عرض سعر بإصدار وتاريخ صلاحية.
- اتفاق نطاق عمل ومخرجات ومراحل ومعايير قبول.
- تسليم مرحلي وملاحظات وتعديلات موثقة.
- قبول أو رفض مسبب، ثم معالجة الاستحقاق وفق العقد ومزود الدفع.

### 5.4 حسابات الشركات
- إنشاء مؤسسة وربط أعضاء بها.
- أدوار داخل المؤسسة: مالك، مدير، عضو، محاسب/مشاهد.
- عزل بيانات المؤسسة عن المؤسسات الأخرى.
- إمكانية إسناد الطلبات وإدارة الفواتير.

### 5.5 السوق متعدد البائعين
- طلب انضمام بائع والتحقق والمراجعة.
- متجر بائع وصفحته العامة.
- نشر منتجات وخدمات بعد اعتمادها.
- إعداد عمولة بحسب نوع العرض/اتفاقية البائع.
- تقارير المبيعات ومستحقات البائع.
- عدم تفعيل التحويلات المالية قبل اعتماد مزود الدفع وإجراءات KYC/التسوية.

### 5.6 الدعم والنزاعات والاسترداد
- تذاكر دعم مرتبطة بطلب.
- طلب استرداد مع سبب وأدلة.
- مسار مراجعة وقرار موثق.
- النزاعات لا تعدل السجلات المالية الأصلية؛ تسجل قيود عكسية.
- السياسة النهائية تخضع للمراجعة النظامية السعودية.

## 6. قواعد العمل الأساسية

- كل طلب يملك عميلاً واحداً، ويمكن أن يحتوي عناصر متعددة وفق تصميم Checkout.
- يجب تحديد ما إذا كان الطلب متعدد البائعين مسموحاً في الإصدار الأول؛ التوصية الأولية: فصل Checkout لكل بائع لتبسيط التسوية.
- لا يصبح المنتج الرقمي قابلاً للتنزيل إلا بعد تحقق حالة الدفع.
- روابط الملفات الخاصة قصيرة الصلاحية، والتنزيلات مسجلة.
- السعر والضريبة والعمولة تحفظ كقيم Snapshot في الطلب.
- لا يستطيع البائع تعديل السعر أو مواصفات عنصر بعد الشراء.
- لا يُصرف مستحق البائع بناءً على تغيير من المتصفح؛ مصدر الاستحقاق عملية موثقة من الخادم.
- لا يتم حذف الطلبات أو القيود المالية حذفاً فعلياً؛ تستخدم حالات إلغاء/عكس وسجل تدقيق.
- الملكية الفكرية والترخيص محددان في صفحة المنتج أو اتفاق المشروع.

## 7. مؤشرات النجاح (KPIs)

- عدد الطلبات المدفوعة والمكتملة.
- GMV: إجمالي قيمة المعاملات.
- صافي إيرادات المنصة.
- Take Rate: متوسط نسبة عمولة المنصة.
- معدل تحويل الزيارة إلى شراء.
- عدد البائعين المعتمدين والنشطين.
- نسبة التسليم في الموعد.
- معدل الاسترداد والنزاعات.
- معدل تكرار الشراء.
- زمن الاستجابة للدعم.

## 8. متطلبات تجربة المستخدم

- العربية RTL هي اللغة الافتراضية، مع دعم الإنجليزية.
- واجهة متجاوبة للهاتف واللوحي وسطح المكتب.
- تمييز واضح بين منتج رقمي وخدمة ومشروع مخصص.
- إظهار السعر والضريبة والمدة ونطاق العمل قبل الدفع.
- إظهار اسم مقدم الخدمة وصفته.
- إمكانية الوصول إلى الفواتير وسجل الطلبات.
- حالات واضحة للطلب والدفع والتنفيذ والاسترداد.

## 9. معايير قبول الإصدار الأول

1. يستطيع الزائر تصفح المنتجات والخدمات دون تسجيل.
2. يستطيع العميل إنشاء حساب وإكمال شراء منتج تجريبي عبر بوابة اختبار.
3. لا يمكن تنزيل ملف خاص قبل تحقق الدفع من الخادم.
4. يستطيع العميل إرسال طلب مشروع ومرفقاته.
5. يستطيع البائع التقدم للانضمام ولا ينشر قبل الاعتماد.
6. يستطيع البائع إنشاء منتج/خدمة وإرسالها للمراجعة.
7. يستطيع المشغل اعتماد أو رفض العرض مع تسجيل السبب.
8. يستطيع العميل والبائع متابعة حالة الطلب ضمن صلاحياتهما.
9. لا يستطيع مستخدم قراءة طلبات أو ملفات مستخدم آخر.
10. تعمل صفحات الموقع الحالية خلال الانتقال، مع خطة رجوع لكل تحويل مسار.
11. تنجح اختبارات RLS والاختبارات الحرجة قبل النشر.
12. لا توجد مفاتيح سرية في ملفات الواجهة أو المستودع.

## 10. الافتراضات والقرارات المفتوحة

- اعتماد مزود دفع محدد يدعم marketplace/sub-merchants/payouts لم يُحسم بعد.
- نسب العمولة النهائية وسياسة الاشتراكات لم تعتمد بعد.
- الوضع النظامي الدقيق للمنصة وعقود البائعين يحتاج مراجعة مختص سعودي.
- يجب فحص المستودع الحالي فعلياً قبل اختيار آلية الدمج النهائية.
- تحديد ما إذا كان الدفع متعدد البائعين في سلة واحدة مطلوباً أم يؤجل.
"""

docs["02-SRS.md"] = r"""# alassli.com — وثيقة المواصفات البرمجية (SRS)

**الإصدار:** 0.1 — مسودة تأسيسية  
**المرجع:** PRD 0.1

## 1. الغرض

تحدد هذه الوثيقة المتطلبات الوظيفية وغير الوظيفية والواجهات والتكاملات والضوابط الأمنية اللازمة لبناء alassli كمنصة تجارة وخدمات تقنية متعددة الأطراف.

## 2. المعمارية المستهدفة

- Frontend: Next.js + TypeScript (تطبيق جديد تدريجي).
- UI: Tailwind CSS أو نظام التصميم المعتمد بعد فحص الموقع.
- Backend: Supabase APIs + PostgreSQL + Auth + Storage + Realtime.
- Server-side privileged operations: Supabase Edge Functions أو خادم موثوق عند الحاجة.
- Database migrations: Supabase CLI وملفات SQL مؤرخة داخل Git.
- Hosting: الموقع الثابت الحالي على IONOS خلال الانتقال؛ التطبيق الديناميكي يحتاج بيئة تشغيل متوافقة مع Next.js أو تصديراً ثابتاً إذا كانت الوظائف تسمح بذلك.
- CI/CD: GitHub Actions، مع نشر Mac→IONOS مباشر كمسار طوارئ/تشغيل مستقل.

## 3. المتطلبات الوظيفية

### FR-001 الهوية والمصادقة
- التسجيل بالبريد/كلمة المرور أو وسائل موثقة أخرى.
- تأكيد البريد واستعادة كلمة المرور.
- ملف مستخدم مرتبط بـ auth.users.
- دعم حالة الحساب: active, suspended, pending_deletion.
- منع اعتماد الدور الحساس من العميل؛ تعيين أدوار الإدارة من مسار موثوق فقط.

### FR-002 المؤسسات
- إنشاء مؤسسة وربط المالك.
- دعوة الأعضاء وإدارة عضويتهم.
- أدوار المؤسسة مستقلة عن أدوار المنصة.
- التحقق من أن العضو يملك حق الوصول إلى بيانات المؤسسة.

### FR-003 البائعون
- تقديم طلب انضمام.
- تخزين حالة التحقق والمراجعة.
- اعتماد/رفض/تعليق البائع بواسطة الإدارة.
- ملف بائع فرد أو مؤسسة.
- إعداد شروط العمولة والتسوية.

### FR-004 المنتجات والخدمات
- CRUD وفق الملكية والصلاحيات.
- حفظ حالة النشر والمراجعة.
- تصنيف وبحث وترقيم صفحات.
- حفظ السعر والعملة والضريبة والنسخة.
- تخزين بيانات الترخيص والملفات بصورة آمنة.

### FR-005 السلة والطلبات
- إنشاء Checkout Session من الخادم.
- التحقق من الأسعار والتوفر والضرائب والعمولات على الخادم.
- إنشاء order وorder_items بحالة pending.
- تأكيد الدفع عبر Webhook موثّق idempotent.
- عدم الوثوق بإشارة نجاح قادمة من المتصفح وحدها.

### FR-006 الدفع والدفتر المالي
- إنشاء payment intent/session لدى مزود الدفع.
- التحقق من توقيع Webhook.
- حفظ معرف المعاملة الخارجي.
- تسجيل قيود مالية غير قابلة للتعديل المباشر.
- تسجيل رسوم بوابة الدفع والعمولة والضريبة والاسترداد.
- منع الدفع أو التسوية المكررة باستخدام مفاتيح idempotency.
- لا تحفظ بيانات البطاقة في قاعدة بيانات alassli.

### FR-007 تنفيذ الخدمات والمشاريع
- إنشاء مشروع من طلب خدمة أو طلب مخصص.
- milestones بترتيب واضح وقيم وشروط قبول.
- deliverables مع إصدارات ومرفقات.
- سجل تعليقات وموافقات.
- حفظ تاريخ كل انتقال حالة وهوية الفاعل.

### FR-008 التنزيل والتراخيص
- تخزين الملفات في private buckets.
- إصدار signed URLs قصيرة الصلاحية بعد تحقق الخادم من الاستحقاق.
- سجل download events.
- إدارة إصدار المنتج ومفاتيح الترخيص عند انطباقها.

### FR-009 المحادثات والإشعارات
- محادثة مرتبطة بطلب/مشروع.
- وصول العميل والبائع وأعضاء التشغيل المخولين فقط.
- Realtime للتحديثات، مع حفظ الرسائل في Postgres.
- إشعارات بريدية/داخلية، مع عدم وضع بيانات حساسة في نصوص الإشعارات.

### FR-010 التقييمات
- التقييم بعد طلب مؤهل ومكتمل فقط.
- منع التقييمات المكررة حسب سياسة المنتج.
- أدوات الإبلاغ والمراجعة.

### FR-011 الإدارة
- مراجعة البائعين والمنتجات والخدمات.
- إدارة التصنيفات والعمولات والسياسات.
- معالجة التذاكر والنزاعات والاستردادات.
- تقارير ومؤشرات تشغيلية.
- سجل تدقيق لكل إجراء إداري حساس.

## 4. حالات الكيانات

### الطلب
draft → pending_payment → paid → in_progress → delivered → completed  
مسارات بديلة: cancelled, refund_requested, partially_refunded, refunded, disputed.

### المنتج/الخدمة
draft → submitted → under_review → published  
مسارات بديلة: rejected, suspended, archived.

### البائع
pending → under_review → approved  
مسارات بديلة: rejected, suspended, offboarded.

يجب أن تكون انتقالات الحالة محددة على الخادم، وليست تحديثاً حراً من الواجهة.

## 5. المتطلبات غير الوظيفية

### الأمن
- RLS مفعّل على كل جدول مكشوف عبر API.
- اختبار سلبي يثبت عدم وصول مستخدم إلى بيانات غيره.
- عدم تضمين service_role أو أسرار الدفع في الواجهة.
- Webhooks مع توقيع وتحقق وإعادة محاولة آمنة.
- تحديد معدل الطلبات في نقاط الدخول الحساسة.
- فحص الملفات المرفوعة ونوعها وحجمها.
- استخدام HTTPS.
- سجل تدقيق للإجراءات الإدارية والمالية.

### الأداء
- Pagination في كل القوائم.
- فهارس على مفاتيح الربط وحالات الطلبات وحقول البحث.
- تحميل الصور والملفات من Storage/CDN.
- أهداف أولية قابلة للقياس: صفحات الكتالوج الأساسية P95 أقل من 2.5 ثانية في ظروف اختبار متفق عليها؛ عمليات API الأساسية P95 أقل من 700ms باستثناء مزود الدفع والمهام الخارجية. هذه أهداف أولية وليست ضماناً.

### الاعتمادية
- migrations قابلة لإعادة الاختبار في بيئة محلية.
- نسخ احتياطية واختبار استعادة.
- مراقبة أخطاء الواجهة والخادم.
- خطة rollback لكل نشر.
- عدم تنفيذ تغييرات Schema يدوياً على الإنتاج خارج مسار migrations بعد اعتماد هذا المسار.

### الخصوصية والامتثال
- تقليل البيانات المجموعة.
- تحديد الغرض والاحتفاظ والحذف.
- سياسة خصوصية وشروط واضحة.
- تقييم مزودي المعالجة ونقل البيانات.
- مراجعة قانونية محلية قبل تشغيل المدفوعات متعددة البائعين.

## 6. التكاملات

1. Supabase Auth.
2. Supabase Storage.
3. Supabase Realtime.
4. بوابة دفع سعودية تدعم نموذج المنصة.
5. بريد إلكتروني transactional.
6. خدمة SMS/OTP عند الحاجة.
7. أدوات مراقبة وتحليلات.
8. GitHub Actions وIONOS deployment.

كل تكامل يجب أن يملك واجهة Adapter حتى لا يرتبط منطق الطلبات بمزود واحد.

## 7. متطلبات الواجهة

- صفحات عامة: الرئيسية، المتجر، السوق، التصنيفات، تفاصيل المنتج والخدمة، المطورون، الشركات، صفحات السياسات.
- العميل: الحساب، الطلبات، التنزيلات، المشاريع، الفواتير، التذاكر.
- البائع: لوحة المتجر، المنتجات، الخدمات، الطلبات، المشاريع، الأرباح.
- الإدارة: المراجعة، المستخدمون، البائعون، الطلبات، الاستردادات، النزاعات، التقارير.

## 8. الاختبارات

- Unit tests لقواعد الأسعار والعمولات وانتقالات الحالة.
- Integration tests لـ Checkout وWebhooks.
- RLS tests لمصفوفة الأدوار.
- E2E للشراء والتنزيل وطلب الخدمة ومشروع مخصص.
- Security checks للمرفقات والروابط الموقعة.
- Smoke tests بعد النشر.
- اختبار رجوع صفحات الموقع الحالية.

## 9. معايير الجاهزية للإنتاج

- اعتماد بوابة الدفع وعقودها.
- نجاح اختبارات RLS.
- اختبار استرداد كامل وجزئي.
- إثبات idempotency للـ webhooks.
- اعتماد سياسات الخصوصية والاسترداد وشروط البائعين.
- مراقبة الأخطاء والتنبيهات.
- نسخ احتياطي وخطة استعادة.
- اختبار نشر GitHub Actions وMac المباشر.
"""

docs["03-DATABASE.md"] = r"""# alassli.com — مخطط قاعدة البيانات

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
"""

docs["04-ARCHITECTURE-AND-REPO.md"] = r"""# alassli.com — المعمارية وهيكل المستودع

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
"""

docs["05-ROADMAP-DEPLOYMENT.md"] = r"""# alassli.com — خطة التنفيذ والنشر

## 1. المراحل ومخرجاتها

### المرحلة 0 — اكتشاف وتثبيت الوضع الحالي
- استعادة وصول GitHub.
- فحص شجرة الملفات والفرع والـ remotes.
- فحص `deploy.sh` و`.htaccess` وملفات IONOS.
- تحديد نوع استضافة IONOS ودعم Node.js.
- أخذ نسخة من الموقع الحالي وتسجيل commit baseline.
- رسم مسارات الموقع وروابط Ecwid وSEO.
**بوابة الخروج:** تقرير baseline وخطة rollback.

### المرحلة 1 — أساس التطبيق
- إعداد Next.js/TypeScript داخل مساحة مستقلة.
- إعداد design tokens ودعم RTL والإنجليزية.
- إعداد Supabase local/staging.
- إعداد migrations وAuth وprofiles وroles.
- CI للاختبارات والفحص.
**بوابة الخروج:** تسجيل دخول تجريبي واختبارات RLS ناجحة.

### المرحلة 2 — الكتالوج والمنتجات
- التصنيفات والمنتجات والخدمات.
- صفحة تفاصيل المنتج والخدمة.
- ملفات Storage خاصة.
- مراجعة ونشر المحتوى.
- بحث وفلاتر.
**بوابة الخروج:** عرض وشراء منتج تجريبي في بيئة sandbox.

### المرحلة 3 — الطلبات والمشاريع
- Checkout server-side.
- الطلبات وعناصرها.
- طلب عرض سعر.
- المشاريع والمراحل والتسليمات.
- المحادثات والإشعارات.
**بوابة الخروج:** رحلة عميل كاملة من الطلب إلى التسليم.

### المرحلة 4 — البائعون والسوق
- تسجيل البائعين والتحقق.
- متاجر البائعين.
- نشر العروض بعد المراجعة.
- سياسات الوصول والعزل.
- لوحة البائع.
**بوابة الخروج:** اختبار بائعين منفصلين وإثبات عدم تسرب البيانات.

### المرحلة 5 — الدفع والدفتر المالي
- اختيار مزود دفع مناسب للسوق متعدد البائعين.
- Webhooks موثقة.
- idempotency.
- دفتر قيود مزدوج.
- العمولات والرسوم والضرائب.
- الاسترداد الجزئي والكلي.
- تسويات البائعين.
**بوابة الخروج:** موافقة مالية وقانونية واختبارات sandbox كاملة.

### المرحلة 6 — الإدارة والإطلاق
- لوحة الإدارة.
- النزاعات والتذاكر.
- تقارير الأداء.
- مراجعة أمنية.
- اختبار تحميل أساسي.
- تحويل المسارات تدريجياً.
- مراقبة وإجراءات rollback.
**بوابة الخروج:** قبول مالك المنتج وتقرير جاهزية الإنتاج.

## 2. ترتيب الأولويات

- P0: Auth، RLS، التصنيفات، المنتجات، الطلبات، الدفع التجريبي، إدارة أساسية.
- P1: الخدمات، المشاريع، البائعون، المحادثات، التسليمات، الاسترداد.
- P2: دفتر مالي وتسويات إنتاجية، اشتراكات، تقارير متقدمة.
- P3: API عام، تطبيقات جوال، أدوات AI موسعة.

ملاحظة: تصميم قاعدة البيانات والواجهات يشمل النطاق الكامل، لكن لا يتم تفعيل تحويلات البائعين أو الأموال الحقيقية قبل استكمال متطلبات المزود والامتثال.

## 3. معايير CI

لكل Pull Request:
- install dependencies باستخدام lockfile.
- lint.
- typecheck.
- unit tests.
- build.
- SQL migration checks محلياً/في بيئة اختبار.
- عدم تشغيل نشر الإنتاج.

عند الدمج إلى `main`:
- إعادة الاختبارات.
- نشر staging أو production وفق موافقات البيئة.
- نشر migrations بطريقة مضبوطة.
- نشر الموقع.
- smoke test.
- حفظ commit SHA وسجل النشر.

## 4. أسرار البيئة

أمثلة أسماء متغيرات فقط، لا تضع القيم في Git:
- NEXT_PUBLIC_SUPABASE_URL
- NEXT_PUBLIC_SUPABASE_ANON_KEY
- SUPABASE_SERVICE_ROLE_KEY (server-only)
- SUPABASE_ACCESS_TOKEN
- SUPABASE_DB_PASSWORD
- PAYMENT_SECRET_KEY
- PAYMENT_WEBHOOK_SECRET
- IONOS_SSH_HOST
- IONOS_SSH_USER
- IONOS_SSH_PRIVATE_KEY

تُستخدم مفاتيح anon/publishable من الواجهة مع RLS. أما service_role ومفاتيح الدفع فتظل server-side فقط.

## 5. فحص ما قبل النشر

- [ ] `git status` نظيف.
- [ ] جميع الاختبارات ناجحة.
- [ ] لا توجد أسرار في diff.
- [ ] migrations تمت مراجعتها.
- [ ] staging يعمل.
- [ ] الروابط القديمة المهمة لا تنكسر.
- [ ] `robots.txt` و`sitemap.xml` صحيحان.
- [ ] HTTPS يعمل.
- [ ] smoke tests ناجحة.
- [ ] rollback معروف ومجرب.

## 6. خطة الرجوع

- لا تحذف صفحات legacy في نفس إصدار تحويل المسار.
- احتفظ بنسخة نشر سابقة.
- اجعل تحويل المسارات قابلاً للعكس.
- لا ترجع migration مدمرة آلياً؛ استخدم migration تصحيحية.
- عند فشل التطبيق الديناميكي، أعد توجيه المسار إلى صفحة legacy المتوافقة مؤقتاً.
- لا تعكس المدفوعات بمجرد rollback للنشر؛ تتم عبر إجراءات مالية مستقلة موثقة.

## 7. مخاطر واعتماديات تمنع الإطلاق
- عدم تأكيد صلاحية GitHub والمستودع.
- عدم تحديد منتج IONOS وقدرات runtime.
- عدم اعتماد مزود دفع marketplace.
- عدم اعتماد عقود البائعين وسياسات الاسترداد والملكية الفكرية.
- عدم إكمال اختبارات RLS والـ Webhooks.
"""

for name, content in docs.items():
    try:
        import pypandoc
        pypandoc.convert_text(content, "md", format="md", outputfile=str(base / "docs" / name), extra_args=["--standalone"])
    except Exception:
        # Preserve the authored Markdown if pandoc is not installed in this runtime.
        (base / "docs" / name).write_text(content, encoding="utf-8")

sql = r"""-- alassli.com foundational schema — draft 0.1
-- Review and test in a disposable local Supabase project before production.
create extension if not exists pgcrypto;

create type public.vendor_status as enum ('pending','under_review','approved','rejected','suspended','offboarded');
create type public.listing_status as enum ('draft','submitted','under_review','published','rejected','suspended','archived');
create type public.order_status as enum ('draft','pending_payment','paid','in_progress','delivered','completed','cancelled','refund_requested','partially_refunded','refunded','disputed');
create type public.project_status as enum ('quoted','accepted','in_progress','delivered','completed','cancelled','disputed');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  phone text,
  locale text not null default 'ar',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.platform_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('customer','vendor','support','catalog_manager','finance','admin','super_admin')),
  granted_at timestamptz not null default now(),
  granted_by uuid references public.profiles(id),
  primary key (user_id, role)
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  legal_name text not null,
  display_name text not null,
  registration_number text,
  country_code char(2) not null default 'SA',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner','manager','member','finance','viewer')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references public.profiles(id),
  organization_id uuid references public.organizations(id),
  vendor_type text not null check (vendor_type in ('individual','company')),
  display_name text not null,
  status public.vendor_status not null default 'pending',
  verification_reference text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  check ((owner_user_id is not null) or (organization_id is not null))
);

create table public.vendor_stores (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null unique references public.vendors(id) on delete cascade,
  slug text not null unique,
  title text not null,
  description text,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.categories(id),
  slug text not null unique,
  name_ar text not null,
  name_en text,
  sort_order int not null default 0,
  is_active boolean not null default true
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid references public.vendors(id),
  category_id uuid references public.categories(id),
  slug text not null unique,
  title text not null,
  description text not null,
  status public.listing_status not null default 'draft',
  price_minor bigint not null check (price_minor >= 0),
  currency char(3) not null default 'SAR',
  tax_rate_bps int not null default 0 check (tax_rate_bps between 0 and 10000),
  license_type text,
  version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.product_assets (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  storage_path text not null,
  asset_kind text not null check (asset_kind in ('preview','download','documentation')),
  version text,
  created_at timestamptz not null default now()
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid references public.vendors(id),
  category_id uuid references public.categories(id),
  slug text not null unique,
  title text not null,
  description text not null,
  status public.listing_status not null default 'draft',
  pricing_model text not null check (pricing_model in ('fixed','starting_at','quote')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.service_packages (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id) on delete cascade,
  name text not null,
  description text,
  price_minor bigint not null check (price_minor >= 0),
  currency char(3) not null default 'SAR',
  delivery_days int check (delivery_days is null or delivery_days > 0),
  revisions_included int not null default 0 check (revisions_included >= 0),
  created_at timestamptz not null default now()
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_user_id uuid not null references public.profiles(id),
  organization_id uuid references public.organizations(id),
  status public.order_status not null default 'pending_payment',
  currency char(3) not null default 'SAR',
  subtotal_minor bigint not null default 0 check (subtotal_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null default 0 check (total_minor >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  vendor_id uuid references public.vendors(id),
  product_id uuid references public.products(id),
  service_id uuid references public.services(id),
  item_title_snapshot text not null,
  quantity int not null default 1 check (quantity > 0),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  commission_minor bigint not null default 0 check (commission_minor >= 0),
  vendor_net_minor bigint not null default 0 check (vendor_net_minor >= 0),
  currency char(3) not null default 'SAR',
  check (num_nonnulls(product_id, service_id) = 1)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider text not null,
  provider_payment_id text,
  status text not null check (status in ('created','pending','succeeded','failed','cancelled','partially_refunded','refunded')),
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null default 'SAR',
  idempotency_key text not null unique,
  raw_event_reference text,
  created_at timestamptz not null default now(),
  unique(provider, provider_payment_id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id),
  customer_user_id uuid not null references public.profiles(id),
  vendor_id uuid references public.vendors(id),
  title text not null,
  scope_of_work text not null,
  status public.project_status not null default 'quoted',
  target_date date,
  created_at timestamptz not null default now()
);

create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null,
  description text,
  sequence_no int not null,
  amount_minor bigint not null default 0 check (amount_minor >= 0),
  due_at timestamptz,
  status text not null default 'pending' check (status in ('pending','in_progress','submitted','accepted','rework','cancelled')),
  accepted_at timestamptz,
  unique(project_id, sequence_no)
);

create table public.deliverables (
  id uuid primary key default gen_random_uuid(),
  milestone_id uuid not null references public.milestones(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id),
  storage_path text not null,
  version_no int not null default 1,
  notes text,
  created_at timestamptz not null default now(),
  unique(milestone_id, version_no)
);

create table public.refund_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  requested_by uuid not null references public.profiles(id),
  amount_minor bigint not null check (amount_minor > 0),
  reason text not null,
  status text not null default 'submitted' check (status in ('submitted','under_review','approved','rejected','processed')),
  decision_note text,
  created_at timestamptz not null default now()
);

create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  opened_by uuid not null references public.profiles(id),
  reason text not null,
  status text not null default 'open' check (status in ('open','investigating','resolved','rejected','closed')),
  resolution text,
  created_at timestamptz not null default now()
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id),
  project_id uuid references public.projects(id),
  created_at timestamptz not null default now()
);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (conversation_id, user_id)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_user_id uuid not null references public.profiles(id),
  body text not null,
  created_at timestamptz not null default now()
);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id),
  reviewer_user_id uuid not null references public.profiles(id),
  vendor_id uuid references public.vendors(id),
  rating int not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  unique(order_item_id, reviewer_user_id)
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_user_id uuid references public.profiles(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index idx_orders_customer_created on public.orders(customer_user_id, created_at desc);
create index idx_orders_status_created on public.orders(status, created_at desc);
create index idx_products_status_category on public.products(status, category_id);
create index idx_services_status_category on public.services(status, category_id);
create index idx_projects_vendor_status on public.projects(vendor_id, status);
create index idx_messages_conversation_created on public.messages(conversation_id, created_at);
create index idx_vendor_status on public.vendors(status);

-- Enable RLS; production policies must be added and tested before exposing these tables.
alter table public.profiles enable row level security;
alter table public.platform_roles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.vendors enable row level security;
alter table public.vendor_stores enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_assets enable row level security;
alter table public.services enable row level security;
alter table public.service_packages enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.projects enable row level security;
alter table public.milestones enable row level security;
alter table public.deliverables enable row level security;
alter table public.refund_requests enable row level security;
alter table public.disputes enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.reviews enable row level security;
alter table public.audit_logs enable row level security;

-- Minimal self-profile policy only. Remaining policies are intentionally not
-- generated here: they depend on final ownership, vendor membership and admin
-- authorization rules. Do not expose tables until their policies are complete.
create policy "profiles_select_self" on public.profiles
for select to authenticated using (id = (select auth.uid()));

create policy "profiles_update_self" on public.profiles
for update to authenticated using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- Never grant client access to financial/admin tables without reviewed policies.
"""
(base / "supabase" / "migrations" / "20261213000100_initial_marketplace_schema.sql").write_text(sql, encoding="utf-8")

# Create a starter repository tree guide and deployment notes, not a live workflow.
tree = docs["04-ARCHITECTURE-AND-REPO.md"]
(base / "project-skeleton" / "README-STRUCTURE.md").write_text(tree, encoding="utf-8")
(base / "project-skeleton" / ".env.example").write_text(
"""# Public client configuration (safe for browser when RLS is correct)
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=

# Server-only secrets — never expose with NEXT_PUBLIC_
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_ACCESS_TOKEN=
SUPABASE_DB_PASSWORD=
PAYMENT_SECRET_KEY=
PAYMENT_WEBHOOK_SECRET=

# IONOS deploy secrets — configure in GitHub Actions / local shell only
IONOS_SSH_HOST=
IONOS_SSH_USER=
IONOS_SSH_PRIVATE_KEY=
""", encoding="utf-8")
(base / "project-skeleton" / ".gitignore").write_text(
"""node_modules/
.next/
out/
.env
.env.*
!.env.example
.DS_Store
coverage/
supabase/.temp/
""", encoding="utf-8")

# Create a README explaining why no guessed deploy workflow is included.
(base / "project-skeleton" / ".github" / "workflows" / "README.md").write_text(
"""# GitHub Actions deployment

لا يوجد workflow إنتاجي مفعّل في هذه الحزمة عمداً. يلزم أولاً فحص ملفات IONOS الحالية وتحديد هل المشروع مربوط بـ Deploy Now v1 أو v2، والتحقق من نوع الاستضافة. سبق ظهور خطأ `version` مفقود في `.deploy-now/config.yaml`؛ لا تضف schema تخمينياً. بعد فحص إعداد IONOS، أنشئ workflow مطابقاً لوثائقه الحالية مع GitHub Environments وموافقات الإنتاج.
""", encoding="utf-8")

# Create archive.
zip_path = base.parent / "alassli-platform-blueprint-v0.1.zip"
with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as z:
    for p in base.rglob("*"):
        if p.is_file():
            z.write(p, p.relative_to(base.parent))

print("تم إنشاء حزمة الوثائق.")
print(f"المجلد: {base}")
print(f"الحزمة: {zip_path} ({zip_path.stat().st_size:,} bytes)")
print("الملفات:")
for p in sorted(base.rglob("*")):
    if p.is_file():
        print("-", p.relative_to(base))

