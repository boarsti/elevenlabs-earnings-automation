# Bedrohungsmodell-Änderung — Dashboard jetzt öffentlich gehostet

**Datum:** 30.08.2026
**Anlass:** Das bisher nur lokale HTML-Dashboard wird als PWA unter
`www.thorsten-schmidt.de/11l/` bereitgestellt, damit es aufs iPhone kommt.

## Was sich ändert

| vorher | nachher |
|---|---|
| Dashboard nur lokal auf dem Mac (`file://` / `localhost`) | über eine öffentliche HTTPS-URL erreichbar |
| Brücken-Token im lokalen HTML | Token nur noch serverseitig in `11l/config.php` (nicht im Git, nicht im ausgelieferten HTML) |
| kein Zugriffsschutz nötig | HTTP Basic Auth über den ganzen Ordner, HTTPS erzwungen |

## Neue Angriffsflächen & Absicherung

1. **Ordner-URL im Internet auffindbar** → Basic Auth (`Require valid-user`),
   HTTPS-Redirect in `.htaccess`. Sicherheit = Stärke des Passworts + TLS.
2. **`11l.php` als neuer Endpunkt** → akzeptiert nur GET und ein `action` aus
   fester Whitelist (`''`, `voiceEarnings`, `triggerCollector`), hängt den Token
   selbst an, liegt hinter derselben Basic Auth.
3. **`config.php` / `.htpasswd` direkt abrufbar** → `<FilesMatch>`-Sperre in
   `.htaccess`; `config.php` ist ohnehin PHP (wird ausgeführt, nicht ausgeliefert).

## Worst Case bei Passwort-Leak

Fremdzugriff auf die Einnahmen-Zahlen und Möglichkeit, den Collector auszulösen
(verschwendete GitHub-Actions-Minuten). Kein Datenverlust, keine Kontoübernahme —
dasselbe akzeptierte Restrisiko, das schon für den Token dokumentiert war
(`2026-08-19-security-audit.md`, Punkt 5).

## Bewusst nicht umgesetzt

Web-Push/Service-Worker/Badge, echtes Face-ID-Login (Passkey). Face-ID-Schutz
läuft über iOS-Bordmittel („Face ID anfordern" auf dem App-Icon).
