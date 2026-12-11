<?php
// Web-Push-Sender (CLI, via Cronjob alle 30 Min:  */30 * * * *  php /pfad/11l/push-cron.php).
// Holt den aktuellen Wochenwert direkt von der Brücke und schickt NUR dann einen
// Push, wenn sich die (gerundete) Zahl seit dem letzten Push geändert hat – plus
// ein Heartbeat alle 6 h. Der Push ist leer (keine AES-GCM-Verschlüsselung nötig);
// der Service Worker (sw.js) holt selbst die Zahlen und setzt Badge + Mitteilung.

require_once __DIR__ . '/config.php';

// "Von aussen" = echter HTTP-Aufruf aus dem Internet (Browser/curl) -> muss den
// CRON_KEY mitbringen. STRATO fuehrt den Cron als  php /pfad/push-cron.php  aus:
// das laeuft in der CGI-SAPI (PHP_SAPI != 'cli'), ist aber KEIN Web-Request -
// es fehlt der Remote-Peer bzw. er ist der Server selbst / localhost. Solche
// Aufrufe gelten wie ein CLI-Lauf als vertrauenswuerdig (Schaden bei Missbrauch:
// nur eine Push-Mitteilung ausloesen).
$remote  = $_SERVER['REMOTE_ADDR'] ?? '';
$viaHttp = PHP_SAPI !== 'cli'
    && $remote !== ''
    && $remote !== '127.0.0.1'
    && $remote !== '::1'
    && $remote !== ($_SERVER['SERVER_ADDR'] ?? '__nomatch__');
if ($viaHttp) {
    header('Content-Type: text/plain; charset=utf-8');
    if (!defined('CRON_KEY') || !isset($_GET['key']) || !hash_equals(CRON_KEY, (string) $_GET['key'])) {
        http_response_code(403);
        exit("verboten\n");
    }
}
function say(string $m): void { echo $m; }
function warn(string $m): void { echo $m; error_log('[11l-push] ' . trim($m)); }

$dir = __DIR__ . '/.subs';
if (!is_dir($dir)) {
    say("keine Abos\n");
    exit(0);
}

$stateFile = $dir . '/_state.json';
$state = is_file($stateFile) ? (json_decode((string) file_get_contents($stateFile), true) ?: []) : [];
$lastVal  = $state['value'] ?? null;
$lastPush = (int) ($state['pushed'] ?? 0);
$now = time();

// Doppelte Cron-Läufe abfangen (min. 20 Min Abstand) - manueller URL-Aufruf ignoriert das.
if (!$viaHttp && ($now - (int) ($state['ran'] ?? 0)) < 20 * 60) {
    exit(0);
}
$force = $viaHttp && isset($_GET['force']);
$state['ran'] = $now;
@file_put_contents($stateFile, json_encode($state), LOCK_EX);

// Aktuellen Wochenwert von der Brücke holen.
$curVal = null;
$ch = curl_init(BRIDGE_URL . '?token=' . rawurlencode(BRIDGE_TOKEN));
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_MAXREDIRS      => 5,
    CURLOPT_CONNECTTIMEOUT => 10,
    CURLOPT_TIMEOUT        => 20,
]);
$body = curl_exec($ch);
curl_close($ch);
if ($body !== false) {
    $d = json_decode($body, true);
    if (isset($d['thisWeekUsdNet'], $d['fxRateUsdEur']) && is_numeric($d['thisWeekUsdNet']) && is_numeric($d['fxRateUsdEur'])) {
        $curVal = (int) round($d['thisWeekUsdNet'] * $d['fxRateUsdEur']);   // EUR-Schaetzung "bis jetzt ca."
    }
}

// Wert SOFORT ablegen (vor dem Versand), damit badge.php ihn hat, sobald der
// Push beim iPhone ankommt - APNs kann quasi sofort zustellen.
if ($curVal !== null) {
    $state['value'] = $curVal;
    @file_put_contents($stateFile, json_encode($state), LOCK_EX);
}

$changed   = $curVal !== null && $curVal !== $lastVal;
$heartbeat = ($now - $lastPush) > 6 * 3600;
if (!$force && !$changed && !$heartbeat) {
    say("keine Änderung ($curVal), kein Push\n");
    exit(0);
}

