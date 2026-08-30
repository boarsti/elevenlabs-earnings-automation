<?php
// Anmelde-Endpunkt: prüft das Passwort, setzt bei Erfolg das 90-Tage-Session-Cookie.
// Nur POST. Datei-basierte Brute-Force-Bremse (max. 10 Fehlversuche pro IP / 10 Min).

require __DIR__ . '/config.php';
require __DIR__ . '/guard.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    echo '{"error":"method"}';
    exit;
}

// Schon angemeldet? Dann Cookie verlängern und fertig.
if (session_is_authenticated()) {
    session_set_cookie();
    echo '{"ok":true}';
    exit;
}

$now      = time();
$window   = 600;
$maxTries = 10;
$ipKey    = hash('sha256', $_SERVER['REMOTE_ADDR'] ?? 'unknown');
$rlFile   = sys_get_temp_dir() . '/11l_rl_' . $ipKey;

$tries = [];
if (is_file($rlFile)) {
    $cutoff = $now - $window;
    $tries = array_filter(
        array_map('intval', explode(',', (string) file_get_contents($rlFile))),
        function ($t) use ($cutoff) { return $t > $cutoff; }
    );
}

if (count($tries) >= $maxTries) {
    http_response_code(429);
    echo '{"error":"too_many"}';
    exit;
}

$password = isset($_POST['password']) ? (string) $_POST['password'] : '';

if ($password !== '' && password_verify($password, AUTH_PASSWORD_HASH)) {
    session_set_cookie();
    echo '{"ok":true}';
    exit;
}

$tries[] = $now;
@file_put_contents($rlFile, implode(',', $tries), LOCK_EX);

http_response_code(401);
echo '{"ok":false}';
