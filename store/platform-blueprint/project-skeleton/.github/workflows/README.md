# GitHub Actions deployment

لا يوجد workflow إنتاجي مفعّل في هذه الحزمة عمداً. يلزم أولاً فحص ملفات IONOS الحالية وتحديد هل المشروع مربوط بـ Deploy Now v1 أو v2، والتحقق من نوع الاستضافة. سبق ظهور خطأ `version` مفقود في `.deploy-now/config.yaml`؛ لا تضف schema تخمينياً. بعد فحص إعداد IONOS، أنشئ workflow مطابقاً لوثائقه الحالية مع GitHub Environments وموافقات الإنتاج.
