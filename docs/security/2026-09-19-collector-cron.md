# Bedrohungsmodell-Änderung — neuer STRATO-Cron `11l/collector-cron.php`

**Datum:** 19.09.2026
**Anlass:** GitHub Actions' `schedule`-Trigger für den Collector
(`.github/workflows/collect.yml`, eigentlich alle 15 Min.) wurde ab 11.09.2026
wiederholt für 2-3 Stunden am Stück übersprungen/verzögert — Auswertung der
Actions-Run-Historie zeigte: **jeder tatsächlich gestartete Lauf war „success"**,
nur das Anstoßen selbst blieb bei GitHub hängen (dokumentierte Drosselung sehr
häufiger `schedule`-Workflows bei hoher Last, kein Bug im Collector). Manuelle
`workflow_dispatch`-Läufe (der „Daten jetzt neu laden"-Button im Dashboard)
feuerten dagegen immer sofort.

## Was neu ist

Neues Skript `11l/collector-cron.php`, per STRATO-Cron stündlich aufgerufen
(`php <pfad>/11l/collector-cron.php`, keine URL/kein `?key=` — exakt dieselbe
CLI-Konvention wie `push-cron.php`, siehe
`docs/security/2026-09-02-badge-push-cron-key.md`). Ruft intern denselben
Endpunkt wie der Dashboard-Button auf: die Apps-Script-Bridge mit
`?token=<BRIDGE_TOKEN>&action=triggerCollector`, die wiederum (mit dem in den
Skripteigenschaften hinterlegten `GITHUB_PAT`) einen `workflow_dispatch` auf
`collect.yml` auslöst.

**Ergänzt** den GitHub-Cron, **ersetzt** ihn nicht — STRATO kann hier nur
stündlich, nicht alle 15 Minuten. Garantiert aber einen Boden von min. 24
zusätzlichen Collector-Läufen/Tag, auch wenn GitHubs `schedule` für Stunden
aussetzt.

## Angriffsfläche & Absicherung

1. **CLI-Vertrauen wie bei `push-cron.php`:** STRATO führt den Cron ohne echten
   Remote-Peer aus (`REMOTE_ADDR` leer/localhost/== `SERVER_ADDR`) → kein
   `CRON_KEY` nötig. Ein echter HTTP-Aufruf von außen (Browser/curl) verlangt
   weiterhin `?key=<CRON_KEY>` (`hash_equals`-Vergleich), sonst 403.
2. **`BRIDGE_TOKEN`** bleibt ausschließlich in `11l/config.php` (gitignored,
   serverseitig) — geht nicht über die STRATO-Cron-Konfiguration, nur intern per
   `curl` von PHP zur Apps-Script-Bridge.
3. **Debounce:** min. 10 Min. Abstand zwischen zwei Läufen (Datei
   `.collector-cron-state.json`), verhindert versehentliche Doppel-Trigger bei
   manuellen Testaufrufen kurz nach dem Cron.

## Worst Case bei Missbrauch

Wer `collector-cron.php` unautorisiert auslösen könnte (Voraussetzung: Zugriff
auf `CRON_KEY` oder eine SSRF-Lücke auf demselben Host, kein bekannter Vektor),
löst zusätzliche GitHub-Actions-Läufe des Collectors aus. Schaden: verschwendete
Actions-Minuten (Repo ist öffentlich → ohnehin unlimitiert/kostenlos) und ein paar
zusätzliche ElevenLabs-Scrapes. **Kein** Datenverlust, keine Kontoübernahme,
keine neuen Secrets im Client. Bedrohungsmodell insgesamt nur minimal erweitert
gegenüber dem bereits bestehenden `?action=triggerCollector`-Endpunkt (bisher nur
vom Dashboard-Button aus erreichbar, jetzt zusätzlich stündlich vom Cron).
