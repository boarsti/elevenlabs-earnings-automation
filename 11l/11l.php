<?php
// Mini-Proxy: hält den Brücken-Token serverseitig, reicht die Anfrage an die
// Google-Apps-Script-Web-App weiter und gibt deren Antwort unverändert zurück.
// Nur GET, nur ein optionaler ?action=-Parameter aus einer festen Whitelist.

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    http_response_code(405);
    echo '{"error":"method"}';
    exit;
}

require __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$allowedActions = ['', 'voiceEarnings', 'triggerCollector'];
$action = isset($_GET['action']) ? (string) $_GET['action'] : '';

if (!in_array($action, $allowedActions, true)) {
    http_response_code(400);
    echo '{"error":"bad action"}';
    exit;
}

// triggerCollector ist zustandsändernd: nur von der eigenen Seite aus zulassen.
// Basic-Auth-Credentials werden vom Browser auch an fremde <img>/<script>-GETs angehängt.
if ($action === 'triggerCollector') {
    $sfs = $_SERVER['HTTP_SEC_FETCH_SITE'] ?? '';
    if ($sfs !== '' && $sfs !== 'same-origin' && $sfs !== 'none') {
        http_response_code(403);
        echo '{"error":"cross-site"}';
        exit;
    }
}

$url = BRIDGE_URL . '?token=' . rawurlencode(BRIDGE_TOKEN);
if ($action !== '') {
    $url .= '&action=' . rawurlencode($action);
}

$ch = curl_init($url);
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => true,   // Apps Script leitet auf googleusercontent.com um
    CURLOPT_MAXREDIRS      => 5,
    CURLOPT_CONNECTTIMEOUT => 10,
    CURLOPT_TIMEOUT        => 15,
]);
$body   = curl_exec($ch);
$status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
$errno  = curl_errno($ch);
curl_close($ch);

if ($errno !== 0 || $body === false || $status === 0) {
    http_response_code(502);
    echo '{"error":"upstream"}';
    exit;
}

http_response_code($status ?: 200);
echo $body;
