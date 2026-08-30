<?php
// Speichert / entfernt ein Web-Push-Abo dieses Geraets. Nur POST, hinter dem Login.
// Ablage: 11l/.subs/<hash>.json (per .htaccess gesperrt, gitignored).

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/guard.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

session_require();

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    echo '{"error":"method"}';
    exit;
}

$raw = file_get_contents('php://input');
$sub = json_decode($raw, true);
if (!is_array($sub) || empty($sub['endpoint']) || !preg_match('#^https://#', $sub['endpoint'])) {
    http_response_code(400);
    echo '{"error":"bad subscription"}';
    exit;
}

$dir = __DIR__ . '/.subs';
if (!is_dir($dir) && !@mkdir($dir, 0700) && !is_dir($dir)) {
    http_response_code(500);
    echo '{"error":"store"}';
    exit;
}

$file = $dir . '/' . hash('sha256', $sub['endpoint']) . '.json';

$action = $_GET['action'] ?? 'add';
if ($action === 'remove') {
    @unlink($file);
    echo '{"ok":true,"removed":true}';
    exit;
}

// nur die noetigen Felder speichern
$store = [
    'endpoint' => $sub['endpoint'],
    'keys'     => isset($sub['keys']) && is_array($sub['keys']) ? $sub['keys'] : null,
    'added'    => date('c'),
];
if (file_put_contents($file, json_encode($store), LOCK_EX) === false) {
    http_response_code(500);
    echo '{"error":"write"}';
    exit;
}

echo '{"ok":true}';
