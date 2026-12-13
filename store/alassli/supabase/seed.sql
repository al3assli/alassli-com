insert into public.categories (slug, name_ar, name_en, sort_order)
values
  ('digital-products', 'منتجات رقمية', 'Digital products', 10),
  ('web-development', 'تطوير الويب', 'Web development', 20),
  ('software-services', 'خدمات برمجية', 'Software services', 30),
  ('consulting', 'استشارات تقنية', 'Technical consulting', 40)
on conflict (slug) do update set name_ar = excluded.name_ar, name_en = excluded.name_en, sort_order = excluded.sort_order;
