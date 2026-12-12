<?php
declare(strict_types=1);

/**
 * نموذج التواصل — alassli.com
 *
 * يستقبل طلبات JSON من fetch أو POST عادي من النموذج،
 * يتحقق من البيانات، ثم يرسل الرسالة إلى بريد الموقع.
 */

header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

$isAjax = stripos($_SERVER['HTTP_ACCEPT'] ?? '', 'application/json') !== false
    || (($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') === 'XMLHttpRequest');

function respond(bool $ok, string $message, int $status = 200, bool $ajax = true): void
{
    if ($ajax) {
        header('Content-Type: application/json; charset=utf-8');
        http_response_code($status);
        echo json_encode(['success' => $ok, 'message' => $message], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $target = $ok ? '/?sent=1#contact' : '/?error=1#contact';
    header('Location: ' . $target, true, 303);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    respond(false, 'طريقة الطلب غير مسموحة.', 405, $isAjax);
}

$contentType = $_SERVER['CONTENT_TYPE'] ?? '';
$data = [];

if (stripos($contentType, 'application/json') !== false) {
    $decoded = json_decode((string) file_get_contents('php://input'), true);
    if (is_array($decoded)) {
        $data = $decoded;
    }
} else {
    $data = $_POST;
}

$name = trim((string) ($data['name'] ?? ''));
$email = trim((string) ($data['email'] ?? ''));
$topic = trim((string) ($data['topic'] ?? ''));
$budget = trim((string) ($data['budget'] ?? ''));
$message = trim((string) ($data['message'] ?? ''));
$honey = trim((string) ($data['_honey'] ?? ''));

// فخّ الروبوتات: نُظهر نجاحًا وهميًا دون إرسال.
if ($honey !== '') {
    respond(true, 'تم إرسال رسالتك بنجاح.', 200, $isAjax);
}

if ($name === '' || $email === '' || $message === '') {
    respond(false, 'يرجى تعبئة الاسم والبريد الإلكتروني وتفاصيل المشروع.', 422, $isAjax);
}

if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    respond(false, 'البريد الإلكتروني غير صحيح.', 422, $isAjax);
}

if (strlen($name) > 300 || strlen($email) > 200 || strlen($message) > 15000) {
    respond(false, 'أحد الحقول أطول من الحد المسموح.', 422, $isAjax);
}

// منع حقن الرؤوس عبر حقول النص.
if (preg_match('/[\r\n]/', $name . $email . $topic . $budget)) {
    respond(false, 'تحتوي البيانات على محارف غير مسموحة.', 422, $isAjax);
}

$subject = 'رسالة جديدة من موقع العسلي';
if ($topic !== '') {
    $subject .= ' — ' . $topic;
}

$body = "الاسم: {$name}\n"
    . "البريد الإلكتروني: {$email}\n"
    . "نوع المشروع: " . ($topic !== '' ? $topic : 'غير محدد') . "\n"
    . "الميزانية: " . ($budget !== '' ? $budget : 'غير محددة') . "\n\n"
    . "تفاصيل المشروع:\n{$message}\n";

$headers = [
    'From: موقع العسلي <no-reply@alassli.com>',
    'Reply-To: ' . $email,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    'X-Mailer: PHP/' . phpversion(),
];

$encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
$sent = @mail(
    'contact@alassli.com',
    $encodedSubject,
    $body,
    implode("\r\n", $headers),
    '-fno-reply@alassli.com'
);

if ($sent) {
    respond(true, 'تم إرسال رسالتك بنجاح. سأعود إليك خلال يوم عمل.', 200, $isAjax);
}

respond(
    false,
    'تعذر إرسال الرسالة الآن. يمكنك مراسلتي مباشرة على contact@alassli.com.',
    500,
    $isAjax
);
