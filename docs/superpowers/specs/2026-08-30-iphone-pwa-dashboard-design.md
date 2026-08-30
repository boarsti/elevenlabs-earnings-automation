# iPhone-Zugriff aufs Dashboard via gehostete PWA — Design

**Datum:** 30.08.2026
**Status:** abgenommen (Brainstorming), Umsetzung folgt
**Ersetzt:** den nie umgesetzten Teil "iOS-App + Home-Screen-Widget" aus
`2026-08-18-elevenlabs-earnings-automation-design.md`

## Kontext & Ziel

Der Browser-Teil des Projekts läuft: Collector (GitHub Actions), Apps-Script-
Brücke (deployed, feste URL + Token) und das voll entwickelte HTML-Dashboard
(`html-dashboard/index.html`, lokal auf dem Mac gegen die echte Brücke).

Was fehlt: **das Dashboard unterwegs auf dem iPhone.** Die ursprünglich geplante
native SwiftUI-App (`ios-app/`) wurde nie gebaut — das damals installierte Xcode
15.4 war zu alt für das iPhone, und nach der Umstellung auf macOS 26 (Tahoe) wäre
Xcode 26 (~15 GB) plus Signatur-Handling (kostenlose Apple-ID: App läuft nur 7
Tage, dann Neubau; sonst 99 €/Jahr) nötig. Der Nutzer ist kein Entwickler und
will diesen Weg nicht.

**Entscheidung (mit Nutzer abgestimmt):** Das bestehende HTML-Dashboard wird
passwortgeschützt auf `www.thorsten-schmidt.de/11l/` gehostet und responsiv fürs
iPhone angepasst. Auf dem iPhone einmal in Safari öffnen → "Zum Home-Bildschirm"
→ startet als Vollbild-App mit "11l"-Icon. Kein Xcode, keine Apple-Gebühr, keine
7-Tage-Neubauten.

## Ausdrücklich nicht Teil dieses Designs (YAGNI)

- **Native App** (`ios-app/` wird nicht weiterverfolgt, Ordner bleibt als Altstand)
- **App-Icon-Badge** ("Diese Woche" als roter Kreis) — bräuchte Web-Push +
  Service Worker + PHP-Sender + Cronjob, verdoppelt den Umfang; vom Nutzer
  gestrichen
- **Service Worker / Offline-Betrieb** — die PWA lädt bei jedem Öffnen live,
  Internet ist unterwegs ohnehin Voraussetzung
- **Scriptable-Zahlen-Widget** — vom Nutzer gestrichen, "nur PWA"
- **Eigenes Login-System** — HTTP Basic Auth reicht für ein rein privates Tool

## Architektur

```
iPhone (Safari / PWA vom Home-Bildschirm)
        │  HTTPS + Basic Auth (ein Passwort für den ganzen Ordner)
        ▼
www.thorsten-schmidt.de/11l/
  ├── index.html            angepasste Kopie des Dashboards
  │       │  fetch('11l.php?action=…')   ← kein Token mehr im Client
  │       ▼
  ├── 11l.php               Mini-Proxy: hängt Token an, reicht an Google weiter
  │       │  GET  <BRIDGE_URL>?token=<TOKEN>[&action=…]
  │       ▼
  └── (config.php hält BRIDGE_URL + TOKEN serverseitig)
        ▼
Google Apps Script Web App  →  Google Sheet  →  JSON zurück (unverändert durchgereicht)
```

Der Datenfluss dahinter (Collector → Sheet → Brücke) bleibt unangetastet.

## Komponenten

### `11l.php` — Proxy

- Liest `BRIDGE_URL` und `BRIDGE_TOKEN` aus `config.php`.
- Nimmt **nur** den Query-Parameter `action` entgegen und lässt exakt die
  Werte durch, die die Brücke kennt: `` (leer, = Hauptdaten), `voiceEarnings`,
  `triggerCollector`. Alles andere → 400.
- Ruft `BRIDGE_URL . '?token=' . TOKEN . ('&action=' . action wenn gesetzt)`
  serverseitig ab (cURL, Timeout ~15 s).
- Gibt Statuscode und Body 1:1 zurück, `Content-Type: application/json`.
- Bei Timeout/Netzfehler → HTTP 502 + `{"error":"upstream"}`, damit die im
  Dashboard bereits vorhandene Stale-Overlay-/Timeout-Logik greift.
