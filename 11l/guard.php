<?php
// Gemeinsame Cookie-Session-Prüfung (ersetzt HTTP Basic Auth).
// Eingebunden von 11l.php (Datenendpunkt) und auth.php (Anmeldung).
// Braucht SESSION_SECRET aus config.php — der Aufrufer bindet config.php zuerst ein.

// Ohne gültiges Geheimnis KEIN Weiterlaufen: sonst würde PHP 7.x den Barewort
// SESSION_SECRET als öffentlich bekannten String verwenden (Cookie fälschbar).
if (!defined('SESSION_SECRET') || strlen(SESSION_SECRET) < 32) {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo '{"error":"config"}';
    exit;
}

const SESSION_COOKIE = '11l_session';
const SESSION_TTL    = 90 * 24 * 60 * 60; // 90 Tage

// Token = "<ablaufzeit>.<hmac-sha256(ablaufzeit, SESSION_SECRET)>"
function session_make_token(int $expiry): string
{
    return $expiry . '.' . hash_hmac('sha256', (string) $expiry, SESSION_SECRET);
}

function session_token_valid(?string $token): bool
{
    if (!$token || strpos($token, '.') === false) {
        return false;
    }
    [$expiry, $sig] = explode('.', $token, 2);
    if (!ctype_digit($expiry)) {
        return false;
    }
    $expected = hash_hmac('sha256', $expiry, SESSION_SECRET);
    if (!hash_equals($expected, $sig)) {
        return false;
    }
    return (int) $expiry > time();
}

function session_is_authenticated(): bool
{
    return session_token_valid($_COOKIE[SESSION_COOKIE] ?? null);
}

function session_set_cookie(): void
{
    $expiry = time() + SESSION_TTL;
    setcookie(SESSION_COOKIE, session_make_token($expiry), [
        'expires'  => $expiry,
        'path'     => '/11l/',
        'secure'   => true,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function session_require(): void
{
    if (!session_is_authenticated()) {
        http_response_code(401);
        header('Content-Type: application/json; charset=utf-8');
        echo '{"error":"auth"}';
        exit;
    }
}
