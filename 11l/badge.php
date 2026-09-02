<?php
// Winziger, schneller Endpunkt NUR fuer den Service Worker (sw.js).
//
// Hintergrund: sw.js muss im iOS-Push-Handler binnen Sekunden eine Zahl haben,
// sonst zeigt es "Neue Zahlen verfuegbar" und setzt den Badge NICHT. Der bisher
// genutzte Umweg ueber 11l.php -> Google Apps Script (Redirect-Kette,
// Kaltstart) war dafuer zu langsam.
//
// badge.php liefert stattdessen nur den zuletzt vom stuendlichen Cron
// (push-cron.php) ermittelten Wochen-EUR-Wert aus .subs/_state.json - reiner
// Dateizugriff, Antwort < 100 ms. Kein Apps-Script-Aufruf, keine neuen Secrets.
// Hinter demselben Session-Cookie wie 11l.php; der Wert selbst (grobe
// EUR-Wochenschaetzung) ist ohnehin schon ueber 11l.php sichtbar.

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/guard.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

session_require();

$state = json_decode((string) @file_get_contents(__DIR__ . '/.subs/_state.json'), true);
$eur = (is_array($state) && isset($state['value']) && is_numeric($state['value']))
    ? (int) $state['value']
    : null;

echo json_encode(['eur' => $eur]);
