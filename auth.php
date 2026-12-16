<?php
declare(strict_types=1);

/**
 * alassli — بوابة دخول لوحة التحكم (جدول businesses في Supabase)
 *
 * POST  /auth.php                  {username|email, password, remember?} -> جلسة + كوكي HttpOnly
 * GET   /auth.php?action=check     التحقق من كوكي الجلسة الحالية
 * GET   /auth.php?action=logout    إنهاء الجلسة
 *
 * الإعدادات تُقرأ من خارج المجلد العام: /home/www/config/supabase-status.php
 * (نفس ملف db-status.php)، أو من SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.
 * كلمة المرور تُققارن بـ SHA-256 hex كما في بقية حسابات businesses.
 */

ini_set('display_errors', '0');
error_reporting(E_ALL);

const AUTH_COOKIE = 'alassli_dashboard';

function auth_respond(array $payload, int $statusCode = 200): void
{
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, max-age=0');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function auth_config(): ?array
{
    $url = getenv('SUPABASE_URL') ?: '';
    $key = getenv('SUPABASE_SERVICE_ROLE_KEY') ?: '';
    if ($url !== '' && $key !== '') {
        return ['url' => rtrim($url, '/'), 'service_key' => $key];
    }
    $candidates = [
        '/home/www/config/supabase-status.php',
        __DIR__ . '/../config/supabase-status.php',
        __DIR__ . '/config/supabase-status.php',
    ];
    foreach ($candidates as $file) {
        if (is_file($file)) {
            $c = require $file;
            if (is_array($c) && !empty($c['url']) && !empty($c['service_key'])) {
                return ['url' => rtrim((string) $c['url'], '/'), 'service_key' => (string) $c['service_key']];
            }
        }
    }
    return null;
}

function auth_b64url(string $bin): string
{
    return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
}

function auth_sign(string $payloadB64, string $secret): string
{
    return auth_b64url(hash_hmac('sha256', $payloadB64, hash('sha256', 'alassli-auth:' . $secret), true));
}

function auth_make_token(array $claims, string $secret): string
{
    $payloadB64 = auth_b64url(json_encode($claims, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    return $payloadB64 . '.' . auth_sign($payloadB64, $secret);
}

function auth_read_token(?string $secret): ?array
{
    $token = $_COOKIE[AUTH_COOKIE] ?? '';
    if (!is_string($token) || $token === '' || $secret === null) {
        return null;
    }
    $parts = explode('.', $token, 2);
    if (count($parts) !== 2) {
        return null;
    }
    [$payloadB64, $sig] = $parts;
    if (!hash_equals(auth_sign($payloadB64, $secret), $sig)) {
        return null;
    }
    $json = base64_decode(strtr($payloadB64, '-_', '+/'), true);
    if ($json === false) {
        return null;
    }
    $claims = json_decode($json, true);
    if (!is_array($claims) || !isset($claims['exp']) || (int) $claims['exp'] < time()) {
        return null;
    }
    return $claims;
}

function auth_business_lookup(array $cfg, string $login): ?array
{
    foreach (['username', 'email'] as $field) {
        $path = '/rest/v1/businesses?select=id,username,email,password_hash,isAdmin,businessName,status'
            . '&' . $field . '=eq.' . rawurlencode($login) . '&limit=1';
        $ch = curl_init($cfg['url'] . $path);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_HTTPHEADER => [
                'apikey: ' . $cfg['service_key'],
                'Authorization: Bearer ' . $cfg['service_key'],
                'Accept: application/json',
            ],
        ]);
        $body = curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($code >= 200 && $code < 300 && is_string($body)) {
            $rows = json_decode($body, true);
            if (is_array($rows) && isset($rows[0]) && is_array($rows[0])) {
                return $rows[0];
            }
        }
    }
    return null;
}

$cfg = auth_config();
$action = (string) ($_GET['action'] ?? '');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($action === 'logout') {
    setcookie(AUTH_COOKIE, '', [
        'expires' => time() - 3600,
        'path' => '/',
        'secure' => true,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    auth_respond(['ok' => true]);
}

if ($action === 'check') {
    if ($cfg === null) {
        auth_respond(['ok' => false, 'error' => 'not_configured'], 503);
    }
    $claims = auth_read_token($cfg['service_key']);
    if ($claims === null) {
        auth_respond(['ok' => false], 401);
    }
    auth_respond([
        'ok' => true,
        'username' => $claims['username'] ?? '',
        'isAdmin' => !empty($claims['isAdmin']),
        'businessName' => $claims['name'] ?? '',
    ]);
}

if ($method !== 'POST') {
    auth_respond(['ok' => false, 'error' => 'method_not_allowed'], 405);
}

if ($cfg === null) {
    auth_respond(['ok' => false, 'error' => 'not_configured'], 503);
}

// قبول JSON أو نموذج عادي
$input = [];
$raw = file_get_contents('php://input') ?: '';
if ($raw !== '') {
    $decoded = json_decode($raw, true);
    if (is_array($decoded)) {
        $input = $decoded;
    }
}
if ($input === []) {
    $input = $_POST;
}

$login = trim((string) ($input['username'] ?? $input['email'] ?? ''));
$password = (string) ($input['password'] ?? '');
$remember = !empty($input['remember']) && $input['remember'] !== 'false' && $input['remember'] !== '0';

if ($login === '' || $password === '') {
    auth_respond(['ok' => false, 'error' => 'invalid_credentials'], 401);
}

$row = auth_business_lookup($cfg, $login);
$status = strtolower(trim((string) ($row['status'] ?? '')));
$stored = strtolower(trim((string) ($row['password_hash'] ?? '')));
$valid = $row !== null
    && ($status === '' || $status === 'active')
    && $stored !== ''
    && hash_equals($stored, hash('sha256', $password));

if (!$valid) {
    usleep(250000);
    auth_respond(['ok' => false, 'error' => 'invalid_credentials'], 401);
}

$ttl = $remember ? 30 * 86400 : 86400;
$claims = [
    'sub' => (string) ($row['id'] ?? ''),
    'username' => (string) ($row['username'] ?? $login),
    'isAdmin' => !empty($row['isAdmin']),
    'name' => (string) ($row['businessName'] ?? ''),
    'exp' => time() + $ttl,
];
setcookie(AUTH_COOKIE, auth_make_token($claims, $cfg['service_key']), [
    'expires' => time() + $ttl,
    'path' => '/',
    'secure' => true,
    'httponly' => true,
    'samesite' => 'Lax',
]);

auth_respond([
    'ok' => true,
    'username' => $claims['username'],
    'isAdmin' => $claims['isAdmin'],
    'businessName' => $claims['name'],
    'redirect' => '/dashboard/',
]);
