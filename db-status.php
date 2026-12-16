<?php
declare(strict_types=1);

/**
 * alassli — فحص حالة قاعدة البيانات
 *
 * نقطة نهاية عامة لا تعيد أي سجلات أو بيانات شخصية، بل تجمعات فقط:
 * حالة الاتصال، زمن الاستجابة، أعداد الصفوف لكل جدول، وفحوص سلامة مختصرة.
 *
 * الإعدادات تُقرأ من خارج المجلد العام:
 *   /home/www/config/supabase-status.php
 * أو من متغيرات البيئة SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY.
 */

ini_set('display_errors', '0');
error_reporting(E_ALL);

const DB_STATUS_CACHE_TTL = 60;

function db_status_respond(array $payload, int $statusCode = 200): void
{
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, max-age=0');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    db_status_respond(['ok' => false, 'code' => 'method_not_allowed'], 405);
}

$configFile = dirname(__DIR__) . '/config/supabase-status.php';
$config = [];
if (is_file($configFile)) {
    $loaded = require $configFile;
    if (is_array($loaded)) {
        $config = $loaded;
    }
}

$supabaseUrl = trim((string) ($config['url'] ?? getenv('SUPABASE_URL') ?: ''));
$serviceKey = trim((string) ($config['service_key'] ?? getenv('SUPABASE_SERVICE_ROLE_KEY') ?: ''));

$configured = $supabaseUrl !== ''
    && $serviceKey !== ''
    && preg_match('#^https://[a-z0-9.-]+$#i', $supabaseUrl) === 1;

$cacheDir = dirname(__DIR__) . '/.cache';
if (!is_dir($cacheDir)) {
    @mkdir($cacheDir, 0700, true);
}
if (!is_dir($cacheDir) || !is_writable($cacheDir)) {
    $cacheDir = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . 'alassli-db-status';
    if (!is_dir($cacheDir)) {
        @mkdir($cacheDir, 0700, true);
    }
}
$cacheFile = $cacheDir . '/status.json';

if ($configured && is_file($cacheFile) && (time() - (int) filemtime($cacheFile)) < DB_STATUS_CACHE_TTL) {
    $cached = json_decode((string) file_get_contents($cacheFile), true);
    if (is_array($cached) && ($cached['ok'] ?? false) === true) {
        header('X-DB-Cache: hit');
        db_status_respond($cached);
    }
}

$payload = [
    'ok' => true,
    'configured' => $configured,
    'connected' => false,
    'checked_at' => gmdate('c'),
    'latency_ms' => null,
    'project' => null,
    'tables' => [],
    'totals' => ['tables' => 0, 'reachable' => 0, 'rows' => 0],
    'checks' => [],
    'summary' => ['errors' => 0, 'warnings' => 0, 'passed' => 0, 'skipped' => 0],
];

if (!$configured) {
    db_status_respond($payload);
}

$baseUrl = rtrim($supabaseUrl, '/');
$authHeaders = [
    'apikey: ' . $serviceKey,
    'Authorization: Bearer ' . $serviceKey,
    'Accept: application/json',
];

/**
 * @param array<int, string> $responseHeaders
 */
function db_status_http(
    string $method,
    string $url,
    array $headers,
    ?int &$statusCode = null,
    array &$responseHeaders = []
): ?string {
    $statusCode = null;
    $responseHeaders = [];
    $curl = curl_init($url);
    if ($curl === false) {
        return null;
    }

    curl_setopt_array($curl, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_HEADERFUNCTION => static function ($handle, string $line) use (&$responseHeaders): int {
            $trimmed = trim($line);
            if ($trimmed !== '') {
                $responseHeaders[] = $trimmed;
            }
            return strlen($line);
        },
    ]);

    $body = curl_exec($curl);
    $statusCode = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    if ($body === false) {
        error_log('db-status curl error: ' . curl_error($curl));
        curl_close($curl);
        return null;
    }
    curl_close($curl);

    return (string) $body;
}

/**
 * @param array<int, string> $authHeaders
 * @return array<int, array<string, mixed>>|null
 */
function db_status_rows(string $url, array $authHeaders, ?int &$statusCode = null): ?array
{
    $body = db_status_http('GET', $url, $authHeaders, $statusCode);
    if ($body === null || $statusCode === null || $statusCode < 200 || $statusCode >= 300) {
        return null;
    }
    $decoded = json_decode($body, true);
    return is_array($decoded) ? $decoded : null;
}

