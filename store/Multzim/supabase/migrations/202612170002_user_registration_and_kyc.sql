-- ============================================================================
-- Migration: نظام إنشاء الحسابات والتحقق من المستندات (KYC)
-- المنصة: alassli商业 Platform
-- التاريخ: 17 ديسمبر 2026
-- ============================================================================

-- ============================================================================
-- 1. جدول الباقات (Packages / Plans)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL, -- "باقة starter", "باقة pro", "باقة enterprise"
  slug TEXT UNIQUE NOT NULL,
  description TEXT,
  role TEXT NOT NULL CHECK (role IN ('customer', 'vendor', 'developer')),
  price_minor INTEGER NOT NULL DEFAULT 0, -- بالهللة (SAR)
  currency TEXT DEFAULT 'SAR',
  interval_type TEXT DEFAULT 'monthly' CHECK (interval_type IN ('monthly', 'yearly', 'lifetime')),
  features JSONB DEFAULT '[]'::jsonb, -- ["منتجات غير محدودة", "دعم أولوي", ...]
  max_products INTEGER DEFAULT 0, -- 0 = غير محدود
  max_services INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 2. جدول طلبات التسجيل والتحقق (Registration Requests)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.registration_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('customer', 'vendor', 'developer')),
  package_id UUID REFERENCES public.packages(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'under_review', 'approved', 'rejected')),
  rejection_reason TEXT,
  region TEXT DEFAULT 'saudi_arabia',
  commercial_register_number TEXT, -- سجل تجاري للتجار
  freelance_document_number TEXT, -- وثيقة العمل الحر للتجار
  developer_proof_url TEXT, -- إثبات التطور للمطورين
  documents_submitted BOOLEAN DEFAULT false,
  documents_verified BOOLEAN DEFAULT false,
  verified_by UUID REFERENCES auth.users(id),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 3. جدول المستندات المرفقة (KYC Documents)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.kyc_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID REFERENCES public.registration_requests(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (document_type IN (
    'commercial_register', -- سجل تجاري
    'freelance_document', -- وثيقة العمل الحر
    'developer_proof', -- إثبات تطور/خبرة
    'id_card', -- بطاقة أحوال
    'other'
  )),
  file_url TEXT NOT NULL, -- رابط الملف في Supabase Storage
  file_name TEXT,
  file_size INTEGER,
  mime_type TEXT,
  is_verified BOOLEAN DEFAULT false,
  verified_by UUID REFERENCES auth.users(id),
  verified_at TIMESTAMPTZ,
  uploaded_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 4. جدول الاشتراكات (User Subscriptions)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  package_id UUID REFERENCES public.packages(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled', 'past_due')),
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 5. جدول مهام المطورين (Developer Tasks / Proofs)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.developer_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  github_url TEXT,
  portfolio_url TEXT,
  experience_years INTEGER,
  skills TEXT[] DEFAULT '{}',
  proof_description TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 6. تفعيل RLS على جميع الجداول الجديدة
-- ============================================================================

ALTER TABLE public.packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kyc_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.developer_proofs ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 7. سياسات RLS
-- ============================================================================

-- الباقات: مرئية للجميع
CREATE POLICY "packages_view_all" ON public.packages
  FOR SELECT USING (is_active = true);

-- طلبات التسجيل: المستخدم يرى طلبه فقط، الإدارة ترى كل شيء
CREATE POLICY "registration_own_view" ON public.registration_requests
  FOR SELECT USING (auth.uid() = id::text OR auth.jwt() ->> 'role' IN ('admin', 'platform_staff'));

CREATE POLICY "registration_own_insert" ON public.registration_requests
  FOR INSERT WITH CHECK (true); -- أي مستخدم مسجل يمكنه إنشاء طلب

CREATE POLICY "registration_admin_manage" ON public.registration_requests
  FOR ALL USING (auth.jwt() ->> 'role' IN ('admin', 'platform_staff'));

-- المستندات: صاحب الطلب والإدارة فقط
CREATE POLICY "kyc_own_view" ON public.kyc_documents
  FOR SELECT USING (
    auth.uid()::text = (SELECT registration_requests.id::text FROM public.registration_requests WHERE id = kyc_documents.registration_id LIMIT 1)
    OR auth.jwt() ->> 'role' IN ('admin', 'platform_staff')
  );

CREATE POLICY "kyc_own_insert" ON public.kyc_documents
  FOR INSERT WITH CHECK (true);

-- الاشتراكات: صاحبها والإدارة
CREATE POLICY "subscription_own_view" ON public.subscriptions
  FOR SELECT USING (auth.uid() = user_id OR auth.jwt() ->> 'role' IN ('admin', 'platform_staff'));

-- إثباتات المطورين
CREATE POLICY "developer_proof_own" ON public.developer_proofs
  FOR ALL USING (auth.uid() = user_id OR auth.jwt() ->> 'role' IN ('admin', 'platform_staff'));

-- ============================================================================
-- 8. فهرس للأداء
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_registration_email ON public.registration_requests(email);
CREATE INDEX IF NOT EXISTS idx_registration_status ON public.registration_requests(status);
CREATE INDEX IF NOT EXISTS idx_registration_role ON public.registration_requests(role);
CREATE INDEX IF NOT EXISTS idx_kyc_registration ON public.kyc_documents(registration_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON public.subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_developer_proofs_user ON public.developer_proofs(user_id);

-- ============================================================================
-- 9. بيانات أولية للباقات
-- ============================================================================

INSERT INTO public.packages (name, slug, description, role, price_minor, interval_type, features, max_products, max_services, is_active) VALUES
('باقة عملاء مجانية', 'customer-free', 'باقة مجانية للعملاء العاديين', 'customer', 0, 'lifetime', '["تصفح المنتجات", "إضافة للسلة", "طلب الشراء"]'::jsonb, 0, 0, true),
('باقة تاجر مبتدئ', 'vendor-starter', 'باقة للتجار الجدد مع سجل تجاري', 'vendor', 9900, 'monthly', '["عروض حتى 50 منتج", "إدارة الطلبات", "تقرير مبيعات أساسي"]'::jsonb, 50, 10, true),
('باقة تاجر محترف', 'vendor-pro', 'باقة للتجار المنشآت الناشئة', 'vendor', 29900, 'monthly', '["عروض غير محدودة", "إدارة المخزون", "تقارير متقدمة", "دعم أولوي"]'::jsonb, 0, 0, true),
('باقة مطور مبتدئ', 'developer-starter', 'باقة للمطورين المستقلين', 'developer', 4900, 'monthly', '["إثبات تطور واحد", "ملف أعمال", "وصول إلى API تقني"]'::jsonb, 0, 0, true),
('باقة مطور محترف', 'developer-pro', 'باقة لشركات التطوير', 'developer', 14900, 'monthly', '["إثباتات غير محدودة", "فريق Entwicklers", "وصول كامل API", "دعم مخصص"]'::jsonb, 0, 0, true)
ON CONFLICT (slug) DO NOTHING;

-- ============================================================================
-- نهاية الهجرة
-- ============================================================================
COMMENT ON MIGRATION 202612170002_user_registration_and_kyc IS
'نظام إنشاء الحسابات، الباقات، KYC، والتحقق من المستندات للتجار والمطورين';
