<?php
declare(strict_types=1);

/**
 * alassli — واجهة بيانات لوحة التحكم (تتطلب جلسة /auth.php)
 *
 * GET  ?action=overview|catalog|orders|customers|invoices|businesses|payments
 * POST ?action=create_product  {desc, price, qty, type}
 *
 * النطاق: المدير (isAdmin) يرى كل المنشآت، وغيره يرى منشأته فقط (business_id = sub).
 */

ini_set('display_errors', '0');
error_reporting(E_ALL);

const DASH_COOKIE = 'alassli_dashboard';

function dash_respond(array $payload, int $statusCode = 200): void
{
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, max-age=0');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function dash_config(): ?array
{
    $url = getenv('SUPABASE_URL') ?: '';
    $key = getenv('SUPABASE_SERVICE_ROLE_KEY') ?: '';
    if ($url !== '' && $key !== '') {
        return ['url' => rtrim($url, '/'), 'service_key' => $key];
    }
    foreach (['/home/www/config/supabase-status.php', __DIR__ . '/../config/supabase-status.php', __DIR__ . '/config/supabase-status.php'] as $file) {
        if (is_file($file)) {
            $c = require $file;
            if (is_array($c) && !empty($c['url']) && !empty($c['service_key'])) {
                return ['url' => rtrim((string) $c['url'], '/'), 'service_key' => (string) $c['service_key']];
            }
        }
    }
    return null;
}

function dash_b64url_decode(string $s)
{
    return base64_decode(strtr($s, '-_', '+/'), true);
}

function dash_claims(?string $secret): ?array
{
    $token = $_COOKIE[DASH_COOKIE] ?? '';
    if (!is_string($token) || $token === '' || $secret === null) {
        return null;
    }
    $parts = explode('.', $token, 2);
    if (count($parts) !== 2) {
        return null;
    }
    [$payloadB64, $sig] = $parts;
    $expected = rtrim(strtr(base64_encode(hash_hmac('sha256', $payloadB64, hash('sha256', 'alassli-auth:' . $secret), true)), '+/', '-_'), '=');
    if (!hash_equals($expected, $sig)) {
        return null;
    }
    $json = dash_b64url_decode($payloadB64);
    if ($json === false) {
        return null;
    }
    $claims = json_decode($json, true);
    if (!is_array($claims) || !isset($claims['exp']) || (int) $claims['exp'] < time()) {
        return null;
    }
    return $claims;
}

function dash_http(array $cfg, string $method, string $path, ?array $body = null, array $extraHeaders = []): array
{
    $ch = curl_init($cfg['url'] . $path);
    $headers = [
        'apikey: ' . $cfg['service_key'],
        'Authorization: Bearer ' . $cfg['service_key'],
        'Accept: application/json',
    ];
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
        $headers[] = 'Prefer: return=representation';
    }
    foreach ($extraHeaders as $h) {
        $headers[] = $h;
    }
    $opts = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 25,
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => $headers,
    ];
    if ($body !== null) {
        $opts[CURLOPT_POSTFIELDS] = json_encode($body, JSON_UNESCAPED_UNICODE);
    }
    curl_setopt_array($ch, $opts);
    $resp = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $respHeaders = [];
    // HEADERSFUNCTION not needed; count uses body length fallback below.
    curl_close($ch);
    return [$code, is_string($resp) ? $resp : ''];
}

function dash_get(array $cfg, string $path): array
{
    [$code, $body] = dash_http($cfg, 'GET', $path);
    if ($code < 200 || $code >= 300) {
        dash_respond(['ok' => false, 'error' => 'upstream', 'status' => $code], 502);
    }
    $data = json_decode($body, true);
    return is_array($data) ? $data : [];
}

function dash_scope(array $claims): string
{
    if (!empty($claims['isAdmin'])) {
        return '';
    }
    return '&business_id=eq.' . rawurlencode((string) ($claims['sub'] ?? ''));
}

function dash_limit(int $min, int $max, int $default): int
{
    $v = (int) ($_GET['limit'] ?? $default);
    return max($min, min($max, $v));
}