// ---- VAPID-Signatur + Versand ----
function b64url(string $d): string
{
    return rtrim(strtr(base64_encode($d), '+/', '-_'), '=');
}

function ecdsa_der_to_raw(string $der): string
{
    $o = 0;
    if (ord($der[$o++]) !== 0x30) {
        throw new RuntimeException('DER: kein SEQUENCE');
    }
    $len = ord($der[$o++]);
    if ($len & 0x80) {
        $n = $len & 0x7f;
        while ($n-- > 0) {
            $o++;
        }
    }
    $readInt = static function (string $der, int &$o): string {
        if (ord($der[$o++]) !== 0x02) {
            throw new RuntimeException('DER: kein INTEGER');
        }
        $l = ord($der[$o++]);
        $v = substr($der, $o, $l);
        $o += $l;
        $v = ltrim($v, "\x00");
        return str_pad($v, 32, "\x00", STR_PAD_LEFT);
    };
    $r = $readInt($der, $o);
    $s = $readInt($der, $o);
    return $r . $s;
}

function vapid_jwt(string $endpoint): string
{
    $u = parse_url($endpoint);
    $aud = $u['scheme'] . '://' . $u['host'];
    $header = b64url(json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
    $payload = b64url(json_encode([
        'aud' => $aud,
        'exp' => time() + 12 * 3600,
        'sub' => VAPID_SUBJECT,
    ]));
    $input = $header . '.' . $payload;
    $pk = openssl_pkey_get_private(VAPID_PRIVATE_PEM);
    if ($pk === false) {
        throw new RuntimeException('VAPID_PRIVATE_PEM ungültig');
    }
    if (!openssl_sign($input, $der, $pk, OPENSSL_ALGO_SHA256)) {
        throw new RuntimeException('openssl_sign fehlgeschlagen');
    }
    return $input . '.' . b64url(ecdsa_der_to_raw($der));
}

$subs = glob($dir . '/*.json') ?: [];
$sent = 0;
$gone = 0;

// Abos die aelter als 180 Tage sind und nie erfolgreich gesendet wurden
// praeventiv entfernen (iOS revoziert intern, gibt aber trotzdem 2xx zurueck).
$maxAge = 180 * 24 * 3600;
foreach ($subs as $file) {
    if (basename($file)[0] === '_') continue;
    $mtime = @filemtime($file);
    if ($mtime && ($now - $mtime) > $maxAge) {
        @unlink($file);
        $gone++;
    }
}
$subs = glob($dir . '/*.json') ?: [];

foreach ($subs as $file) {
    if (basename($file)[0] === '_') {
        continue;
    }
    $sub = json_decode((string) file_get_contents($file), true);
    if (!is_array($sub) || empty($sub['endpoint'])) {
        continue;
    }
    try {
        $jwt = vapid_jwt($sub['endpoint']);
    } catch (Throwable $e) {
        warn('JWT-Fehler: ' . $e->getMessage() . "\n");
        exit(1);
    }

    $ch = curl_init($sub['endpoint']);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => '',
        CURLOPT_HTTPHEADER     => [
            'Authorization: vapid t=' . $jwt . ', k=' . VAPID_PUBLIC,
            // TTL grosszuegig: iOS drosselt Web-Push fuer PWAs stark - ein kurz
            // aufbewahrter Push wird sonst verworfen, bevor iOS ihn zustellt.
            'TTL: 86400',
            'Content-Length: 0',
            // iOS weckt den Service Worker fuer 'normal'/'low' oft gar nicht,
            // wenn die PWA nicht im Vordergrund ist - nur 'high' wird respektiert.
            'Urgency: high',
        ],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 15,
    ]);
    curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    if ($code === 404 || $code === 410) {
        @unlink($file);
        $gone++;
    } elseif ($code >= 200 && $code < 300) {
        $sent++;
    } else {
        warn("Push HTTP $code für " . substr($sub['endpoint'], 0, 40) . "...\n");
    }
}

$state['value']  = $curVal ?? $lastVal;
$state['pushed'] = $now;
@file_put_contents($stateFile, json_encode($state), LOCK_EX);

say("Wert $curVal, gesendet: $sent, entfernt: $gone\n");