function db_status_text(mixed $value): string
{
    return trim((string) ($value ?? ''));
}

function db_status_norm(mixed $value): string
{
    $text = db_status_text($value);
    if ($text === '') {
        return '';
    }
    if (function_exists('mb_strtolower')) {
        $text = mb_strtolower($text, 'UTF-8');
    } else {
        $text = strtolower($text);
    }
    return (string) preg_replace('/\s+/u', '', $text);
}

/**
 * @param array<int, string> $values
 */
function db_status_duplicates(array $values): int
{
    $values = array_values(array_filter($values, static fn (string $value): bool => $value !== ''));
    if ($values === []) {
        return 0;
    }
    $counts = array_count_values($values);
    $duplicates = 0;
    foreach ($counts as $count) {
        if ($count > 1) {
            $duplicates += $count - 1;
        }
    }
    return $duplicates;
}

/**
 * @param array<int, array<string, mixed>> $checks
 */
function db_status_add_check(
    array &$checks,
    string $id,
    string $label,
    string $severity,
    ?int $count,
    ?bool $ok
): void {
    $checks[] = [
        'id' => $id,
        'label' => $label,
        'severity' => $severity,
        'count' => $count,
        'ok' => $ok,
    ];
}

$tableDefinitions = [
    'businesses' => 'المنشآت',
    'catalog' => 'الكتالوج',
    'invoices' => 'الفواتير',
    'store_orders' => 'طلبات المتجر',
    'store_customers' => 'عملاء المتجر',
    'payment_events' => 'أحداث الدفع',
    'invoice_requests' => 'طلبات الفواتير',
    'invoice_sequences' => 'تسلسل أرقام الفواتير',
    'subscription_requests' => 'طلبات الاشتراك',
    'store_customer_sessions' => 'جلسات العملاء',
    'store_customer_login_limits' => 'حدود محاولات الدخول',
];

$latencies = [];
$tables = [];
$totalRows = 0;
$reachableTables = 0;

$healthStart = microtime(true);
$healthStatus = null;
$healthHeaders = [];
db_status_http('GET', $baseUrl . '/auth/v1/health', ['Accept: application/json'], $healthStatus, $healthHeaders);
$healthOk = $healthStatus !== null && $healthStatus >= 200 && $healthStatus < 300;
if ($healthOk) {
    $latencies[] = (microtime(true) - $healthStart) * 1000;
}

foreach ($tableDefinitions as $tableName => $tableLabel) {
    $requestStart = microtime(true);
    $statusCode = null;
    $responseHeaders = [];
    db_status_http(
        'GET',
        $baseUrl . '/rest/v1/' . rawurlencode($tableName) . '?select=*&limit=1',
        array_merge($authHeaders, ['Prefer: count=exact', 'Range: 0-0']),
        $statusCode,
        $responseHeaders
    );
    $elapsed = (microtime(true) - $requestStart) * 1000;

    $count = null;
    $state = 'error';
    if ($statusCode !== null && $statusCode >= 200 && $statusCode < 300) {
        $state = 'ok';
        $latencies[] = $elapsed;
        foreach ($responseHeaders as $header) {
            if (stripos($header, 'content-range:') === 0 && preg_match('#/(\d+)\s*$#', $header, $matches) === 1) {
                $count = (int) $matches[1];
                break;
            }
        }
    } elseif ($statusCode === 401 || $statusCode === 403) {
        $state = 'restricted';
    }

    if ($count !== null) {
        $totalRows += $count;
        $reachableTables++;
    }

    $tables[] = [
        'name' => $tableName,
        'label' => $tableLabel,
        'count' => $count,
        'state' => $state,
    ];
}

