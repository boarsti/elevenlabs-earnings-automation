# iPhone-PWA-Dashboard — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Das bestehende HTML-Dashboard passwortgeschützt und iPhone-tauglich auf `www.thorsten-schmidt.de/11l/` bereitstellen, installierbar als Home-Bildschirm-App.

**Architecture:** Eine angepasste Kopie von `html-dashboard/index.html` liegt im neuen Repo-Ordner `11l/` neben einem schlanken PHP-Proxy (`11l.php`), der den Google-Apps-Script-Brücken-Token serverseitig hält. Der Browser/die PWA sprechen nur den Proxy an (gleiche Origin, kein Token im Client). Zugriffsschutz per HTTP Basic Auth über `.htaccess`, HTTPS erzwungen. PWA-Fähigkeit über `manifest.webmanifest` + Apple-Meta-Tags; iPhone-Layout über einen zusätzlichen `@media (max-width: 640px)`-Block.

**Tech Stack:** Statisches HTML + Vanilla JS (Tailwind Play CDN, Chart.js CDN — unverändert), PHP (nur `11l.php`, Standard-`curl`-Extension), Apache `.htaccess`. Kein Build-Schritt, kein npm.

**Spec:** `docs/superpowers/specs/2026-08-30-iphone-pwa-dashboard-design.md`

## Global Constraints

- **Kommunikation im Repo: immer Deutsch** (Chat, Status, Commits-Beschreibungstext). Englisch nur in Code/Terminal-Befehlen.
- **Keine echten Secrets in Git.** `BRIDGE_TOKEN`, das Basic-Auth-Passwort und der `.htpasswd`-Hash kommen NIE in einen committeten File. Vor jedem Commit `git diff --cached` auf Token/Hashes prüfen.
- **Sicherheits-Check bei jeder Änderung** (siehe `CLAUDE.md`): Bei neuen Endpunkten/externen Aufrufen kurz Ziel-Domain, mitgesendete Daten, Worst-Case bei Leak nennen; größere Änderungen als Eintrag in `docs/security/`.
- **Git-Sicherheit** (siehe `CLAUDE.md`): Vor jeder destruktiven Git-Operation `git status` prüfen und Uncommitetes zuerst committen. Es existiert bereits eine **fremde, nicht committete Änderung** in `html-dashboard/index.html` (Bugfix vom 27.08.) — diese Datei NICHT anfassen, NICHT stashen, NICHT zurücksetzen. Nur die neue Kopie unter `11l/` bearbeiten.
- **PWA-Identität heißt „11l"** — `manifest` `name`/`short_name`, `apple-mobile-web-app-title` und der `<title>`-Tag der Kopie = `11l`. Die sichtbare `<h1>` im Dashboard („ElevenLabs Einnahmen") bleibt unverändert.
- Ziel-Domain aller Proxy-Aufrufe: `https://script.google.com/...` (die bestehende Apps-Script-Web-App). Es werden nur ein `token` (serverseitig) und optional ein `action`-Parameter gesendet, keine Nutzerdaten.
- Repo-Ordner der Auslieferung: `11l/`. Server-Zielordner: `/11l/` im Webroot von `thorsten-schmidt.de`.

---

## Datei-Struktur

