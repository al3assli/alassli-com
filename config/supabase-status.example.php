<?php
/**
 * إعدادات فحص قاعدة البيانات — لا تُرفع إلى المجلد العام.
 *
 * على الاستضافة ضع هذا الملف في:
 *   /home/www/config/supabase-status.php
 * بصلاحيات 600.
 *
 * استخدم مفتاح service_role على الخادم فقط. لا تضعه في JavaScript
 * ولا في أي ملف داخل /home/www/public.
 */
return [
    'url' => 'https://YOUR-PROJECT.supabase.co',
    'service_key' => 'YOUR-SERVICE-ROLE-KEY',
    'project_label' => 'alassli',
];
