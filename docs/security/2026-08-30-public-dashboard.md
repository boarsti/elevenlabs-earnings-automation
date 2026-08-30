# Bedrohungsmodell-Änderung — Dashboard jetzt öffentlich gehostet

**Datum:** 30.08.2026
**Anlass:** Das bisher nur lokale HTML-Dashboard wird als PWA unter
`www.thorsten-schmidt.de/11l/` bereitgestellt, damit es aufs iPhone kommt.

## Was sich ändert

| vorher | nachher |
|---|---|
| Dashboard nur lokal auf dem Mac (`file://` / `localhost`) | über eine öffentliche HTTPS-URL erreichbar |
| Brücken-Token im ausgelieferten `11l/`-HTML | im `11l/`-Deliverable nur noch serverseitig in `11l/config.php` (gitignored) |
| kein Zugriffsschutz nötig | HTTP Basic Auth über den ganzen Ordner, HTTPS erzwungen |

> ⚠️ **Offen (nicht durch dieses Feature behoben):** Dasselbe `ACCESS_TOKEN` steht
> weiterhin im Klartext in drei **committeten, öffentlichen** Repo-Dateien
> (`apps-script/Code.gs`, `html-dashboard/index.html`, `ios-app/.../Config.swift`)
> und die Apps-Script-Web-App ist „für jeden" freigegeben. Damit ist der
> Datenendpunkt der Brücke aktuell **ohne** den `/11l/`-Login erreichbar
> (`curl ".../exec?token=…"`). Der `11l.php`-Proxy + das Login schützen nur die
> `/11l/`-Oberfläche, nicht die Brücke selbst.
> **Erforderlich:** `ACCESS_TOKEN` in den Apps-Script-Skripteigenschaften
> rotieren, neuen Wert **nur** in `11l/config.php`, die drei Altdateien auf
> `PropertiesService` bzw. Platzhalter umstellen. Danach ist das alte Token wertlos
> (History-Purge optional).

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

---

## Nachtrag 30.08.2026 (abends) — Basic Auth → Cookie-Session-Login

**Anlass:** iOS-Web-Apps im Vollbildmodus vergessen die Basic-Auth-Anmeldung bei
jedem Kaltstart → Passwort-Prompt bei jedem App-Start. Außerdem holt iOS das
Home-Screen-Icon in einem Kontext ohne die Basic-Auth-Anmeldung → Icon blieb leer.

**Neu:**

| vorher | nachher |
|---|---|
| HTTP Basic Auth über den ganzen Ordner (`Require valid-user` + `.htpasswd`) | kein Apache-Auth mehr; `.htaccess` erzwingt nur HTTPS + HSTS + sperrt sensible Dateien |
| jede Datei hinter dem Passwort | `index.html`, Icons, `manifest.webmanifest` öffentlich lesbar (kein Geheimnis darin); nur `11l.php` (Daten) ist geschützt |
| Prompt bei jedem Start | `login`-Overlay in der Seite → `auth.php` prüft Passwort (`password_verify` gegen bcrypt-Hash in `config.php`) → signiertes Cookie **90 Tage** |

**Session-Cookie `11l_session`:** Wert `<ablauf>.<hmac_sha256(ablauf, SESSION_SECRET)>`,
stateless, nicht fälschbar ohne `SESSION_SECRET` (32 Zufalls-Byte in `config.php`,
nicht im Git). Flags: `HttpOnly` (kein JS-Zugriff → XSS-fest), `Secure` (nur HTTPS),
`SameSite=Lax` (fremde Seiten können den Datenendpunkt nicht mit dem Cookie
aufrufen), `Path=/11l/`.

**`auth.php`:** nur POST; datei-basierte Brute-Force-Bremse (max. 10 Fehlversuche
pro IP in 10 Min → HTTP 429). `password_verify` ist zeitkonstant, HMAC-Vergleich
über `hash_equals`.

**`guard.php`:** reine Funktionsdefinitionen, von `11l.php` und `auth.php` per
`require_once` eingebunden; prüft beim Laden, dass `SESSION_SECRET` gesetzt und
>= 32 Zeichen ist (sonst HTTP 500, kein fälschbares Cookie); direkter HTTP-Abruf
zusätzlich per `.htaccess` gesperrt.

**CSRF auf `triggerCollector`:** doppelt abgesichert — `SameSite=Lax` (Cookie geht
nicht an fremde `<img>`/`fetch`-Aufrufe) plus der bestehende `Sec-Fetch-Site`-Guard.

**Worst Case bei Passwort- oder Cookie-Leak:** unverändert — Fremdeinsicht in die
Zahlen + Collector auslösbar (verschwendete Actions-Minuten). Session global
widerrufbar durch Neusetzen von `SESSION_SECRET` in `config.php`.

**Weiterhin bewusst nicht umgesetzt:** Passkey/WebAuthn, mehrere Nutzer,
serverseitige Einzel-Session-Verwaltung.