$checks = [];
$businesses = db_status_rows($baseUrl . '/rest/v1/businesses?select=id,businessName,store_slug&limit=5000', $authHeaders);
$catalog = db_status_rows($baseUrl . '/rest/v1/catalog?select=id,business_id,desc,price,type&limit=5000', $authHeaders);
$invoices = db_status_rows($baseUrl . '/rest/v1/invoices?select=id,business_id,number,clientName,total&limit=5000', $authHeaders);
$orders = db_status_rows($baseUrl . '/rest/v1/store_orders?select=id,business_id,client_name,total&limit=5000', $authHeaders);
$customers = db_status_rows($baseUrl . '/rest/v1/store_customers?select=id,business_id,phone&limit=5000', $authHeaders);
$payments = db_status_rows($baseUrl . '/rest/v1/payment_events?select=id,invoice_id&limit=5000', $authHeaders);

$businessIds = $businesses !== null ? array_fill_keys(array_map(static fn ($row) => (string) ($row['id'] ?? ''), $businesses), true) : null;
$invoiceIds = $invoices !== null ? array_fill_keys(array_map(static fn ($row) => (string) ($row['id'] ?? ''), $invoices), true) : null;

if ($businesses !== null) {
    $missingNames = 0;
    $missingSlugs = 0;
    $slugs = [];
    foreach ($businesses as $row) {
        if (db_status_text($row['businessName'] ?? '') === '') {
            $missingNames++;
        }
        $slug = db_status_norm($row['store_slug'] ?? '');
        if ($slug === '') {
            $missingSlugs++;
        } else {
            $slugs[] = $slug;
        }
    }
    db_status_add_check($checks, 'businesses_missing_name', 'حسابات بدون اسم تجاري', 'warning', $missingNames, $missingNames === 0);
    db_status_add_check($checks, 'businesses_missing_slug', 'منشآت بدون رابط متجر', 'warning', $missingSlugs, $missingSlugs === 0);
    $duplicateSlugs = db_status_duplicates($slugs);
    db_status_add_check($checks, 'businesses_duplicate_slug', 'روابط متجر مكررة', 'error', $duplicateSlugs, $duplicateSlugs === 0);
}

if ($catalog !== null) {
    $missingDescriptions = 0;
    $negativePrices = 0;
    $orphanCatalog = 0;
    foreach ($catalog as $row) {
        if (db_status_text($row['desc'] ?? '') === '') {
            $missingDescriptions++;
        }
        if (is_numeric($row['price'] ?? null) && (float) $row['price'] < 0) {
            $negativePrices++;
        }
        if ($businessIds !== null) {
            $businessId = (string) ($row['business_id'] ?? '');
            if ($businessId !== '' && !isset($businessIds[$businessId])) {
                $orphanCatalog++;
            }
        }
    }
    db_status_add_check($checks, 'catalog_missing_description', 'عناصر كتالوج بدون وصف', 'warning', $missingDescriptions, $missingDescriptions === 0);
    db_status_add_check($checks, 'catalog_negative_price', 'عناصر كتالوج بسعر سالب', 'error', $negativePrices, $negativePrices === 0);
    db_status_add_check($checks, 'catalog_orphan_business', 'عناصر كتالوج مرتبطة بمنشأة غير موجودة', 'error', $businessIds !== null ? $orphanCatalog : null, $businessIds !== null ? $orphanCatalog === 0 : null);
}

if ($invoices !== null) {
    $missingNumbers = 0;
    $missingClients = 0;
    $numbers = [];
    $negativeTotals = 0;
    $orphanInvoices = 0;
    foreach ($invoices as $row) {
        $number = db_status_norm($row['number'] ?? '');
        if ($number === '') {
            $missingNumbers++;
        } else {
            $numbers[] = $number;
        }
        if (db_status_text($row['clientName'] ?? '') === '') {
            $missingClients++;
        }
        if (is_numeric($row['total'] ?? null) && (float) $row['total'] < 0) {
            $negativeTotals++;
        }
        if ($businessIds !== null) {
            $businessId = (string) ($row['business_id'] ?? '');
            if ($businessId !== '' && !isset($businessIds[$businessId])) {
                $orphanInvoices++;
            }
        }
    }
    db_status_add_check($checks, 'invoices_missing_number', 'فواتير بدون رقم', 'error', $missingNumbers, $missingNumbers === 0);
    db_status_add_check($checks, 'invoices_missing_client', 'فواتير بدون اسم عميل', 'warning', $missingClients, $missingClients === 0);
    $duplicateNumbers = db_status_duplicates($numbers);
    db_status_add_check($checks, 'invoices_duplicate_number', 'أرقام فواتير مكررة', 'error', $duplicateNumbers, $duplicateNumbers === 0);
    db_status_add_check($checks, 'invoices_negative_total', 'فواتير بإجمالي سالب', 'error', $negativeTotals, $negativeTotals === 0);
    db_status_add_check($checks, 'invoices_orphan_business', 'فواتير مرتبطة بمنشأة غير موجودة', 'error', $businessIds !== null ? $orphanInvoices : null, $businessIds !== null ? $orphanInvoices === 0 : null);
}