| Datei | Verantwortung | Im Git? |
|---|---|---|
| `11l/11l.php` | Proxy: Token anhängen, `action` whitelisten, Anfrage an die Brücke weiterreichen, Antwort 1:1 zurückgeben | ja |
| `11l/config.example.php` | Vorlage mit Platzhaltern für `BRIDGE_URL` / `BRIDGE_TOKEN` | ja |
| `11l/config.php` | echte Werte — nur lokal / auf dem Server | **nein** (`.gitignore`) |
| `11l/.htaccess` | Basic Auth, HTTPS-Zwang, `config.php`/`.htpasswd` sperren | ja |
| `11l/.htpasswd` | Benutzer + Passwort-Hash | **nein** (`.gitignore`) |
| `11l/index.html` | Kopie des Dashboards: Proxy-Config, PWA-Head, Mobile-Layout | ja |
| `11l/manifest.webmanifest` | PWA-Manifest (Name „11l", Icons, standalone) | ja |
| `11l/icon-180.png`, `icon-192.png`, `icon-512.png` | App-Icons, aus der ElevenLabs-Favicon-Grafik erzeugt | ja |
| `11l/tests/proxy-smoke.sh` | Curl-Smoke-Test für den Proxy | ja |
| `11l/DEPLOY.md` | FileZilla-Schritte + Abnahme-Checkliste für den Nutzer | ja |
| `.gitignore` | um `11l/config.php` und `11l/.htpasswd` ergänzt | ja |
| `docs/security/2026-08-30-public-dashboard.md` | Bedrohungsmodell-Änderung | ja |
| `README.md`, `CHANGELOG.md`, `ios-app/README.md` | Doku-Abgleich | ja |

---

## Task 1: PHP-Proxy `11l.php` + Konfiguration

**Files:**
- Create: `11l/11l.php`
- Create: `11l/config.example.php`
- Create: `11l/config.php` (lokal, nicht committen)
- Create: `11l/tests/proxy-smoke.sh`
- Modify: `.gitignore` (Zeilen ans Ende anhängen)

**Interfaces:**
- Produces: HTTP-Endpunkt `11l.php`
  - `GET 11l.php` → JSON der Brücken-Hauptdaten (Statuscode + Body 1:1 von der Brücke)
  - `GET 11l.php?action=voiceEarnings` → Voice-Earnings-JSON
  - `GET 11l.php?action=triggerCollector` → Trigger-JSON
  - `GET 11l.php?action=<anderes>` → HTTP 400, Body `{"error":"bad action"}`
  - Upstream-Timeout/Netzfehler → HTTP 502, Body `{"error":"upstream"}`
- Consumes: `config.php`, das die Konstanten `BRIDGE_URL` (String, endet auf `/exec`) und `BRIDGE_TOKEN` (String) definiert.

- [ ] **Step 1: `.gitignore` erweitern**

Ans Ende von `.gitignore` anhängen:

```
# iPhone-PWA (11l/) - echte Secrets, nur auf dem Server
11l/config.php
11l/.htpasswd
```

- [ ] **Step 2: `config.example.php` anlegen**

Datei `11l/config.example.php`:

```php
<?php
// Kopie dieser Datei als config.php anlegen und echte Werte eintragen.
// config.php ist in .gitignore und darf NICHT committet werden.

// Die deployte Apps-Script-Web-App (endet auf /exec).
define('BRIDGE_URL', 'https://script.google.com/macros/s/DEIN_DEPLOYMENT/exec');

// Der ACCESS_TOKEN aus den Apps-Script-Skripteigenschaften.
define('BRIDGE_TOKEN', 'HIER_DAS_ECHTE_TOKEN');
```

- [ ] **Step 3: lokale `config.php` mit echten Werten anlegen**

Die echten Werte stehen im Repo in `html-dashboard/index.html` bei den Konstanten `BRIDGE_URL` (Zeile 218) und `BRIDGE_TOKEN` (Zeile 219). Datei `11l/config.php` (wird durch `.gitignore` ignoriert):

```php
<?php
define('BRIDGE_URL', '<Wert aus html-dashboard/index.html:218>');
define('BRIDGE_TOKEN', '<Wert aus html-dashboard/index.html:219>');
```

Danach prüfen: `git status --porcelain 11l/config.php` gibt **nichts** aus (Datei ist ignoriert).

- [ ] **Step 4: Proxy `11l.php` schreiben**

Datei `11l/11l.php`:

```php
<?php
// Mini-Proxy: hält den Brücken-Token serverseitig, reicht die Anfrage an die
// Google-Apps-Script-Web-App weiter und gibt deren Antwort unverändert zurück.
// Nur GET, nur ein optionaler ?action=-Parameter aus einer festen Whitelist.

require __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$allowedActions = ['', 'voiceEarnings', 'triggerCollector'];
$action = isset($_GET['action']) ? (string) $_GET['action'] : '';

if (!in_array($action, $allowedActions, true)) {
    http_response_code(400);
    echo '{"error":"bad action"}';
    exit;
}

$url = BRIDGE_URL . '?token=' . rawurlencode(BRIDGE_TOKEN);
if ($action !== '') {
    $url .= '&action=' . rawurlencode($action);
}

$ch = curl_init($url);
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => true,   // Apps Script leitet auf googleusercontent.com um
    CURLOPT_MAXREDIRS      => 5,
    CURLOPT_CONNECTTIMEOUT => 10,
    CURLOPT_TIMEOUT        => 15,
]);
$body   = curl_exec($ch);
$status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
$errno  = curl_errno($ch);
curl_close($ch);

if ($errno !== 0 || $body === false || $status === 0) {
    http_response_code(502);
    echo '{"error":"upstream"}';
    exit;
}

http_response_code($status ?: 200);
echo $body;
```

- [ ] **Step 5: Smoke-Test-Skript schreiben**

Datei `11l/tests/proxy-smoke.sh`:

```bash
#!/usr/bin/env bash
# Startet einen lokalen PHP-Server für 11l/ und prüft den Proxy gegen die echte Brücke.
# Voraussetzung: 11l/config.php existiert mit echten Werten.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT=8787
BASE="http://127.0.0.1:${PORT}"

php -S "127.0.0.1:${PORT}" -t "$DIR" >/dev/null 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null || true' EXIT
sleep 1

fail=0

echo "1) Hauptdaten: HTTP 200 + JSON-Objekt"
code=$(curl -s -o /tmp/11l_main.json -w '%{http_code}' "${BASE}/11l.php")
[ "$code" = "200" ] || { echo "  FAIL: Status $code"; fail=1; }
head -c1 /tmp/11l_main.json | grep -q '{' || { echo "  FAIL: kein JSON-Objekt"; fail=1; }

echo "2) action=voiceEarnings: HTTP 200"
code=$(curl -s -o /dev/null -w '%{http_code}' "${BASE}/11l.php?action=voiceEarnings")
[ "$code" = "200" ] || { echo "  FAIL: Status $code"; fail=1; }

echo "3) ungültige action: HTTP 400"
code=$(curl -s -o /dev/null -w '%{http_code}' "${BASE}/11l.php?action=pwnage")
[ "$code" = "400" ] || { echo "  FAIL: Status $code"; fail=1; }

echo "4) Token taucht in der Antwort NICHT auf"
grep -qi "$(php -r 'require "'"$DIR"'/config.php"; echo BRIDGE_TOKEN;')" /tmp/11l_main.json && { echo "  FAIL: Token in Antwort"; fail=1; } || true

[ "$fail" = "0" ] && echo "ALLE OK" || { echo "FEHLER"; exit 1; }
```

`chmod +x 11l/tests/proxy-smoke.sh`.

- [ ] **Step 6: Test ausführen (muss grün sein)**

Run: `bash 11l/tests/proxy-smoke.sh`
Expected: `ALLE OK` (setzt voraus, dass die Brücke erreichbar ist und `config.php` echte Werte hat). Bei „upstream"-Fehlern: `curl -sL "<BRIDGE_URL>?token=<TOKEN>"` direkt prüfen — liegt das Problem bei der Brücke, nicht am Proxy.

- [ ] **Step 7: Sicherheits-Notiz + Commit**

Sicherheits-Check (im Commit-Text festhalten): Neuer Endpunkt `11l.php` ruft `https://script.google.com/...` auf, sendet nur `token` (serverseitig) + optional `action` aus fester Whitelist, keine Nutzerdaten. Worst Case bei Token-Leak über diesen Weg: unverändert wie bisher (Lesen der Zahlen, Collector auslösen = verschwendete Actions-Minuten). Der Endpunkt ist ab Task 2 zusätzlich hinter Basic Auth.

`git diff --cached` prüfen: kein echtes Token, kein `config.php`.

```bash
git add 11l/11l.php 11l/config.example.php 11l/tests/proxy-smoke.sh .gitignore
git commit -m "11l-PWA: PHP-Proxy für die Brücke (Token serverseitig) + Smoke-Test"
```

---

## Task 2: Zugriffsschutz `.htaccess` + `.htpasswd`

**Files:**
- Create: `11l/.htaccess`
- Create: `11l/.htpasswd` (lokal/Server, nicht committen)
- Modify: `11l/config.example.php` (Kommentar zum `AuthUserFile`-Pfad — optional, nur falls hilfreich)

**Interfaces:**
- Produces: Der ganze Ordner `/11l/` verlangt Basic Auth (`Require valid-user`) und ist nur über HTTPS erreichbar. `config.php` und `.htpasswd` sind per Request nicht abrufbar.
- Consumes: nichts aus früheren Tasks.

- [ ] **Step 1: `.htaccess` schreiben**

Datei `11l/.htaccess`:

```apache
# HTTPS erzwingen (Basic Auth nur über TLS sinnvoll)
<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteCond %{HTTPS} off
  RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [R=301,L]
</IfModule>

# Passwortschutz für den ganzen Ordner
AuthType Basic
AuthName "11l"
# WICHTIG: absoluter Serverpfad — beim Deployment eintragen (siehe DEPLOY.md).
AuthUserFile /ABSOLUTER/PFAD/ZU/11l/.htpasswd
Require valid-user

# Sensible Dateien nicht ausliefern
<FilesMatch "^(config\.php|\.htpasswd|config\.example\.php)$">
  Require all denied
</FilesMatch>
```

- [ ] **Step 2: `.htpasswd` erzeugen**

Benutzername + Wunschpasswort vom Nutzer erfragen (nicht raten, nicht ins Repo). Hash erzeugen — eine der Varianten:

```bash
# bevorzugt (bcrypt), wenn Apache-Tools da sind:
htpasswd -nbB "<benutzer>" "<passwort>" > 11l/.htpasswd

# Fallback ohne htpasswd (bcrypt via PHP):
php -r 'echo "<benutzer>:".password_hash("<passwort>", PASSWORD_BCRYPT)."\n";' > 11l/.htpasswd
```

Prüfen: `git status --porcelain 11l/.htpasswd` gibt **nichts** aus.

- [ ] **Step 3: `.htaccess`-Syntax lokal grob prüfen**

Ohne Apache lässt sich Basic Auth lokal nicht voll testen. Minimalprüfung:

Run: `httpd -t -f /dev/null 2>/dev/null || echo "kein lokaler Apache - Syntaxprüfung übersprungen, Test erfolgt nach Upload"`
Expected: entweder „Syntax OK" oder der Hinweis-Text. Kein Abbruch.

Die echte Abnahme (401 ohne Login, 301 http→https, `config.php` nicht ladbar) steht als Checkliste in `DEPLOY.md` (Task 5) und wird nach dem Upload durchgeführt.

- [ ] **Step 4: Commit**

`git diff --cached` prüfen: `.htpasswd` ist NICHT dabei, kein Passwort im `.htaccess`.

```bash
git add 11l/.htaccess
git commit -m "11l-PWA: .htaccess mit Basic Auth + HTTPS-Zwang, sensible Dateien gesperrt"
```

---

## Task 3: `11l/index.html` — Proxy-Anbindung + PWA-Installierbarkeit

**Files:**
- Create: `11l/index.html` (Kopie von `html-dashboard/index.html`, dann bearbeitet)
- Create: `11l/manifest.webmanifest`
- Create: `11l/icon-180.png`, `11l/icon-192.png`, `11l/icon-512.png`
- Create: `11l/icon-source.png` (Zwischendatei, Quelle für die Icons)

**Interfaces:**
- Consumes: `11l.php` aus Task 1.
- Produces: `11l/index.html`, das seine Daten über `11l.php` bezieht und als Home-Bildschirm-App „11l" installierbar ist.

- [ ] **Step 1: Dashboard kopieren**

```bash
cp html-dashboard/index.html 11l/index.html
```

(Die fremde uncommitete Änderung in `html-dashboard/index.html` ist Teil der Kopie — das ist in Ordnung, sie gehört inhaltlich dazu.)

- [ ] **Step 2: Proxy-Config eintragen**

In `11l/index.html` den Konfig-Block (nach `cp` bei ~Zeile 217-220) ändern:

von
```javascript
    const BRIDGE_URL = "https://script.google.com/macros/s/<deployment-id>/exec";  // echte Werte: html-dashboard/index.html:218-219
    const BRIDGE_TOKEN = "<token>";                                                // nicht ins Repo kopieren
```
zu
```javascript
    // iPhone-PWA: Daten laufen über den lokalen Proxy 11l.php (Token serverseitig).
    const BRIDGE_URL = "11l.php";
    const BRIDGE_TOKEN = "";
```

Die vorhandenen Fetch-Aufrufe bauen `${BRIDGE_URL}?token=${BRIDGE_TOKEN}&action=…` → ergibt `11l.php?token=&action=…`; der Proxy ignoriert `token` und setzt seinen eigenen. Kein weiterer JS-Eingriff.

- [ ] **Step 3: Verifizieren, dass keine Google-Direkt-URL übrig ist**

Run: `grep -n "script.google.com" 11l/index.html`
Expected: **keine Ausgabe**.

- [ ] **Step 4: Icons erzeugen**

Die Quellgrafik ist `favicon elevenLabs.png` (vom Nutzer; das orange/blaue Balken-Diagramm-Logo). Falls noch nicht im Repo-Ordner, hierher kopieren:

```bash
cp "<Pfad zur Datei>/favicon elevenLabs.png" 11l/icon-source.png
```

Größen mit macOS-Bordmittel `sips` erzeugen (quadratisch):

```bash
sips -s format png -z 180 180 11l/icon-source.png --out 11l/icon-180.png
sips -s format png -z 192 192 11l/icon-source.png --out 11l/icon-192.png
sips -s format png -z 512 512 11l/icon-source.png --out 11l/icon-512.png
```

Prüfen: `sips -g pixelWidth -g pixelHeight 11l/icon-512.png` → 512 / 512.

- [ ] **Step 5: `manifest.webmanifest` schreiben**

Datei `11l/manifest.webmanifest`:

```json
{
  "name": "11l",
  "short_name": "11l",
  "start_url": "./index.html",
  "scope": "./",
  "display": "standalone",
  "orientation": "portrait",
  "background_color": "#0b1220",
  "theme_color": "#0b1220",
  "icons": [
    { "src": "icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" }
  ]
}
```

- [ ] **Step 6: PWA-Meta-Tags in den `<head>` von `11l/index.html`**

Direkt nach der `<title>`-Zeile einfügen und den `<title>` auf `11l` ändern:

```html
<title>11l</title>
<link rel="manifest" href="manifest.webmanifest" />
<meta name="theme-color" content="#0b1220" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="apple-mobile-web-app-title" content="11l" />
<link rel="apple-touch-icon" href="icon-180.png" />
```

Die vorhandene `<link rel="icon" href="data:image/png;base64,…">`-Zeile bleibt unverändert.

- [ ] **Step 7: Lokal gegen den Proxy prüfen**

```bash
php -S 127.0.0.1:8787 -t 11l/ &
SRV=$!
sleep 1
curl -s -o /dev/null -w 'index:%{http_code} manifest:' http://127.0.0.1:8787/index.html
curl -s -o /dev/null -w '%{http_code} icon:'          http://127.0.0.1:8787/manifest.webmanifest
curl -s -o /dev/null -w '%{http_code}\n'              http://127.0.0.1:8787/icon-192.png
kill $SRV
```
Expected: `index:200 manifest:200 icon:200`.

Dann `http://127.0.0.1:8787/index.html` im Desktop-Browser öffnen: Alle 6 Karten und die Charts füllen sich mit echten Zahlen (Daten kommen jetzt über `11l.php`). In den DevTools → Network: Aufrufe gehen an `11l.php`, nicht an `script.google.com`. Konsole: keine neuen Fehler (die Tailwind-CDN-Produktionswarnung ist bekannt/ok).

- [ ] **Step 8: Commit**

```bash
git add 11l/index.html 11l/manifest.webmanifest 11l/icon-180.png 11l/icon-192.png 11l/icon-512.png 11l/icon-source.png
git commit -m "11l-PWA: Dashboard-Kopie über Proxy, Manifest + Icons, als 11l installierbar"
```

---

## Task 4: `11l/index.html` — iPhone-Layout (`@media max-width: 640px`)

**Files:**
- Modify: `11l/index.html` (ein zusätzlicher `<style>`-Block im `<head>`)

**Interfaces:**
- Consumes: `11l/index.html` aus Task 3.
- Produces: Auf ≤640px Breite stapeln Kopfzeile, Chart-Zeilen und Detail-Tabs sauber; kein horizontales Scrollen der Seite.

- [ ] **Step 1: Ausgangszustand am iPhone-Viewport ansehen**

`php -S 127.0.0.1:8787 -t 11l/ &`, Seite im Desktop-Browser öffnen, DevTools-Geräteleiste auf **390 × 844 (iPhone)** stellen. Notieren, was bricht — erwartbar:
- `<header>` (`grid-template-columns: 1fr auto 1fr`) quetscht Logo + Sparklines nebeneinander
- die Chart-Zeile `.flex.gap-4` (History-Chart + optionaler Tages-Balken) wird zu schmal
- die Voice-Chart-Zeile (Chart + Rangliste nebeneinander)
- die Detail-Tab-Leiste im Browser-Tab-Stil
- die großen Kennzahlen ggf. zu breit

Die drei Kennzahlen-`<section>`s haben bereits `grid-cols-1 md:grid-cols-3` und stapeln korrekt — hier ist nichts zu tun.

- [ ] **Step 2: Mobile-`<style>`-Block einfügen**

Am Ende des `<head>` von `11l/index.html`, nach dem bestehenden `<style>`/Tailwind-Setup:

```html
<style>
/* iPhone-Layout — greift nur schmal, Desktop bleibt unberührt. */
@media (max-width: 640px) {
  /* Kopf: eine Spalte, Reihenfolge Werte -> Titel -> Sparklines */
  header { grid-template-columns: 1fr !important; }
  header > div { justify-self: stretch !important; align-items: flex-start !important; }
  header > div[style*="order:3"] { align-items: flex-start !important; }

  /* Chart-Zeilen stapeln statt nebeneinander */
  section .flex.gap-4 { flex-direction: column !important; height: auto !important; }
  section .flex.gap-4 > div { width: 100% !important; }
  #dailyBarWrap, #voiceChartWrap, #voiceRankWrap { width: 100% !important; }
  #historyChart, #dailyBarChart, #voiceLineChart { max-height: 240px; }

  /* Voice-Chart-Zeile (Chart + Rangliste) untereinander */
  #voiceChartWrap { height: 220px !important; }

  /* Detail-Tab-Leisten: horizontal scrollbar statt umbrechen */
  .tab-strip { flex-wrap: nowrap !important; overflow-x: auto !important; -webkit-overflow-scrolling: touch; }
  .tab-strip-btn { flex: 0 0 auto !important; }

  /* Große Kennzahlen etwas kleiner, damit "1.363,55 €" nicht bricht */
  .card .font-num.text-3xl, .card .text-3xl { font-size: 1.6rem !important; }

  /* Insights-Popover: volle Breite */
  #insightsPopover { width: 92vw !important; right: 0 !important; }
}
</style>
```

> Selektor-Hinweis: Vor dem Einfügen kurz per `grep -n 'tab-strip\|voiceChartWrap\|voiceRankWrap\|dailyBarWrap\|text-3xl' 11l/index.html` die tatsächlichen Klassen-/ID-Namen gegenprüfen und den Block daran anpassen (die HTML-Datei kann sich seit Planerstellung geändert haben). Nur real existierende Selektoren aufnehmen.

- [ ] **Step 3: Am iPhone-Viewport prüfen**

DevTools 390 × 844:
- Seite scrollt **nicht** horizontal (am `<body>` kein Overflow).
- Kopfzeile: Werte, Titel, Sparklines untereinander lesbar.
- Beide Chart-Bereiche full-width, Höhe ok, nichts abgeschnitten.
- Detail-Tabs horizontal wischbar, alle vier erreichbar.
- Alle 6 Kennzahlen-Karten voll lesbar, keine umbrechenden Zahlen.
- 768 × 1024 (iPad) und Desktop-Breite gegenprüfen: **unverändert** wie vorher.

- [ ] **Step 4: Commit**

```bash
git add 11l/index.html
git commit -m "11l-PWA: iPhone-Layout (<=640px) - Kopf, Charts und Detail-Tabs stapeln"
```

---

## Task 5: Doku-Abgleich + Deployment-Anleitung

**Files:**
- Create: `11l/DEPLOY.md`
- Create: `docs/security/2026-08-30-public-dashboard.md`
- Modify: `README.md`
- Modify: `CHANGELOG.md`
- Modify: `ios-app/README.md`

**Interfaces:** keine (nur Doku).

- [ ] **Step 1: `11l/DEPLOY.md` schreiben**

```markdown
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
- [ ] falscher Login → bleibt gesperrt (401)
- [ ] `http://www.thorsten-schmidt.de/11l/` → leitet auf `https://` um
- [ ] mit Login → Dashboard lädt, alle 6 Karten + Charts mit echten Zahlen
- [ ] `https://www.thorsten-schmidt.de/11l/config.php` → zeigt KEINEN Quelltext,
      kein Token (leer / 403)
- [ ] `curl -u BENUTZER:PASS https://www.thorsten-schmidt.de/11l/11l.php` → JSON
- [ ] iPhone: Seite in Safari öffnen, Login speichern (iCloud-Schlüsselbund),
      Teilen → „Zum Home-Bildschirm" → Icon „11l" erscheint
- [ ] App vom Home-Bildschirm starten → Vollbild, Titel „11l", Daten laden
- [ ] iPhone-Layout: kein seitliches Scrollen, alles lesbar
- [ ] optional: Icon lang drücken → „Face ID anfordern" aktivieren
```

- [ ] **Step 2: `docs/security/2026-08-30-public-dashboard.md` schreiben**

```markdown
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
```

- [ ] **Step 3: `README.md` anpassen**

Im Abschnitt „Projektstruktur" die `ios-app/`-Zeile ersetzen bzw. ergänzen:

```markdown
| `ios-app/` | **Nicht weiterverfolgt (30.08.2026).** Ersetzt durch die gehostete PWA (`11l/`) — siehe `docs/superpowers/specs/2026-08-30-iphone-pwa-dashboard-design.md` |
| `11l/` | Gehostetes, passwortgeschütztes Dashboard als iPhone-PWA (`www.thorsten-schmidt.de/11l/`), Proxy hält den Brücken-Token serverseitig |
```

Im Abschnitt „Was du noch tun musst" den Punkt 4 („iOS-App bauen") ersetzen durch:

```markdown
4. **PWA hochladen** → [`11l/DEPLOY.md`](11l/DEPLOY.md)
   (Ordner per FileZilla auf thorsten-schmidt.de, `config.php` + `.htpasswd`
   ausfüllen, Abnahme-Checkliste durchgehen, dann auf dem iPhone „Zum
   Home-Bildschirm")
```

- [ ] **Step 4: `CHANGELOG.md`-Eintrag (oben einfügen)**

```markdown
## 2026-08-30

- **iPhone-Zugriff über gehostete PWA statt nativer App.** Die nie gebaute
  SwiftUI-App (`ios-app/`) wird nicht weiterverfolgt (Xcode 26 + 7-Tage-Signatur
  zu aufwändig für den rein privaten Zweck). Stattdessen: das bestehende
  Dashboard passwortgeschützt unter `www.thorsten-schmidt.de/11l/`, per „Zum
  Home-Bildschirm" als App „11l" installierbar, Face-ID-Schutz über
  iOS-Bordmittel. Neuer PHP-Proxy `11l.php` hält den Brücken-Token serverseitig
  (nicht mehr im ausgelieferten HTML). Zusätzliches `@media (max-width:640px)`-
  Layout fürs iPhone; Desktop-Ansicht unverändert. Design:
  `docs/superpowers/specs/2026-08-30-iphone-pwa-dashboard-design.md`,
  Sicherheit: `docs/security/2026-08-30-public-dashboard.md`.
```

- [ ] **Step 5: `ios-app/README.md` — Hinweis oben einfügen**

```markdown
> **Hinweis (30.08.2026): Dieser Ordner wird nicht weiterverfolgt.**
> Der iPhone-Zugriff läuft jetzt über die gehostete PWA in `../11l/`
> (siehe `../docs/superpowers/specs/2026-08-30-iphone-pwa-dashboard-design.md`).
> Der Swift-Code bleibt nur als Referenz liegen.

```

- [ ] **Step 6: Commit**

```bash
git add 11l/DEPLOY.md docs/security/2026-08-30-public-dashboard.md README.md CHANGELOG.md ios-app/README.md
git commit -m "11l-PWA: Deployment-Anleitung, Security-Doku, README/CHANGELOG-Abgleich"
```

---

## Self-Review (vom Planautor durchgeführt)

**Spec-Abdeckung:**
- Ordner `/11l/`, Basic Auth, HTTPS-Zwang → Task 2 ✓
- `11l.php` Proxy, `action`-Whitelist, Token serverseitig, Timeout→502 → Task 1 ✓
- `config.php` nicht in Git, `config.example.php` schon → Task 1 ✓
- `index.html`: BRIDGE_URL/TOKEN-Umstellung, PWA-Head, Manifest, Icons → Task 3 ✓
- Responsive `@media (max-width:640px)` (Kopf, Charts, Tabs) → Task 4 ✓
- Bedrohungsmodell-Doku → Task 5 ✓
- README/CHANGELOG/ios-app-Markierung → Task 5 ✓
- Tests (curl gegen Proxy, 400 bei falscher action, Token nicht in Antwort, Abnahme nach Upload) → Task 1 Step 5-6, Task 5 DEPLOY.md ✓
- YAGNI: kein Service Worker, kein Badge, kein Widget, kein Login-System → nirgends eingeplant ✓

**Platzhalter-Scan:** keine TBD/TODO; alle Code-Blöcke vollständig; „<Wert aus …:218>" verweist auf eine konkrete, im Repo vorhandene Zeile (Token darf nicht in den Plan, der committet wird).

**Typ-/Namens-Konsistenz:** Endpunkt durchgehend `11l.php`; Konstanten durchgehend `BRIDGE_URL` / `BRIDGE_TOKEN`; `action`-Whitelist in Proxy (Task 1) und Security-Doku (Task 5) identisch (`''`, `voiceEarnings`, `triggerCollector`); Icon-Dateinamen in Manifest (Task 3 Step 5), Head (Step 6) und DEPLOY.md (Task 5) identisch.

**Offener Punkt an den Ausführenden:** In Task 2 Step 2 und Task 3 Step 4 werden echte Zugangsdaten bzw. eine Nutzer-Datei gebraucht — der Ausführende muss den Nutzer danach fragen, nicht raten.
