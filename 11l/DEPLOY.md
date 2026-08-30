# 11l-PWA — Auslieferung & Abnahme

## Hochladen (FileZilla)

1. Auf `www.thorsten-schmidt.de` im Webroot den Ordner `11l/` anlegen.
2. Aus dem Repo-Ordner `11l/` hochladen:
   `index.html`, `11l.php`, `manifest.webmanifest`,
   `icon-180.png`, `icon-192.png`, `icon-512.png`,
   `.htaccess`, `config.php`, `.htpasswd`
   (NICHT nötig: `config.example.php`, `icon-source.png`, `tests/`, diese DEPLOY.md)
3. `config.php` ist noch mit echten Werten zu füllen, falls nicht schon geschehen
   (BRIDGE_URL + BRIDGE_TOKEN — Werte siehe alte Dashboard-Datei).
4. In `.htaccess` bei `AuthUserFile` den **absoluten Serverpfad** zu
   `11l/.htpasswd` eintragen. Den Pfad zeigt das Hosting-Panel (Dateimanager)
   oder eine kleine Testdatei: `<?php echo __DIR__;` hochladen, aufrufen, Wert
   ablesen, Testdatei wieder löschen.

## Abnahme (nach dem Upload, im Browser / per curl)

- [ ] `https://www.thorsten-schmidt.de/11l/` → Passwortabfrage erscheint
- [ ] `curl -i https://www.thorsten-schmidt.de/11l/11l.php` (OHNE -u) → **HTTP 401** (beweist, dass der Schutz greift)
- [ ] falscher Login → bleibt gesperrt (401)
- [ ] `http://www.thorsten-schmidt.de/11l/` → Basic-Auth-Prompt erscheint SCHON hier,
      erst danach die Umleitung auf `https://` (Apache prüft Auth vor mod_rewrite),
      d.h. der allererste `http://`-Aufruf fragt noch ab; die neue HSTS-Header-Zeile
      schützt jeden weiteren Aufruf
- [ ] mit Login → Dashboard lädt, alle 6 Karten + Charts mit echten Zahlen
- [ ] `https://www.thorsten-schmidt.de/11l/config.php` → zeigt KEINEN Quelltext,
      kein Token (leer / 403)
- [ ] `curl -u BENUTZER:PASS https://www.thorsten-schmidt.de/11l/11l.php` → JSON
- [ ] iPhone: Seite in Safari öffnen, Login speichern (iCloud-Schlüsselbund),
      Teilen → „Zum Home-Bildschirm" → Icon „11l" erscheint
- [ ] App vom Home-Bildschirm starten → Vollbild, Titel „11l", Daten laden
- [ ] iPhone-Layout: kein seitliches Scrollen, alles lesbar
- [ ] Bei TLS-terminierendem Proxy/Load-Balancer vor dem Server: prüfen, dass die HTTPS-Umleitung in .htaccess keine Endlosschleife erzeugt (dann %{HTTPS} ggf. durch %{HTTP:X-Forwarded-Proto} ersetzen)
- [ ] optional: Icon lang drücken → „Face ID anfordern" aktivieren
