<?php
// Collector-Trigger fuer STRATO-Cron (CLI, z.B. stuendlich:
//   php /pfad/11l/collector-cron.php
// - exakt dieselbe Aufruf-Konvention wie push-cron.php, siehe dort bzw.
// docs/security/2026-09-02-badge-push-cron-key.md).
//
// Hintergrund (Nutzer-Feedback 13.-19.09.2026, "warum wurden heute ueber Tag nur
// sehr wenige Datenpunkte abgerufen?"): der GitHub-Actions-"schedule"-Trigger in
// .github/workflows/collect.yml (eigentlich alle 15 Min) wurde ab 11.09.2026
// wiederholt fuer 2-3 Stunden am Stueck uebersprungen/verzoegert - eine von GitHub
// selbst dokumentierte Drosselung sehr haeufiger schedule-Workflows bei hoher
// Last, KEIN Bug im Collector selbst (jeder tatsaechlich gestartete Lauf war
// "success"). Manuelle workflow_dispatch-Laeufe (der "Daten jetzt neu laden"-
// Button im Dashboard) feuerten dagegen in der Auswertung immer sofort. Deshalb
// hier derselbe Trigger (Code.gs triggerCollectorWorkflow(), identisch zum
// Dashboard-Button) zusaetzlich per Cron - ergaenzt den GitHub-Cron, ersetzt ihn
// NICHT (STRATOs Cron kann hier nur stuendlich, nicht alle 15 Minuten).

require_once __DIR__ . '/config.php';

// Gleiche Absicherung wie push-cron.php: STRATO fuehrt den Cron als
// "php /pfad/collector-cron.php" aus (PHP_SAPI != 'cli', aber kein echter
// Web-Request - kein Remote-Peer bzw. er ist der Server selbst/localhost). Nur ein
// echter HTTP-Aufruf von aussen (Browser/curl) muss den CRON_KEY mitbringen.
// Schaden bei Missbrauch: nur zusaetzliche, ungefragte Collector-Laeufe
// (verschwendete GitHub-Actions-Minuten - Repo ist oeffentlich, also ohnehin
// unlimitiert/kostenlos), kein Datenverlust, keine Kontoübernahme.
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
function warn(string $m): void { echo $m; error_log('[11l-collector-cron] ' . trim($m)); }

// Mehrfache Laeufe kurz hintereinander abfangen (z.B. ein manueller Testaufruf
// kurz nach dem stuendlichen Cron) - min. 10 Min Abstand, ausser bei explizitem
// HTTP-Testaufruf mit ?force.
$stateFile = __DIR__ . '/.collector-cron-state.json';
$state = is_file($stateFile) ? (json_decode((string) file_get_contents($stateFile), true) ?: []) : [];
$now = time();
$force = $viaHttp && isset($_GET['force']);
if (!$force && ($now - (int) ($state['ran'] ?? 0)) < 10 * 60) {
    say("zu kurz seit letztem Lauf, uebersprungen\n");
    exit(0);
}
$state['ran'] = $now;
@file_put_contents($stateFile, json_encode($state), LOCK_EX);

$ch = curl_init(BRIDGE_URL . '?token=' . rawurlencode(BRIDGE_TOKEN) . '&action=triggerCollector');
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_MAXREDIRS      => 5,
    CURLOPT_CONNECTTIMEOUT => 10,
    CURLOPT_TIMEOUT        => 20,
]);
$body   = curl_exec($ch);
$status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
$errno  = curl_errno($ch);
curl_close($ch);

if ($errno !== 0 || $body === false) {
    warn('curl-Fehler beim Ausloesen: ' . curl_strerror($errno) . "\n");
    exit(1);
}
if ($status < 200 || $status >= 300) {
    warn("Bridge antwortete mit HTTP $status: " . substr((string) $body, 0, 200) . "\n");
    exit(1);
}
say('Collector-Trigger ausgeloest, Bridge-Antwort: ' . substr((string) $body, 0, 200) . "\n");