if ($orders !== null) {
    $missingClients = 0;
    $negativeTotals = 0;
    $orphanOrders = 0;
    foreach ($orders as $row) {
        if (db_status_text($row['client_name'] ?? '') === '') {
            $missingClients++;
        }
        if (is_numeric($row['total'] ?? null) && (float) $row['total'] < 0) {
            $negativeTotals++;
        }
        if ($businessIds !== null) {
            $businessId = (string) ($row['business_id'] ?? '');
            if ($businessId !== '' && !isset($businessIds[$businessId])) {
                $orphanOrders++;
            }
        }
    }
    db_status_add_check($checks, 'orders_missing_client', 'طلبات متجر بدون اسم عميل', 'warning', $missingClients, $missingClients === 0);
    db_status_add_check($checks, 'orders_negative_total', 'طلبات متجر بإجمالي سالب', 'error', $negativeTotals, $negativeTotals === 0);
    db_status_add_check($checks, 'orders_orphan_business', 'طلبات مرتبطة بمنشأة غير موجودة', 'error', $businessIds !== null ? $orphanOrders : null, $businessIds !== null ? $orphanOrders === 0 : null);
}

if ($customers !== null) {
    $phoneGroups = [];
    foreach ($customers as $row) {
        $phone = preg_replace('/\D+/', '', (string) ($row['phone'] ?? ''));
        if ($phone === '' || $phone === null) {
            continue;
        }
        $businessId = (string) ($row['business_id'] ?? '');
        $phoneGroups[$businessId . '|' . $phone] = ($phoneGroups[$businessId . '|' . $phone] ?? 0) + 1;
    }
    $duplicatePhones = 0;
    foreach ($phoneGroups as $count) {
        if ($count > 1) {
            $duplicatePhones += $count - 1;
        }
    }
    db_status_add_check($checks, 'customers_duplicate_phone', 'أرقام جوال مكررة لدى المنشأة نفسها', 'warning', $duplicatePhones, $duplicatePhones === 0);
}

if ($payments !== null) {
    $orphanPayments = 0;
    foreach ($payments as $row) {
        if ($invoiceIds === null) {
            continue;
        }
        $invoiceId = (string) ($row['invoice_id'] ?? '');
        if ($invoiceId !== '' && !isset($invoiceIds[$invoiceId])) {
            $orphanPayments++;
        }
    }
    db_status_add_check($checks, 'payments_orphan_invoice', 'أحداث دفع مرتبطة بفاتورة غير موجودة', 'error', $invoiceIds !== null ? $orphanPayments : null, $invoiceIds !== null ? $orphanPayments === 0 : null);
}

$summary = ['errors' => 0, 'warnings' => 0, 'passed' => 0, 'skipped' => 0];
foreach ($checks as $check) {
    if ($check['ok'] === null) {
        $summary['skipped']++;
    } elseif ($check['ok'] === true) {
        $summary['passed']++;
    } elseif ($check['severity'] === 'error') {
        $summary['errors']++;
    } else {
        $summary['warnings']++;
    }
}

$payload['connected'] = $healthOk || $reachableTables > 0;
$payload['latency_ms'] = $latencies !== [] ? (int) round(array_sum($latencies) / count($latencies)) : null;
$payload['project'] = parse_url($baseUrl, PHP_URL_HOST) ?: null;
$payload['tables'] = $tables;
$payload['totals'] = [
    'tables' => count($tables),
    'reachable' => $reachableTables,
    'rows' => $totalRows,
];
$payload['checks'] = $checks;
$payload['summary'] = $summary;

if ($configured) {
    $encoded = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($encoded !== false) {
        @file_put_contents($cacheFile, $encoded, LOCK_EX);
        @chmod($cacheFile, 0600);
    }
}

db_status_respond($payload);
