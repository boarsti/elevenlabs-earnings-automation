<?php
// Taeglicher Web-Push-Sender (CLI, via Cronjob:  0 8 * * *  php /pfad/11l/push-cron.php).
// Schickt einen "leeren" VAPID-Push an jedes Abo. Der Service Worker (sw.js) holt
// dann selbst die aktuellen Zahlen und setzt Badge + Mitteilung.
// Kein Payload -> keine AES-GCM-Verschluesselung noetig, nur die VAPID-Signatur.

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("nur CLI\n");
}

require_once __DIR__ . '/config.php';

$dir = __DIR__ . '/.subs';
if (!is_dir($dir)) {
    fwrite(STDERR, "keine Abos\n");
    exit(0);
}

// Sicherung gegen doppelte Cron-Laeufe: max. 1x pro 12h.
$stamp = $dir . '/_last';
if (is_file($stamp) && (time() - (int) file_get_contents($stamp)) < 12 * 3600) {
    fwrite(STDERR, "zu frueh seit letztem Lauf\n");
    exit(0);
}

function b64url(string $d): string
{
    return rtrim(strtr(base64_encode($d), '+/', '-_'), '=');
}

// DER-ECDSA-Signatur -> rohe 64 Byte (r||s), je 32 Byte links mit 0 aufgefuellt.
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
        throw new RuntimeException('VAPID_PRIVATE_PEM ungueltig');
    }
    if (!openssl_sign($input, $der, $pk, OPENSSL_ALGO_SHA256)) {
        throw new RuntimeException('openssl_sign fehlgeschlagen');
    }
    return $input . '.' . b64url(ecdsa_der_to_raw($der));
}

$subs = glob($dir . '/*.json') ?: [];
$sent = 0;
$gone = 0;

foreach ($subs as $file) {
    $sub = json_decode((string) file_get_contents($file), true);
    if (!is_array($sub) || empty($sub['endpoint'])) {
        continue;
    }
    try {
        $jwt = vapid_jwt($sub['endpoint']);
    } catch (Throwable $e) {
        fwrite(STDERR, 'JWT-Fehler: ' . $e->getMessage() . "\n");
        exit(1);
    }

    $ch = curl_init($sub['endpoint']);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => '',
        CURLOPT_HTTPHEADER     => [
            'Authorization: vapid t=' . $jwt . ', k=' . VAPID_PUBLIC,
            'TTL: 120',
            'Content-Length: 0',
            'Urgency: normal',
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
        fwrite(STDERR, "Push HTTP $code fuer " . substr($sub['endpoint'], 0, 40) . "...\n");
    }
}

@file_put_contents($stamp, (string) time(), LOCK_EX);
fwrite(STDOUT, "gesendet: $sent, entfernt: $gone\n");
