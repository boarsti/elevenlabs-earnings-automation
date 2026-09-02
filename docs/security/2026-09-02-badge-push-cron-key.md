# Bedrohungsmodell-Änderung — `CRON_KEY` in der STRATO-Cron-Konfig

**Datum:** 02.09.2026
**Anlass:** Die Badge-Push-Automatik (`11l/push-cron.php`) lief monatelang nicht,
weil STRATO den Cronjob **als HTTP-URL** ausführt (PHP im Web-SAPI), nicht per CLI.
Die Schutzabfrage im Skript (`$viaHttp` → `CRON_KEY` nötig) hat jeden stündlichen
Lauf mit `403 verboten` abgewiesen. Fix: Die Cron-URL enthält jetzt
`?key=<CRON_KEY>`.

## Was sich ändert

| vorher | nachher |
|---|---|
| `CRON_KEY` nur in `11l/config.php` (gitignored, serverseitig) | zusätzlich in der STRATO-Cron-Konfiguration hinterlegt |
| Key wurde nie übertragen (Cron scheiterte an der URL) | Key geht **stündlich per HTTPS-GET** an `push-cron.php?key=…` |
| — | Die STRATO-Benachrichtigungs-Mail des Cronjobs enthält die **Antwort** des Skripts (`Wert …, gesendet: …`) — **nicht** den Key |

## Angriffsfläche & Absicherung

1. **Key in der Cron-URL** → Übertragung nur über HTTPS (der `.htaccess`-Redirect
   erzwingt HTTPS; der Key steht nur im verschlüsselten Teil der Anfrage, nicht im
   Klartext-SNI). Ablage in der STRATO-Konfig ist so vertrauenswürdig wie
   `config.php` selbst (gleiches Panel/Hosting-Konto).
2. **`push-cron.php` als per-URL auslösbarer Endpunkt** → verlangt `hash_equals`
   gegen `CRON_KEY` (36 Hex-Zeichen, `openssl rand -hex 18`); ohne gültigen Key
   `403`. Kein Query-Logging serverseitig aktiviert.
3. **Cron-Mail enthält Skript-Ausgabe** → nur Wochenwert + Zähler (`gesendet`,
   `entfernt`), keine Secrets. Postfach = privates Gmail des Betreibers.

## Worst Case bei `CRON_KEY`-Leak

Ein Fremder kann `push-cron.php` auslösen → das schickt eine Push-Mitteilung an
die registrierten Abos (Text = aktueller Wochenwert in EUR) und macht **einen**
Abruf an die Brücke. **Kein** Datenzugriff (die Zahlen stehen hinter dem
Session-Cookie, nicht hinter `CRON_KEY`), keine Kontoübernahme, kein Datenverlust.
Maximal: Spam-Mitteilungen aufs iPhone + minimale Last. Gegenmaßnahme bei
Verdacht: `CRON_KEY` in `config.php` **und** in der Cron-URL neu setzen
(`openssl rand -hex 18`).

## Nebenbei mitgeändert (kein Sicherheitsbezug)

- `11l/sw.js` v4: Push-Handler zeigt die Mitteilung jetzt garantiert (Fetch auf
  `11l.php` nur noch mit 8-s-`AbortController`, `Promise.race` mit 4-s-Deckel).
  Verhindert „stille Pushes", wegen derer iOS die Zustellung für die PWA drosselt.
  Der SW-Fetch bleibt same-origin hinter dem Session-Cookie, jetzt zusätzlich
  zeitlich begrenzt — Bedrohungsmodell unverändert.
- `11l/index.html`: `reg.update()` bei jedem App-Start (schnelleres SW-Update).

## Nachtrag — Key doch NICHT in der Cron-Konfig

STRATOs Cron ist ein Shell-Kommando, keine URL. Endgültige Lösung:
`php <pfad>/11l/push-cron.php` (ohne `?key=`). `push-cron.php` behandelt einen
Aufruf ohne echten externen Remote-Peer (`REMOTE_ADDR` leer / localhost / ==
`SERVER_ADDR`) wie einen CLI-Lauf → kein Key nötig. Nur ein HTTP-Aufruf aus dem
Internet (Browser/curl) muss den `CRON_KEY` mitbringen.

Damit liegt der `CRON_KEY` wieder **nur** in `11l/config.php` (gitignored) und
geht **nicht** stündlich über die Leitung — die oben beschriebene
Bedrohungsmodell-Änderung entfällt weitgehend. Restrisiko der neuen
`$viaHttp`-Logik: Wer den Server dazu bringt, sich selbst aufzurufen (SSRF über
ein anderes Skript auf demselben Host), könnte `push-cron.php` ohne Key auslösen
— Schaden bleibt „eine Push-Mitteilung", kein solcher Vektor bekannt.

## Nachtrag — neuer Endpunkt `11l/badge.php`

`sw.js` v5 holt die Badge-Zahl nicht mehr über `11l.php` (Apps-Script-Umweg, zu
langsam für das iOS-SW-Zeitfenster), sondern über den neuen Mini-Endpunkt
`11l/badge.php`.

- **Was er tut:** liest `.subs/_state.json` (reiner Dateizugriff) und gibt
  `{"eur": <int|null>}` zurück – den zuletzt vom Cron ermittelten
  Wochen-EUR-Wert. Kein `UrlFetchApp`/curl, kein Apps-Script-Aufruf, keine
  Schreibzugriffe, keine Parameter.
- **Absicherung:** `require guard.php` + `session_require()` – gleicher
  `11l_session`-Cookie wie `11l.php`. Ohne gültiges Cookie → HTTP 401.
- **Worst Case bei Cookie-Leak:** Einsicht in **eine** gerundete
  EUR-Wochenschätzung – dieselbe Zahl, die `11l.php` hinter demselben Login
  ohnehin liefert. Kein zusätzlicher Informationsabfluss, keine Seiteneffekte.
- Bedrohungsmodell damit **unverändert**.

## Weiterhin bewusst nicht umgesetzt

Verschlüsselte Push-Payload (AES-GCM) — der Push bleibt leer, der SW holt die Zahl
selbst. Signierte Cron-Aufrufe (HMAC über Zeitstempel) statt statischem Key —
Aufwand steht nicht im Verhältnis zum Schaden bei Leak.
