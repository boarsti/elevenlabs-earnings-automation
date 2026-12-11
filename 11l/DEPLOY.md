# 11l-PWA — Auslieferung & Abnahme

## Hochladen (FileZilla)

1. Auf `www.thorsten-schmidt.de` den Ordner **`11l/`** (Webroot) – falls noch nicht da.
2. Aus dem lokalen `11l/` hochladen bzw. überschreiben:
   `index.html`, `11l.php`, `badge.php`, `auth.php`, `guard.php`, `subscribe.php`,
   `push-cron.php`, `collector-cron.php`, `sw.js`, `manifest.webmanifest`,
   `icon-180.png`, `icon-192.png`, `icon-512.png`, `vendor/` (ganzer Ordner:
   `tailwind.css`, `chart.umd.min.js`, `logo.png`), `.htaccess`, `config.php`
   *(NICHT nötig: `config.example.php`, `icon-source.png`, `tests/`, diese `DEPLOY.md`)*
3. `config.php` ist bereits mit allen echten Werten gefüllt (Brücke + Passwort-Hash +
   Session-Geheimnis). Einfach mit hochladen.
4. **`.htpasswd` vom Server löschen** – wird durch das Cookie-Login ersetzt und
   nicht mehr gebraucht. Ebenso eine evtl. hochgeladene `pfad.php`.

Kein absoluter Serverpfad mehr einzutragen – die neue `.htaccess` erzwingt nur noch
HTTPS und sperrt sensible Dateien.

## Login

Beim ersten Öffnen erscheint ein Passwortfeld. Passwort eingeben → ein signiertes
Cookie gilt **90 Tage**. Danach: Icon antippen → sofort da, kein erneutes Login.

Passwort ändern: neuen bcrypt-Hash in `config.php` bei `AUTH_PASSWORD_HASH`
eintragen (`htpasswd -nbBC 12 x 'NEU' | sed 's/^x://'`). Bestehende Sessions
bleiben gültig — um alle Geräte abzumelden, zusätzlich `SESSION_SECRET` neu setzen
(`openssl rand -hex 32`).

## Abnahme (nach dem Upload)

- [ ] `https://www.thorsten-schmidt.de/11l/` → **Login-Overlay** (Passwortfeld) erscheint
- [ ] `curl -i https://www.thorsten-schmidt.de/11l/11l.php` → **HTTP 401**, Body `{"error":"auth"}`
- [ ] falsches Passwort → „Falsches Passwort."; nach 10 Fehlversuchen 10 Min gesperrt
- [ ] Login gibt sofort `{"error":"rl_unavailable"}` (429)? Dann kann PHP im
      `11l/`-Ordner nichts anlegen → im Hosting-Panel Schreibrechte für `11l/`
      setzen (der Ordner `11l/.rl/` wird dann automatisch erstellt)
- [ ] richtiges Passwort → Dashboard lädt, alle 6 Kacheln + Charts mit echten Zahlen
- [ ] App/Tab schließen, `https://…/11l/` erneut öffnen → **kein** erneutes Login
- [ ] `http://www.thorsten-schmidt.de/11l/` → leitet auf `https://` um
- [ ] `https://www.thorsten-schmidt.de/11l/config.php` → **kein** Quelltext, kein Token/Hash (leer / 403)
- [ ] `https://www.thorsten-schmidt.de/11l/icon-180.png` → das Logo lädt (ohne Login)
- [ ] iPhone Safari: Seite öffnen, einloggen → Teilen → „Zum Home-Bildschirm" →
      Icon **„11l" mit Logo** erscheint (vorher war es leer)
- [ ] App vom Home-Bildschirm starten → Vollbild, „11l", Daten laden, **kein** Login-Prompt
- [ ] iPhone hochkant: kompakte Info-Zeile oben, 6 Kacheln als 2 Spalten, kein seitliches Scrollen
- [ ] iPhone **90° nach rechts drehen** → Charts/Ansichten werden größer
- [ ] Falls der Ordner „Fehler 500" zeigt: Zeile `Options -Indexes` in `.htaccess` löschen, neu hochladen
- [ ] Bei TLS-terminierendem Proxy/Load-Balancer davor: HTTPS-Umleitung prüfen
      (dann `%{HTTPS}` durch `%{HTTP:X-Forwarded-Proto}` ersetzen)
- [ ] optional: Icon lang drücken → „Face ID anfordern"

## Badge-Zahl aufs App-Icon (Web Push)

1. **Cronjob bei STRATO anlegen** (Panel → „Cron Jobs"): Wiederholung **stündlich**,
   Kommandozeile:
   ```
   php /mnt/web203/a1/23/58788023/htdocs/thorsten-schmidt.de/11l/push-cron.php
   ```
   (Pfad = derselbe wie beim `AuthUserFile` früher.) Das Skript sendet nur dann
   einen Push, wenn sich der gerundete Wochenwert seit dem letzten Mal geändert
   hat – plus alle 6 h ein Heartbeat. Stündlicher Cron ≠ stündliche Mitteilungen.
2. Auf dem iPhone die App vom Home-Bildschirm öffnen → Button **„🔔 Wochenwert
   aufs App-Icon"** antippen → „Erlauben".
3. Test: `php .../11l/push-cron.php` von Hand in einer STRATO-SSH-Konsole
   ausführen → Ausgabe `Wert 155, gesendet: 1, entfernt: 0` (Wochenwert in EUR) → auf dem iPhone kommt eine
   Mitteilung „Diese KW: … €" und die rote Zahl erscheint am Icon.

- Der Badge aktualisiert sich außerdem **jedes Mal beim Öffnen der App** sofort
  auf den aktuellen Wochenwert in EUR (kein Push nötig).
- iOS verlangt pro Push **eine sichtbare Mitteilung** — deshalb sendet der Cron
  nur bei geänderter Zahl (+ 6-h-Heartbeat), nicht bei jedem Lauf.
- Push-Abos liegen in `11l/.subs/` (automatisch angelegt, per `.htaccess` gesperrt).
