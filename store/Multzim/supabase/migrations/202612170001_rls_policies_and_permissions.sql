-- ============================================================================
-- Migration: تفعيل الصلاحيات (RLS) وربطها بالمناطق والمستخدمين
-- المنصة: alassli商业 Platform
-- التاريخ: 17 ديسمبر 2026
-- ============================================================================

-- ============================================================================
-- 1. تفعيل RLS على جميع الجداول الحساسة
-- ============================================================================

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 2. جدول الملفات الشخصية (profiles) - الربط بين auth.users والأدوار
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  email TEXT,
  full_name TEXT,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('admin', 'platform_staff', 'vendor', 'customer')),
  region TEXT DEFAULT 'saudi_arabia', -- المنطقة: saudi_arabia, uae, egypt, etc.
  phone TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- تفعيل RLS على profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- سياسات profiles
CREATE POLICY "professionals_can_view_all_profiles" ON public.profiles
  FOR SELECT USING (
    auth.jwt() ->> 'role' IN ('admin', 'platform_staff')
  );

CREATE POLICY "users_can_view_own_profile" ON public.profiles
  FOR SELECT USING (auth.uid() = id);

CREATE POLICY "users_can_update_own_profile" ON public.profiles
  FOR UPDATE USING (auth.uid() = id);

-- ============================================================================
-- 3. المؤسسات (organizations) - الصلاحيات حسب الدور والمنطقة
-- ============================================================================

CREATE POLICY "organizations_view_authenticated" ON public.organizations
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "organizations_admin_manage" ON public.organizations
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'platform_staff')
    )
  );

CREATE POLICY "organizations_vendor_own" ON public.organizations
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'vendor'
        AND p.id = organizations.owner_id
    )
  );

-- ============================================================================
-- 4. البائعين (vendors) - الصلاحيات حسب المنطقة
-- ============================================================================

CREATE POLICY "vendors_view_published" ON public.vendors
  FOR SELECT USING (status = 'verified');

CREATE POLICY "vendors_admin_manage" ON public.vendors
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'platform_staff')
    )
  );

CREATE POLICY "vendors_owner_manage_own" ON public.vendors
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'vendor'
        AND p.id = vendors.profile_id
    )
  );

-- ============================================================================
-- 5. المنتجات (products) - عرض المنشور للجميع، إدارة للمالك والإدارة
-- ============================================================================

CREATE POLICY "products_view_published" ON public.products
  FOR SELECT USING (status = 'published');

CREATE POLICY "products_admin_manage" ON public.products
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'platform_staff')
    )
  );

CREATE POLICY "products_vendor_manage_own" ON public.products
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'vendor'
        AND p.id = products.vendor_id
    )
  );

-- ============================================================================
-- 6. الخدمات (services) - نفس منطق المنتجات
-- ============================================================================

CREATE POLICY "services_view_published" ON public.services
  FOR SELECT USING (status = 'published');

CREATE POLICY "services_admin_manage" ON public.services
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'platform_staff')
    )
  );

CREATE POLICY "services_vendor_manage_own" ON public.services
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'vendor'
        AND p.id = services.vendor_id
    )
  );

-- ============================================================================
-- 7. الطلبات (orders) - عرض بناءً على الدور والمنطقة
-- ============================================================================

CREATE POLICY "orders_customer_view_own" ON public.orders
  FOR SELECT USING (auth.uid() = customer_id);

CREATE POLICY "orders_vendor_view_own" ON public.orders
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.order_items oi
      JOIN public.products p ON p.id = oi.product_id
      WHERE oi.order_id = orders.id
        AND p.vendor_id = auth.uid()
    )
  );

CREATE POLICY "orders_admin_manage" ON public.orders
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'platform_staff')
    )
  );

CREATE POLICY "orders_customer_create" ON public.orders
  FOR INSERT WITH CHECK (auth.uid() = customer_id);

-- ============================================================================
-- 8. الفواتير (invoices) - الصلاحيات حسب الدور
-- ============================================================================

CREATE POLICY "invoices_view_related" ON public.invoices
  FOR SELECT USING (
    auth.uid() = customer_id
    OR auth.uid() = vendor_id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'platform_staff')
    )
  );

CREATE POLICY "invoices_admin_manage" ON public.invoices
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'platform_staff')
    )
  );

-- ============================================================================
-- 9. ربط الصلاحيات بالمنطقة (Region-based access)
-- ============================================================================

-- دالة للتحقق من منطقة المستخدم
CREATE OR REPLACE FUNCTION public.get_user_region()
RETURNS TEXT AS $$
  SELECT region FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE;

-- سياسة: فقط المستخدمين من نفس المنطقة يمكنهم رؤية البيانات الحساسة
CREATE POLICY "region_restricted_access" ON public.organizations
  FOR SELECT USING (
    region = public.get_user_region()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'platform_staff')
    )
  );

-- ============================================================================
-- 10. فهرس لتحسين أداء الاستعلامات حسب المنطقة
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_profiles_role_region ON public.profiles(role, region);
CREATE INDEX IF NOT EXISTS idx_products_vendor_status ON public.products(vendor_id, status);
CREATE INDEX IF NOT EXISTS idx_services_vendor_status ON public.services(vendor_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON public.orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_vendor ON public.orders(vendor_id);

-- ============================================================================
-- نهاية الهجرة
-- ============================================================================
COMMENT ON MIGRATION 202612170001_rls_policies_and_permissions IS
'تفعيل RLS، إنشاء جدول الملفات الشخصية، ربط الصلاحيات بالأدوار والمناطق';