function dash_business_names(array $cfg, array $claims): array
{
    if (empty($claims['isAdmin'])) {
        return [(string) ($claims['sub'] ?? '') => (string) ($claims['name'] ?? '')];
    }
    $rows = dash_get($cfg, '/rest/v1/businesses?select=id,businessName&limit=500');
    $map = [];
    foreach ($rows as $r) {
        $map[(string) ($r['id'] ?? '')] = (string) ($r['businessName'] ?? '');
    }
    return $map;
}

function dash_with_business(array $rows, array $names): array
{
    foreach ($rows as &$r) {
        $bid = (string) ($r['business_id'] ?? '');
        $r['business_name'] = $names[$bid] ?? '';
    }
    unset($r);
    return $rows;
}

function dash_uuid4(): string
{
    $d = random_bytes(16);
    $d[6] = chr((ord($d[6]) & 0x0f) | 0x40);
    $d[8] = chr((ord($d[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($d), 4));
}

function dash_day_of($iso): string
{
    $s = substr((string) $iso, 0, 10);
    return preg_match('/^\d{4}-\d{2}-\d{2}$/', $s) ? $s : '';
}

$cfg = dash_config();
if ($cfg === null) {
    dash_respond(['ok' => false, 'error' => 'not_configured'], 503);
}
$claims = dash_claims($cfg['service_key']);
if ($claims === null) {
    dash_respond(['ok' => false, 'error' => 'unauthorized'], 401);
}

$action = (string) ($_GET['action'] ?? 'overview');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$scope = dash_scope($claims);
$isAdmin = !empty($claims['isAdmin']);

/* ---------------- create_product ---------------- */
if ($action === 'create_product') {
    if ($method !== 'POST') {
        dash_respond(['ok' => false, 'error' => 'method_not_allowed'], 405);
    }
    $input = json_decode(file_get_contents('php://input') ?: '', true);
    if (!is_array($input)) {
        $input = $_POST;
    }
    $desc = trim((string) ($input['desc'] ?? $input['title'] ?? ''));
    $price = is_numeric($input['price'] ?? null) ? (float) $input['price'] : 0.0;
    $qty = isset($input['qty']) && is_numeric($input['qty']) ? (int) $input['qty'] : 0;
    $type = (string) ($input['type'] ?? 'service');
    if (!in_array($type, ['digital', 'service', 'project'], true)) {
        $type = 'service';
    }
    if ($desc === '' || $price < 0 || $qty < 0) {
        dash_respond(['ok' => false, 'error' => 'invalid_input'], 400);
    }
    $row = [
        'id' => dash_uuid4(),
        'business_id' => (string) ($claims['sub'] ?? ''),
        'desc' => $desc,
        'price' => $price,
        'qty' => $qty,
        'type' => $type,
        'createdAt' => gmdate('c'),
    ];
    [$code, $body] = dash_http($cfg, 'POST', '/rest/v1/catalog', $row);
    if ($code < 200 || $code >= 300) {
        dash_respond(['ok' => false, 'error' => 'upstream', 'status' => $code, 'body' => substr($body, 0, 400)], 502);
    }
    $created = json_decode($body, true);
    dash_respond(['ok' => true, 'data' => ['item' => $created[0] ?? $row]]);
}

/* ---------------- generic lists ---------------- */
if ($action === 'catalog') {
    $limit = dash_limit(1, 200, 100);
    $path = '/rest/v1/catalog?select=id,business_id,desc,price,qty,type,createdAt,image' . $scope;
    $type = (string) ($_GET['type'] ?? '');
    if (in_array($type, ['digital', 'service', 'project'], true)) {
        $path .= '&type=eq.' . rawurlencode($type);
    }
    $path .= '&order=createdAt.desc&limit=' . $limit;
    $rows = dash_with_business(dash_get($cfg, $path), dash_business_names($cfg, $claims));
    $q = trim((string) ($_GET['q'] ?? ''));
    if ($q !== '') {
        $rows = array_values(array_filter($rows, static fn ($r) => mb_stripos((string) ($r['desc'] ?? ''), $q) !== false));
    }
    dash_respond(['ok' => true, 'data' => ['items' => $rows]]);
}

if ($action === 'orders') {
    $limit = dash_limit(1, 200, 50);
    $rows = dash_with_business(dash_get($cfg, '/rest/v1/store_orders?select=id,number,client_name,client_phone,client_email,total,status,fulfillment,created_at,invoice_number,delivery_address,invoice_id' . $scope . '&order=created_at.desc&limit=' . $limit), dash_business_names($cfg, $claims));
    dash_respond(['ok' => true, 'data' => ['items' => $rows]]);
}

if ($action === 'customers') {
    $limit = dash_limit(1, 200, 50);
    $rows = dash_get($cfg, '/rest/v1/store_customers?select=id,business_id,name,phone,email,address,created_at' . $scope . '&order=created_at.desc&limit=' . $limit);
    dash_respond(['ok' => true, 'data' => ['items' => $rows]]);
}

if ($action === 'invoices') {
    $limit = dash_limit(1, 200, 50);
    $rows = dash_with_business(dash_get($cfg, '/rest/v1/invoices?select=id,number,clientName,clientPhone,date,status,total,createdAt' . $scope . '&order=createdAt.desc&limit=' . $limit), dash_business_names($cfg, $claims));
    dash_respond(['ok' => true, 'data' => ['items' => $rows]]);
}

if ($action === 'payments') {
    $limit = dash_limit(1, 200, 50);
    $rows = dash_get($cfg, '/rest/v1/payment_events?select=id,invoice_id,from_status,to_status,changed_at,source' . $scope . '&order=changed_at.desc&limit=' . $limit);
    dash_respond(['ok' => true, 'data' => ['items' => $rows]]);
}

if ($action === 'businesses') {
    $limit = dash_limit(1, 200, 100);
    if ($isAdmin) {
        $rows = dash_get($cfg, '/rest/v1/businesses?select=id,username,email,businessName,isAdmin,role,status,subscriptionPlan,subscriptionStatus,store_slug&limit=' . $limit);
    } else {
        $rows = dash_get($cfg, '/rest/v1/businesses?select=id,username,email,businessName,isAdmin,role,status,subscriptionPlan,subscriptionStatus,store_slug&id=eq.' . rawurlencode((string) ($claims['sub'] ?? '')));
    }
    dash_respond(['ok' => true, 'data' => ['items' => $rows]]);
}

/* ---------------- مكتبات الحزم (قابلة للتنزيل والتركيب) ---------------- */

function dash_packages(): array
{
    return [
        'cafeteria' => [
            'key' => 'cafeteria',
            'name' => 'حزمة الكافتيريا',
            'description' => 'مشروبات ومخبوزات ووجبات خفيفة جاهزة لكافتيريا أو مقهى.',
            'icon' => '☕',
            'items' => [
                ['desc' => 'قهوة أمريكي', 'price' => 12, 'qty' => 100, 'type' => 'cafeteria'],
                ['desc' => 'قهوة لاتيه', 'price' => 15, 'qty' => 100, 'type' => 'cafeteria'],
                ['desc' => 'قهوة كابتشينو', 'price' => 15, 'qty' => 100, 'type' => 'cafeteria'],
                ['desc' => 'شاي', 'price' => 8, 'qty' => 100, 'type' => 'cafeteria'],
                ['desc' => 'عصير طازج', 'price' => 14, 'qty' => 60, 'type' => 'cafeteria'],
                ['desc' => 'كيكة شوكولاتة', 'price' => 18, 'qty' => 40, 'type' => 'cafeteria'],
                ['desc' => 'سندوتش دجاج', 'price' => 22, 'qty' => 50, 'type' => 'cafeteria'],
                ['desc' => 'سندوتش تونة', 'price' => 20, 'qty' => 50, 'type' => 'cafeteria'],
                ['desc' => 'سلطة سيزر', 'price' => 25, 'qty' => 30, 'type' => 'cafeteria'],
                ['desc' => 'ماء معدني', 'price' => 5, 'qty' => 200, 'type' => 'cafeteria'],
                ['desc' => 'حلوى متنوعة', 'price' => 10, 'qty' => 80, 'type' => 'cafeteria'],
            ],
        ],
        'tech' => [
            'key' => 'tech',
            'name' => 'حزمة الخدمات التقنية',
            'description' => 'خدمات برمجة وتطوير وصيانة جاهزة للبيع لعملائك.',
            'icon' => '</>',
            'items' => [
                ['desc' => 'برمجة تطبيقات الجوال (أندرويد / آيفون)', 'price' => 4500, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'برمجة مواقع الإنترنت', 'price' => 2500, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'إنشاء متجر إلكتروني', 'price' => 3500, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'لوحة تحكم إدارية للموقع', 'price' => 3000, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'ربط بوابات الدفع (مدى / Apple Pay)', 'price' => 1200, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'تطوير برامج سطح المكتب للشركات', 'price' => 5000, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'صيانة وتحديث المواقع والتطبيقات', 'price' => 500, 'qty' => 20, 'type' => 'service'],
                ['desc' => 'دعم فني عن بُعد', 'price' => 300, 'qty' => 20, 'type' => 'service'],
                ['desc' => 'تصميم واجهات UI/UX', 'price' => 1800, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'نشر التطبيقات على المتاجر', 'price' => 700, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'تحسين محركات البحث SEO', 'price' => 900, 'qty' => 10, 'type' => 'service'],
            ],
        ],
        'restaurant' => [
            'key' => 'restaurant',
            'name' => 'حزمة خدمات المطاعم',
            'description' => 'خدمات تشغيل رقمية للمطاعم: طلبات، حجوزات، قوائم، ونقاط بيع.',
            'icon' => '🍽',
            'items' => [
                ['desc' => 'تصميم قائمة رقمية', 'price' => 600, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'نظام طلبات أونلاين', 'price' => 1800, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'نظام حجوزات الطاولات', 'price' => 1400, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'ربط نقطة البيع (POS)', 'price' => 2200, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'إدارة التوصيل والمندوبين', 'price' => 1200, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'شاشة المطبخ الرقمية', 'price' => 1500, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'إدارة المخزون والمكوّنات', 'price' => 900, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'برنامج ولاء العملاء', 'price' => 1100, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'باقة تموين المناسبات', 'price' => 2500, 'qty' => 5, 'type' => 'service'],
                ['desc' => 'تصوير أطعمة احترافي', 'price' => 800, 'qty' => 10, 'type' => 'service'],
            ],
        ],
        'kitchens' => [
            'key' => 'kitchens',
            'name' => 'حزمة المطابخ',
            'description' => 'تصميم وتنفيذ وصيانة المطابخ المنزلية والتجارية.',
            'icon' => '▤',
            'items' => [
                ['desc' => 'تصميم مطبخ ثلاثي الأبعاد', 'price' => 1200, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'تركيب خزائن المطبخ', 'price' => 3500, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'توريد أجهزة المطبخ', 'price' => 5000, 'qty' => 5, 'type' => 'service'],
                ['desc' => 'صيانة الأجهزة', 'price' => 350, 'qty' => 20, 'type' => 'service'],
                ['desc' => 'تنظيف عميق للمطبخ', 'price' => 400, 'qty' => 20, 'type' => 'service'],
                ['desc' => 'تركيب شفاط المطبخ', 'price' => 900, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'مد أنابيب الغاز', 'price' => 700, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'تركيب أسطح الرخام', 'price' => 2800, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'بلاط وديكور المطبخ', 'price' => 1600, 'qty' => 10, 'type' => 'service'],
                ['desc' => 'إضاءة المطبخ', 'price' => 600, 'qty' => 10, 'type' => 'service'],
            ],
        ],
        'clothing' => [
            'key' => 'clothing',
            'name' => 'حزمة الملابس',
            'description' => 'ملابس جاهزة ومخصّصة بالشعار للبيع في متجرك.',
            'icon' => '♧',
            'items' => [
                ['desc' => 'تيشيرت قطن مطبوع', 'price' => 60, 'qty' => 100, 'type' => 'product'],
                ['desc' => 'زي موحّد للطاقم', 'price' => 120, 'qty' => 50, 'type' => 'product'],
                ['desc' => 'هودي بالشعار', 'price' => 110, 'qty' => 60, 'type' => 'product'],
                ['desc' => 'بنطال عمل', 'price' => 95, 'qty' => 60, 'type' => 'product'],
                ['desc' => 'فستان صيفي', 'price' => 140, 'qty' => 40, 'type' => 'product'],
                ['desc' => 'جاكت خفيف', 'price' => 180, 'qty' => 40, 'type' => 'product'],
                ['desc' => 'قبعة مطرّزة', 'price' => 45, 'qty' => 80, 'type' => 'product'],
                ['desc' => 'حقيبة قماشية', 'price' => 55, 'qty' => 80, 'type' => 'product'],
                ['desc' => 'تطريز الشعار', 'price' => 25, 'qty' => 100, 'type' => 'service'],
                ['desc' => 'طباعة الشعار', 'price' => 15, 'qty' => 100, 'type' => 'service'],
            ],
        ],
        'supermarket' => [
            'key' => 'supermarket',
            'name' => 'حزمة منتجات السوبر ماركت',
            'description' => 'مواد غذائية ومنتجات يومية جاهزة للبيع.',
            'icon' => '▦',
            'items' => [
                ['desc' => 'أرز بسمتي 5 كجم', 'price' => 45, 'qty' => 100, 'type' => 'product'],
                ['desc' => 'دقيق 2 كجم', 'price' => 18, 'qty' => 100, 'type' => 'product'],
                ['desc' => 'سكر 2 كجم', 'price' => 16, 'qty' => 100, 'type' => 'product'],
                ['desc' => 'زيت زيتون 1 لتر', 'price' => 60, 'qty' => 60, 'type' => 'product'],
                ['desc' => 'حليب طازج', 'price' => 8, 'qty' => 120, 'type' => 'product'],
                ['desc' => 'بيض طازج 30 حبة', 'price' => 22, 'qty' => 60, 'type' => 'product'],
                ['desc' => 'خبز طازج', 'price' => 3, 'qty' => 200, 'type' => 'product'],
                ['desc' => 'شاي 250 جم', 'price' => 20, 'qty' => 100, 'type' => 'product'],
                ['desc' => 'قهوة مطحونة', 'price' => 35, 'qty' => 80, 'type' => 'product'],
                ['desc' => 'مواد غذائية معلبة', 'price' => 12, 'qty' => 150, 'type' => 'product'],
                ['desc' => 'منظفات منزلية', 'price' => 25, 'qty' => 100, 'type' => 'product'],
                ['desc' => 'مناديل ورقية', 'price' => 14, 'qty' => 150, 'type' => 'product'],
            ],
        ],
    ];
}

function dash_package_state(array $cfg, array $claims, array $defs): array
{
    $bid = (string) ($claims['sub'] ?? '');
    $existing = dash_get($cfg, '/rest/v1/catalog?select=desc&business_id=eq.' . rawurlencode($bid) . '&limit=1000');
    $descs = [];
    foreach ($existing as $r) {
        $descs[(string) ($r['desc'] ?? '')] = true;
    }
    $out = [];
    foreach ($defs as $key => $pkg) {
        $total = count($pkg['items']);
        $installed = 0;
        foreach ($pkg['items'] as $it) {
            if (isset($descs[$it['desc']])) {
                $installed++;
            }
        }
        $out[$key] = [
            'key' => $key,
            'name' => $pkg['name'],
            'description' => $pkg['description'],
            'icon' => $pkg['icon'],
            'total' => $total,
            'installed' => $installed,
            'samples' => array_column($pkg['items'], 'desc'),
        ];
    }
    return $out;
}

$defs = dash_packages();

/* تنزيل مكتبة حزمة كملف JSON */
if ($action === 'package_download') {
    $key = (string) ($_GET['key'] ?? '');
    if (!isset($defs[$key])) {
        dash_respond(['ok' => false, 'error' => 'unknown_package'], 404);
    }
    $pkg = $defs[$key];
    $library = [
        'format' => 'alassli-catalog-library/1',
        'key' => $key,
        'name' => $pkg['name'],
        'description' => $pkg['description'],
        'exported_at' => gmdate('c'),
        'items' => $pkg['items'],
    ];
    header('Content-Type: application/json; charset=utf-8');
    header('Content-Disposition: attachment; filename="alassli-' . preg_replace('/[^a-z0-9_-]/i', '-', $key) . '-library.json"');
    header('Cache-Control: no-store, max-age=0');
    echo json_encode($library, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    exit;
}

/* قائمة الحزم وحالاتها */
if ($action === 'packages') {
    dash_respond(['ok' => true, 'data' => ['packages' => array_values(dash_package_state($cfg, $claims, $defs))]]);
}

/* تركيب حزمة (أو كل الحزم) في كتالوج المنشأة الحالية */
if ($action === 'package_install') {
    if ($method !== 'POST') {
        dash_respond(['ok' => false, 'error' => 'method_not_allowed'], 405);
    }
    $input = json_decode(file_get_contents('php://input') ?: '', true);
    if (!is_array($input)) {
        $input = $_POST;
    }
    $keys = $input['keys'] ?? [$input['key'] ?? ''];
    if (!is_array($keys)) {
        $keys = [$keys];
    }
    $keys = array_values(array_unique(array_filter(array_map('strval', $keys))));
    if ($keys === [''] || $keys === []) {
        dash_respond(['ok' => false, 'error' => 'unknown_package'], 400);
    }
    $bid = (string) ($claims['sub'] ?? '');
    $existing = dash_get($cfg, '/rest/v1/catalog?select=desc&business_id=eq.' . rawurlencode($bid) . '&limit=1000');
    $descs = [];
    foreach ($existing as $r) {
        $descs[(string) ($r['desc'] ?? '')] = true;
    }
    $inserted = 0;
    $skipped = 0;
    foreach ($keys as $key) {
        if (!isset($defs[$key])) {
            continue;
        }
        foreach ($defs[$key]['items'] as $it) {
            if (isset($descs[$it['desc']])) {
                $skipped++;
                continue;
            }
            $row = [
                'id' => dash_uuid4(),
                'business_id' => $bid,
                'desc' => $it['desc'],
                'price' => $it['price'],
                'qty' => $it['qty'],
                'type' => $it['type'],
                'createdAt' => gmdate('c'),
            ];
            [$code, $body] = dash_http($cfg, 'POST', '/rest/v1/catalog', $row);
            if ($code >= 200 && $code < 300) {
                $descs[$it['desc']] = true;
                $inserted++;
            }
        }
    }
    dash_respond(['ok' => true, 'data' => [
        'installed' => $inserted,
        'skipped' => $skipped,
        'packages' => array_values(dash_package_state($cfg, $claims, $defs)),
    ]]);
}

/* ---------------- overview (default) ---------------- */
$today = gmdate('Y-m-d');
$since30 = gmdate('Y-m-d\TH:i:s\Z', time() - 30 * 86400);

$orders30 = dash_get($cfg, '/rest/v1/store_orders?select=total,created_at,status,invoice_id' . $scope . '&created_at=gte.' . rawurlencode($since30) . '&order=created_at.asc&limit=1000');
$customers30 = dash_get($cfg, '/rest/v1/store_customers?select=created_at' . $scope . '&created_at=gte.' . rawurlencode($since30) . '&order=created_at.asc&limit=1000');
$invoiceTotals = dash_get($cfg, '/rest/v1/invoices?select=total' . $scope . '&total=not.is.null&limit=1000');
$ordersAllTotals = dash_get($cfg, '/rest/v1/store_orders?select=total' . $scope . '&total=not.is.null&limit=1000');

$daily = [];
for ($i = 29; $i >= 0; $i--) {
    $d = gmdate('Y-m-d', time() - $i * 86400);
    $daily[$d] = ['date' => $d, 'sales' => 0.0, 'orders' => 0, 'customers' => 0];
}
$ordersTotal30 = 0.0;
$ordersInvoiced = 0;
foreach ($orders30 as $o) {
    $d = dash_day_of($o['created_at'] ?? '');
    if (!isset($daily[$d])) {
        continue;
    }
    $amt = (float) ($o['total'] ?? 0);
    $daily[$d]['sales'] += $amt;
    $daily[$d]['orders'] += 1;
    $ordersTotal30 += $amt;
    if (!empty($o['invoice_id'])) {
        $ordersInvoiced++;
    }
}
foreach ($customers30 as $cu) {
    $d = dash_day_of($cu['created_at'] ?? '');
    if (isset($daily[$d])) {
        $daily[$d]['customers'] += 1;
    }
}
$dailyList = array_values($daily);
$last7 = array_slice($dailyList, -7);
$yesterday = $dailyList[28] ?? null;
$todayRow = $dailyList[29] ?? null;

$sum = static fn (array $rows, string $k) => array_sum(array_column($rows, $k));
$salesLast7 = $sum($last7, 'sales');
$salesPrev7 = $sum(array_slice($dailyList, -14, 7), 'sales');
$growthPct = $salesPrev7 > 0 ? round(($salesLast7 - $salesPrev7) / $salesPrev7 * 100, 1) : null;

$changeVsYesterday = static function ($todayVal, $yesterdayVal) {
    if ($yesterdayVal === null || (float) $yesterdayVal == 0.0) {
        return null;
    }
    return round(((float) $todayVal - (float) $yesterdayVal) / abs((float) $yesterdayVal) * 100, 1);
};

$invoicesSum = 0.0;
foreach ($invoiceTotals as $iv) {
    $invoicesSum += (float) ($iv['total'] ?? 0);
}
$ordersCount30 = count($orders30);
$ordersAllSum = 0.0;
foreach ($ordersAllTotals as $ot) {
    $ordersAllSum += (float) ($ot['total'] ?? 0);
}
$channelTotal = $ordersAllSum + $invoicesSum;
$channels = [];
if ($channelTotal > 0) {
    $channels = [
        ['label' => 'طلبات المتجر', 'share' => (int) round($ordersAllSum / $channelTotal * 100)],
        ['label' => 'الفواتير', 'share' => (int) round($invoicesSum / $channelTotal * 100)],
    ];
}

$catalogRecent = dash_with_business(
    dash_get($cfg, '/rest/v1/catalog?select=id,business_id,desc,price,qty,type,createdAt,image' . $scope . '&order=createdAt.desc&limit=8'),
    dash_business_names($cfg, $claims)
);
$recentOrders = dash_with_business(
    dash_get($cfg, '/rest/v1/store_orders?select=id,number,client_name,total,status,created_at' . $scope . '&order=created_at.desc&limit=6'),
    dash_business_names($cfg, $claims)
);

$metrics = [
    [
        'key' => 'sales',
        'value_minor' => (int) round((float) ($todayRow['sales'] ?? 0) * 100),
        'unit' => 'currency',
        'change_pct' => $changeVsYesterday($todayRow['sales'] ?? 0, $yesterday['sales'] ?? null),
        'trend' => array_map(static fn ($r) => round((float) $r['sales'], 2), $last7),
    ],
    [
        'key' => 'orders',
        'value_minor' => (int) (($todayRow['orders'] ?? 0) * 100),
        'unit' => 'count',
        'change_pct' => $changeVsYesterday($todayRow['orders'] ?? 0, $yesterday['orders'] ?? null),
        'trend' => array_map(static fn ($r) => (int) $r['orders'], $last7),
    ],
    [
        'key' => 'customers',
        'value_minor' => (int) (($todayRow['customers'] ?? 0) * 100),
        'unit' => 'count',
        'change_pct' => $changeVsYesterday($todayRow['customers'] ?? 0, $yesterday['customers'] ?? null),
        'trend' => array_map(static fn ($r) => (int) $r['customers'], $last7),
    ],
    // visitors: لا يوجد مصدر بيانات — تُترك غائبة فتظهر «—» في البطاقة.
];

dash_respond([
    'ok' => true,
    'data' => [
        'metrics' => $metrics,
        'market' => [
            'channels' => $channels,
            'weekly_sales_minor' => array_map(static fn ($r) => (int) round(((float) $r['sales']) * 100), $last7),
            'sector_growth_pct' => $growthPct,
            'average_order_minor' => $ordersCount30 > 0 ? (int) round($ordersTotal30 / $ordersCount30 * 100) : null,
            'market_penetration_pct' => $ordersCount30 > 0 ? (int) round($ordersInvoiced / $ordersCount30 * 100) : null,
        ],
        'daily' => $dailyList,
        'catalog' => $catalogRecent,
        'orders' => $recentOrders,
        'totals' => [
            'orders_30d' => $ordersCount30,
            'sales_30d' => round($ordersTotal30, 2),
            'invoices_total' => round($invoicesSum, 2),
            'customers_30d' => count($customers30),
        ],
        'account' => [
            'username' => (string) ($claims['username'] ?? ''),
            'isAdmin' => $isAdmin,
            'businessName' => (string) ($claims['name'] ?? ''),
        ],
    ],
]);