- Kein Logging von Antwortinhalten.

### `config.php` — Geheimwerte

- Definiert `BRIDGE_URL` und `BRIDGE_TOKEN` (Werte aus
  `html-dashboard/index.html:218-219`).
- **Nicht** im Git (`.gitignore`), stattdessen `config.example.php` mit
  Platzhaltern im Repo.
- Zusätzlich per `.htaccess` gegen direkten Abruf gesperrt (Defense-in-Depth;
  als `.php` würde es ohnehin ausgeführt, nicht ausgeliefert).

### `.htaccess` + `.htpasswd` — Zugriffsschutz

- `AuthType Basic`, `AuthName "11l"`, `Require valid-user`, ein Benutzer.
- **HTTPS erzwingen** (RewriteCond `%{HTTPS} off` → 301 auf `https://`).
  Basic Auth ist nur über TLS sicher; `thorsten-schmidt.de` hat bereits ein
  Zertifikat (läuft dort mit Projekt 001).
- `<Files config.php>` / `<Files .htpasswd>` → `Require all denied`.
- `.htpasswd` ist nicht im Git. Der `AuthUserFile`-Pfad muss der **absolute
  Serverpfad** sein — der Nutzer muss ihn aus dem Hosting-Panel / per FTP
  ermitteln (offener Punkt, siehe unten).

### `index.html` — angepasstes Dashboard

Minimaler Diff gegenüber `html-dashboard/index.html`:

1. **Zeile 218-219:** `BRIDGE_URL = "11l.php"`, `BRIDGE_TOKEN = ""`.
   Die vorhandenen Fetch-Aufrufe bauen `${BRIDGE_URL}?token=${BRIDGE_TOKEN}&action=…`
   — ergibt `11l.php?token=&action=…`, der Proxy ignoriert `token` und setzt
   seinen eigenen. Kein Eingriff in den Fetch-Code nötig.
2. **`<head>`-Ergänzungen für die PWA:**
   - `<link rel="manifest" href="manifest.webmanifest">`
   - `<meta name="apple-mobile-web-app-capable" content="yes">`
   - `<meta name="mobile-web-app-capable" content="yes">`
   - `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`
   - `<meta name="apple-mobile-web-app-title" content="11l">`
   - `<link rel="apple-touch-icon" href="icon-180.png">`
   - `<meta name="theme-color" content="#0b1220">`
3. **Responsives Layout** — ein zusätzlicher `<style>`-Block, ausschließlich
   innerhalb `@media (max-width: 640px)`, Desktop-Layout unangetastet:
   - Die drei Karten-`<section>`s stehen schon auf `grid-cols-1 md:grid-cols-3`
     → stapeln auf dem iPhone bereits korrekt. Kein Eingriff.
   - `<header>` (`grid-template-columns: 1fr auto 1fr`, Zeile 230): auf eine
     Spalte umstellen, Kurs-/Wellen-Sparklines darunter oder ausblenden.
   - Charts (`historyChart`, `dailyBarChart`, `voiceLineChart`): Breite 100 %,
     feste, kleinere Höhe; die Voice-Chart-Zeile (Chart + Rangliste
     nebeneinander) auf stapeln umstellen.
   - Tab-Leisten (`.tab-strip-btn` / Browser-Tab-Stil): horizontal scrollbar
     statt umbrechen.
   - Große Kennzahlen: Schriftgröße leicht reduzieren, damit z. B.
     "1.363,55 €" nicht bricht.

### `manifest.webmanifest`

```json
{
  "name": "11l",
  "short_name": "11l",
  "start_url": "./index.html",
  "display": "standalone",
  "background_color": "#0b1220",
  "theme_color": "#0b1220",
  "icons": [
    { "src": "icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "icon-512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

### Icons

Aus `favicon elevenLabs.png` (Nutzer-Datei, das orange/blaue Balken-Logo) die
Größen 180 (apple-touch-icon), 192 und 512 erzeugen. Kein Text "Einnahmen"
irgendwo — Icon-Name überall nur "11l".

## Sicherheit — Änderung am Bedrohungsmodell

**Bisher:** Dashboard nur lokal auf dem Mac, Brücken-Token im lokalen HTML.
**Neu:** Der Ordner `/11l/` ist über eine öffentliche URL erreichbar.

| Neue Angriffsfläche | Absicherung |
|---|---|
| Ordner-URL im Internet auffindbar | HTTP Basic Auth über den ganzen Ordner, HTTPS erzwungen |
| Token im ausgelieferten HTML lesbar | Token entfällt im Client, liegt nur noch serverseitig in `config.php` |
| `config.php` direkt abrufbar | `<Files>`-Sperre + PHP wird ausgeführt statt ausgeliefert |
| `triggerCollector` von außen auslösbar | hinter derselben Basic Auth wie alles andere |

**Schlimmster Fall bei Passwort-Leak:** Fremdzugriff auf die Einnahmen-Zahlen
und Möglichkeit, den Collector auszulösen (verschwendete GitHub-Actions-Minuten).
Kein Datenverlust, keine Konto­übernahme — dasselbe akzeptierte Restrisiko wie
bisher beim Token.

Eigener Kurzeintrag in `docs/security/2026-08-30-public-dashboard.md` bei der
Umsetzung.

## Auslieferung (Nutzer, per FileZilla)

1. Ordner `/11l/` im Webroot von `thorsten-schmidt.de` anlegen.
2. Hochladen: `index.html`, `11l.php`, `config.php` (nach Ausfüllen),
   `.htaccess`, `.htpasswd`, `manifest.webmanifest`, `icon-180/192/512.png`.
3. `config.php`: `BRIDGE_URL` + `BRIDGE_TOKEN` eintragen (Werte liefert Claude
   aus dem bestehenden Dashboard).
4. `.htpasswd`: Benutzername + Passwort wählen; Claude erzeugt den Hash.
5. Absoluten Serverpfad des Ordners ermitteln und in `.htaccess` bei
   `AuthUserFile` eintragen.
6. `https://www.thorsten-schmidt.de/11l/` im Desktop-Browser testen, dann
   iPhone: Safari → Teilen → "Zum Home-Bildschirm".

## Tests

- `curl -u user:pass https://www.thorsten-schmidt.de/11l/11l.php`
  → gleiche JSON wie ein Direktaufruf der Brücke
- `curl -u user:pass '.../11l/11l.php?action=voiceEarnings'` → Voice-JSON
- `.../11l/11l.php?action=blah` → HTTP 400
- Abruf ohne Zugangsdaten → HTTP 401
- Abruf über `http://` → 301 auf `https://`
- `curl https://.../11l/config.php` → kein Quelltext, kein Token
- Desktop-Browser: alle 6 Karten + Charts füllen sich
- iPhone Safari: Layout bricht nichts ab, "Zum Home-Bildschirm" → Vollbild,
  Titel/Icon "11l", Daten laden

## Bekannte, bewusst akzeptierte Grenzen

- **Tailwind Play CDN, Chart.js CDN, Google Fonts** — die PWA braucht Internet
  und lädt diese extern (Tailwind-CDN zeigt eine Dev-Konsolenwarnung). Für ein
  privates Tool akzeptiert; kein Build-Schritt.
- **Basic Auth** ist nur so sicher wie HTTPS (erzwungen) und das gewählte
  Passwort.
- **Kein Offline-Betrieb** — ohne Netz zeigt die PWA nichts.
- iOS-PWA-Fähigkeiten enden hier: kein Badge, keine echten Widgets, keine
  Hintergrund-Aktualisierung. Bewusst außen vor.

## Offene Punkte

- **Absoluter `AuthUserFile`-Pfad** auf dem Hosting — muss der Nutzer aus
  seinem Panel/FTP holen. Fallback, falls das Hosting es unterstützt:
  `AuthUserFile "%{DOCUMENT_ROOT}/11l/.htpasswd"` bzw. serverspezifische
  Variable.
- **Repo-Ordner** für die Deliverables: `11l/` im Repo, mit
  `config.php` und `.htpasswd` in `.gitignore`, `config.example.php` eingecheckt.
- **`README.md` / `CHANGELOG.md`** bei der Umsetzung anpassen; `ios-app/` als
  "nicht weiterverfolgt (30.08.2026)" markieren.
