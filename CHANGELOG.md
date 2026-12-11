# Changelog

Chronologische Übersicht aller nennenswerten Änderungen an Dashboard, iOS-App,
Datenbrücke (Code.gs) und Collector. Neueste Einträge oben. Jeder Eintrag verlinkt
auf den zugehörigen Commit für Details.

Dieses Projekt ist rein privat genutzt (kein öffentliches Hosting), daher kein
formeller "Keep a Changelog"-Standard nötig — einfache, lesbare Liste reicht.

## 2026-09-19: Neuer STRATO-Cron als Sicherheitsnetz gegen GitHub-Schedule-Lücken

- **Symptom (Nutzer, 13.09.):** „warum wurden heute über Tag nur sehr wenige
  Datenpunkte abgerufen?" - Intraday-Punkte/Tag brachen ab 11.09. nachmittags von
  ~80-99 auf 60, dann 12, dann 10 ein.
- **Diagnose:** Kein Bug im Collector - alle 100 zuletzt geprüften GitHub-Actions-
  Läufe von `collect.yml` waren „success". Der `schedule`-Trigger (eigentlich alle
  15 Min.) wurde seit dem 11.09. wiederholt für 2-3 Stunden am Stück
  übersprungen/verzögert - eine von GitHub selbst dokumentierte Drosselung sehr
  häufiger Schedule-Workflows bei hoher Plattformlast (bereits am 18.08. einmal in
  kleinerem Ausmaß beobachtet, siehe Kommentar in `collect.yml`). Manuelle
  `workflow_dispatch`-Läufe (Dashboard-Button „Daten jetzt neu laden") feuerten
  dagegen im Log immer sofort.
- **Fix/Ergänzung:** neues Skript `11l/collector-cron.php`, stündlich per
  STRATO-Cron aufgerufen (`php <pfad>/collector-cron.php`, gleiche
  CLI-Vertrauens-Konvention wie `push-cron.php`) - ruft denselben
  `triggerCollector`-Endpunkt auf wie der Dashboard-Button. Ergänzt den
  GitHub-Cron (ersetzt ihn nicht, STRATO kann hier nur stündlich statt alle
  15 Min.), garantiert aber einen Boden von min. 24 zusätzlichen Läufen/Tag.
  Sicherheits-Details: `docs/security/2026-09-19-collector-cron.md`.
- Keine Auswirkung auf Tages-/Wochensummen (die kommen aus echten Ablesungen,
  unabhängig von der Intraday-Dichte) - nur die Stundenverlauf-Kurve wird gröber,
  wenn GitHub drosselt.

## 2026-09-10: Wochenerlöse-Balken: Leerbalken durch doppelten Wochenanker (Fix)

- **Symptom (Nutzer, KW-Ansicht):** Im Balkendiagramm „Wochenerlöse (letzte
  12 Wochen)" stand rechts ein leerer **„0 $"-Balken** (als „KW36" beschriftet),
  daneben der korrekte laufende Balken mit Prognose. Bekannter, bisher nur
  aufgeschobener Fehler (Notiz vom 03.09.).
- **Ursache:** `buildWeeklyBars` bezieht Wochenanker aus zwei Quellen und
  vereinigt sie stur: dem `isWeekAnchor`-Flag (echter Zähler-Reset, 02.09.:
  528 $ → 49 $) **und** `weekly[].weekStart` von ElevenLabs (gemeldeter Rollover,
  03.09. 09:13). Für die aktuelle Woche lagen beide **einen Tag auseinander** →
  ein 1-Tages-Segment (02.09., `tagesumsatzUsd` = 0 am Rollover-Tag) wurde als
  eigener „0 $"-Balken gezeichnet, der Rest der Woche als zweiter „KW36"-Balken.
  Ältere Wochen waren nicht betroffen, weil dort beide Quellen denselben Tag
  nennen (oder nur eine Quelle existiert).
- **Fix (`11l/index.html`):** `buildWeeklyBars` bekommt dieselbe
  `snapToRealReset()`-Logik wie `buildWeekCompare` - jeder Anker wird auf den
  nächstgelegenen echten Zähler-Abfall (`usd < Vortag`, Fenster -1..+2 Tage)
  geschnappt, danach werden identische Anker-Indizes entdupliziert. Nebeneffekt:
  einige ältere Balken verschieben sich minimal, weil ihr Anker jetzt exakt auf
  dem realen Reset sitzt statt auf dem gemeldeten Datum - dieselbe Korrektur, die
  das linke Kurvendiagramm längst anwendet (beide Diagramme sind jetzt konsistent).
- **Verifiziert** mit `11l/tests/chart-render.js` (neuer Abschnitt „Wochenerlöse-
  Balken: doppelter Anker"): Fixture mit gezieltem 1-Tag-Versatz zwischen
  `isWeekAnchor` und `weekly[].weekStart`, geprüft dass `buildWeeklyBars` weder
  Null-Balken noch doppelte KW-Labels liefert. Ohne den Fix schlägt der Test fehl
  (12 Balken → 0/270/0/270…, KW-Labels doppelt); zusätzlich gegen die echten
  Bridge-Daten geprüft (`values` ohne Null, `labels` eindeutig).
- Offen/zur Klärung: Der laufende Balken heißt „KW36" (ISO-Woche seines
  Starttags 02.09.), der `Woche`-Tab-Knopf zeigt dagegen „KW37"
  (ISO-Woche von heute). Vorbestehende Namenskonvention, kein Teil dieses Fixes.
- Kein Sicherheits- oder Datenfluss-Effekt (reine Client-Darstellung).

## 2026-09-09: Wochenverlauf: Live-Punkt fehlte am Rahmenende (Fix)

- **Symptom (Nutzer, KW37):** Um 23:08 endete die orange „Diese Woche"-Kurve am
  Morgen-Anker vom 09.09. (09:13 Ablesezeit) statt bei „jetzt". Die Fortführung
  der Linie zum Live-Punkt fehlte.
- **Ursache:** Der zusätzliche Live-Punkt wurde nur gesetzt, solange der letzte
  Tages-Anker **nicht** im äußersten Slot des Rahmens sitzt
  (`lastRealIdx < len-1`). Genau am Ende eines Wochenzyklus (Tag 8, aktueller Tag
  ganz rechts) fiel diese Bedingung weg. Trat nur an den letzten 1-2 Tagen jeder
  Abrechnungswoche auf, deshalb „plötzlich".
- **Fix (`11l/index.html`):** Bedingung auf `lastRealIdx >= 0` reduziert. Neue
  Variable `weeklyAxisMax` zieht die numerische x-Achse so weit nach rechts, dass
  ein Live-Punkt jenseits des letzten Tageslabels sichtbar bleibt statt am Rand
  abgeschnitten zu werden. Tooltip-Titel klemmt für Live-Punkte nach Mitternacht
  (x ≥ `labels.length`, Rollover noch offen) auf das letzte bekannte Tageslabel.
- **Verifiziert** mit `11l/tests/chart-render.js` (neuer Abschnitt „Wochenverlauf-
  Live-Punkt am Rahmenende"): Fixture mit Anker heute-7, headless gerendert,
  prüft dass „Diese Woche" einen Punkt rechts vom letzten Anker mit Nachkomma-
  Anteil ≈ aktuelle Uhrzeit/24 hat und die x-Achse bis dorthin reicht.
- Kein Sicherheits- oder Datenfluss-Effekt (reine Client-Darstellung, keine neuen
  Endpunkte/Tokens/API-Aufrufe).

## 2026-09-03 — Verlauf Monat + KW: durch die Historie scrollen (getestet)

- Nach dem Perioden-Wechsel zeigte das linke Kurvendiagramm im „Monat"- und
  „KW"-Tab nur die fast leere neue Periode ohne Kontext. Jetzt: eigene Pfeilzeile
  **`◂  28.7. – 27.8.  ▸`** direkt über der Kurve.
- **Getrennt** von den Balkendiagramm-Pfeilen (eigener `curveOffset`). Bei
  `curveOffset 0` alles wie bisher (September-Kurve mit Vormonat/Vorjahr bzw.
  KW-Kurve mit Vorwoche + Live-Punkt). Ab dem ersten `◂`-Klick wird die Kurve zu
  einem **gleitenden Tages-Fenster** über `history.daily`, das pro Klick um
  **1 Woche** zurückrutscht (Monat: 31-Tage-Fenster, KW: 8-Tage-Fenster). `▸`
  wieder vor; `◂` verschwindet am Anfang der Historie.
- Im gescrollten Zustand nur die Hauptkurve + graue „vor 1 Jahr (gleicher
  Zeitraum)"-Linie; die blaue Vorperiode-Linie entfällt (für ein frei gewähltes
  Fenster sinnlos). KW nutzt dann die einfache Kategorie-Achse (kein
  Wochenanker/Live-Punkt). Label = Datumsbereich.
- Neue Funktion `buildDailyWindowCompare(daily, weeksBack, windowDays)`;
  `buildMonthCompare` wieder ohne Offset-Parameter. Tab-Wechsel setzt zurück.
  **Nur Desktop.** Pfeilzeile als Geschwister VOR dem Chart-Flexcontainer (der
  1. Anlauf, revertet in `ec2d9cb`, hatte da einen Layout- + einen Scope-Fehler).
- **Verifiziert** mit `11l/tests/chart-render.js` – lädt die echte `index.html`
  headless (Playwright/Chromium) mit synthetischen Daten, prüft beide Tabs +
  Schrittweite (7 Tage) + Historien-Grenze + „zurück zur Normalansicht" +
  Tab-Reset + Mobil-Ausblendung; Tag/Jahr/Gesamt regressionsgeprüft, null
  Konsolenfehler.

## 2026-09-02 (Nachtrag 7) — Badge-Push: eigener schneller Endpunkt `badge.php`

- **Symptom:** Push kam auf dem iPhone an (Banner 22:13), aber „Neue Zahlen
  verfügbar" statt „Diese KW: … €" → der Service Worker hat den Wert **nicht**
  bekommen → `setAppBadge` lief nie → Badge blieb stundenlang stehen.
- **Ursache:** `sw.js` holte die Zahl über `11l.php` → Google Apps Script
  (Redirect-Kette/Kaltstart, 2–5 s+). iOS gibt dem SW-Push-Handler nur ein sehr
  kurzes Netz-Zeitfenster → Timeout → generische Mitteilung, kein Badge.
- **Fix:** neuer Mini-Endpunkt **`11l/badge.php`** – liest nur den zuletzt vom
  Cron ermittelten Wochen-EUR-Wert aus `.subs/_state.json` (reiner Dateizugriff,
  < 100 ms), hinter demselben Session-Cookie wie `11l.php`. `sw.js` v5 holt die
  Zahl von dort. `push-cron.php` schreibt den Wert jetzt **vor** dem Versand in
  `_state.json`.
- Sicherheit: kein neues Secret, kein Apps-Script-/Extern-Aufruf, keine
  Seiteneffekte; liefert nur eine Zahl, die ohnehin schon über `11l.php` hinter
  demselben Login sichtbar ist. Bedrohungsmodell unverändert.

## 2026-09-02 (Nachtrag 6) — Feld2-Kopf: „Diese Woche" mittig, „bis jetzt ca." raus

- Desktop: Überschrift „Diese Woche" jetzt **mittig über der Zahl** (statt
  linksbündig). Die Überschrift „bis jetzt ca." über der Pille **entfällt** –
  die Pille steht allein rechts, unten bündig mit der $-Zahl.

## 2026-09-02 (Nachtrag 5) — Desktop: Kennzahl-Schrift + Pille-Blau

- **Große Kennzahlen der oberen 3 Felder** (`#sinceYesterday`, `#thisWeekUsd`,
  `#thisWeekEurEstimate`, `#avgDaily`) laufen jetzt in fetter System-Sans statt
  der breiten Monospace – besser lesbar und platzsparender. Nur Desktop (die
  Elemente stehen ausschließlich in `section.grid`).
- **Pille-Zahl** von `#0b0f2b` (wirkte schwarz) auf **`#182055`** – das Blau des
  Kachel-Hintergrunds im Dark Mode. Kontrast auf Orange ~6:1.

## 2026-09-02 (Nachtrag 4) — Feld2 „Diese Woche": zweispaltiger Kopf

- Kopf von Feld2 jetzt zweispaltig – **Desktop und Mobile** gleich aufgebaut:
  links kleine Überschrift „Diese Woche" / „Diese KW" + darunter die große
  `#thisWeekUsd`-$-Zahl (linksbündig), rechts kleine Überschrift „bis jetzt ca."
  / „bis jetzt" + darunter die gleich große EUR-Pille (`#thisWeekEurEstimate`,
  rechtsbündig). Die bisherige Listenzeile „bis jetzt ca." entfällt.
- Desktop: an ihrer alten (ersten) Stelle bleibt eine unsichtbare Platzhalter-
  zeile, damit „aktuell gesamt" & Co. weiter waagerecht mit Feld1/Feld3 fluchten.
  Kopfzahlen per `clamp()` skaliert (+ Deckel bei schmalen 3-Spalten-Breiten),
  damit $-Zahl + Pille nie umbrechen.
- Mobile: neuer `#mcards .mcB-head`-Block ersetzt die ersten zwei `.mc-r`-Zeilen
  der Kachel; Rest der Kachel unverändert.
- Nur `#cardWeek`- und `#mcards`-Markup + CSS. Keine JS-/Berechnungsänderung,
  IDs/Klassen für `syncMcards()` bleiben.

## 2026-09-02 (Nachtrag 3) — EUR-Schätzwert als orange Pille im Dashboard

- Der Wochen-EUR-Schätzwert „bis jetzt ca." (`#thisWeekEurEstimate`) wird auf der
  Webseite jetzt als **orange Pille mit dunkelblauer Zahl** gezeigt – bewusst im
  Look des roten iPhone-Home-Screen-Badges, damit man den Wert auf beiden Wegen
  sofort wiedererkennt. Echter Wert mit Cent, kein Runden.
- Desktop: kompakt (`text-xs`), inline in der Zeile → Zeilen-/Kachelhöhe
  unverändert. Mobile (`#mcards .mcB-bisjetzt`): so groß wie die „Diese KW"-Zahl
  direkt darüber (`.mc-r.big`). Ohne Wechselkurs (Anzeige „—") schlicht grau,
  ohne Pille.
- Farbe: `#0b0f2b` auf `#FF8A1F` (Weiß hob sich zu schwach ab). Nur Anzeige, kein
  neuer Datenfluss.

## 2026-09-02 (Nachtrag 2) — `Urgency: high` — DAS war der fehlende Baustein

- Nach allen anderen Fixes nahm Apple die Pushes an (`gesendet: 1`), das iPhone
  (iOS 26.6) verarbeitete sie trotzdem nicht — kein Banner, Badge eingefroren.
- Ursache: `push-cron.php` sendete `Urgency: normal`. **iOS weckt den Service
  Worker einer nicht im Vordergrund laufenden PWA für `normal`/`low` nicht.**
  Umgestellt auf `Urgency: high`; zusätzlich `TTL: 120` → `86400` (ein von iOS
  verzögerter/gedrosselter Push lief sonst ab, bevor er zugestellt wurde).
- Ergebnis: Badge sprang erstmals im Hintergrund um (~2 Min Verzögerung — iOS
  bündelt Web-Push, das wird nie sekundengenau, „zieht über den Tag nach").

## 2026-09-02 (Nachtrag) — Cron-Aufruf: `php /pfad` statt URL

- Der STRATO-Cron ist ein **Shell-Kommando**, keine URL: eine reingeschriebene
  `https://…`-Zeile scheiterte mit `/bin/sh: … No such file or directory`, ein
  `php /pfad/push-cron.php` lief zwar, aber in der CGI-SAPI → die alte
  `$viaHttp`-Abfrage verlangte trotzdem `?key=` → `403 verboten`.
- **`push-cron.php`:** `$viaHttp` ist jetzt nur noch dann wahr, wenn ein echter
  externer Remote-Peer dranhängt (`REMOTE_ADDR` gesetzt, nicht localhost, nicht
  der Server selbst). STRATOs `php /pfad`-Cron gilt damit wie ein CLI-Lauf als
  vertrauenswürdig und braucht **keinen Key**. Ein Browser-/curl-Aufruf aus dem
  Netz braucht ihn weiter.
- Cron-Kommando im STRATO-Panel: `php <absoluter-pfad>/11l/push-cron.php`
  (ohne `?key=`). Der `CRON_KEY` muss damit **nicht** in die Cron-Konfig.

## 2026-09-02 — Badge-Push abgehärtet (iOS stellte nicht mehr zu)

- **`sw.js` v4: Mitteilung wird auf jeden Push garantiert angezeigt.** Bisher
  holte der Service Worker erst `11l.php` (Fetch ganz ohne Timeout) und zeigte
  *danach* die Mitteilung. Hing/scheiterte dieser Fetch im SW-Kontext, kam gar
  keine Mitteilung — iOS wertet das als „stillen Push" und kappt nach wenigen
  Malen die Push-Zustellung für die ganze PWA (Symptom: Badge blieb stundenlang
  auf altem Wert, obwohl `push-cron.php` erfolgreich sendete). Neu: `11l.php`
  nur noch mit 8-s-`AbortController`, die Mitteilung wartet höchstens 4 s auf
  die Zahl (`Promise.race`) und wird dann in jedem Fall gezeigt — mit echter
  Zahl, wenn rechtzeitig da, sonst generisch. `setAppBadge` nur best-effort.
- **`index.html`: `reg.update()` bei jedem App-Start** — zieht eine neue `sw.js`
  zeitnah nach, statt auf iOS' trägen 24-h-Check zu warten.
- Sicherheit: unverändertes Bedrohungsmodell. Kein neuer Endpunkt/Token/externer
  Aufruf; der SW-Fetch geht weiterhin nur same-origin an `11l.php` hinter dem
  Session-Cookie, jetzt zusätzlich zeitlich begrenzt.

## 2026-08-30 (abends) — Mobile-Überarbeitung + Cookie-Login

- **Cookie-Session-Login statt HTTP Basic Auth.** iOS-Web-Apps im Vollbild
  vergessen die Basic-Auth-Anmeldung bei jedem Start (Prompt bei jedem Öffnen)
  und holen das Home-Screen-Icon ohne Anmeldung (Icon blieb leer). Neu: ein
  `login`-Overlay in der Seite, `auth.php` prüft das Passwort (bcrypt-Hash in
  `config.php`) und setzt ein signiertes Cookie (90 Tage, HttpOnly/Secure/
  SameSite=Lax). `guard.php` schützt nur noch `11l.php` (Daten); `index.html`,
  Icons und Manifest sind öffentlich. `.htaccess` reduziert auf HTTPS-Zwang +
  HSTS + Datei-Sperren, kein `AuthUserFile`/`.htpasswd` mehr. Details:
  `docs/security/2026-08-30-public-dashboard.md` (Nachtrag).
- **iPhone-Layout neu geschrieben.** Kopfzeile auf dem Handy = eine kompakte
  Zeile (abgelesen · Startwert · letzter Datenpunkt · USD/EUR-Kurs); Logo,
  Titel und Sparklines ausgeblendet (löst das nicht schließbare ⓘ-Popover).
  6 Wertekacheln als 2×3-Raster, Hauptzahl groß, Infos klein. Verlauf: auf dem
  Handy das vorhandene Balkendiagramm groß, Liniendiagramm nur für Tag/Jahr/
  Gesamt (kompakt). Neuer Querformat-Block: Charts nutzen im Landscape mehr
  Höhe. `manifest.webmanifest` `orientation` → `any`.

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

## 2026-08-26

- **Datenqualitäts-Korrektur: VoiceEarningsDaily vor dem 26.07.2026 nur Wochen- statt
  Tagesgranularität**. Anlass: auffällige "April-Spitzen" bei Alexanders
  Character-Nutzung (2025 und 2026) sollten auf einen konkreten Tag zurückgeführt
  werden - stattdessen ergab die Analyse der Rohdaten, dass jede Stimme in diesem
  Sheet bis 25.07.2026 nur EINE Zeile pro Woche hat (immer donnerstags, exakter
  7-Tage-Abstand), erst ab 26.07.2026 (Start des täglichen "30d"-Collector-Laufs)
  liegen echte Tagesdaten vor. Die zuvor im Code dokumentierte gegenteilige
  Verifizierung ("CSV-Export liefert bei 'Last 3 years' trotzdem Tagesdaten") war
  falsch - korrigiert in `collector/src/voiceEarningsReader.js`. Auswirkung: jede
  Auswertung, die einen einzelnen Tag vor dem 26.07.2026 isolieren will, ist für
  diesen Zeitraum nicht möglich; Monats-/Wochenvergleiche bleiben gültig (gleiche
  Granularität durchgängig). Die April-Häufung selbst (Alexander 2025: 30,1→73,3 Mio
  Zeichen März→April; 2026: 70,0→108,1 Mio) ist real, ihre genaue Ursache aber ohne
  ElevenLabs-Marketplace-Detaildaten nicht abschließend bestimmbar - das stark
  schwankende Zeichen/Dollar-Verhältnis in den Spitzenwochen (bis Faktor 10) deutet
  auf Nutzung über ein günstigeres/schnelleres TTS-Modell statt auf mehr zahlende
  Kunden hin.
- **Details-Karte neu als Browser-Tabs**: "Alle Auszahlungen" (Ein-/Ausklapp-Feld
  mit internen Sub-Tabs) und die separate, immer sichtbare Ferienradar-Zeile
  zusammengelegt zu EINER immer sichtbaren Karte mit vier gleichrangigen
  Registerlaschen im Browser-Tab-Stil: Ferienradar (Default), Auszahlungen,
  Nutzungsdaten, News - ohne Emojis in den Tab-Labels.
- **Nutzungsdaten-Tab (vorher "Stimmen")**: USD-Spalte entfernt - Datenabgleich
  ergab, dass ElevenLabs' "Total Earnings" sich nicht verlässlich in echte
  EUR-Auszahlungen umrechnen lässt (impliziter Kurs schwankte zwischen 0,43 und
  1,28). Ersetzt durch % Anteil am Gesamtvolumen. Neue Jahres-/Gesamt-Ansicht mit
  Liniendiagramm (Chart links 2/3, Rangliste rechts 1/3), 5 Stimmen in fester
  Reihenfolge und festen Designfarben (Alexander orange, Marcus blau, David grau,
  Adrian/Martin gepunktet in derselben Farbe wie Alexander/Marcus). Ø Characters/
  Tag+Monat jetzt scope-abhängig (Monat/Jahr/Gesamt) statt einer statischen
  All-Time-Zahl. "Unknown voice" (verifiziert: eine 2025 gelöschte Test-Stimme)
  aus der Übersicht entfernt. Tabelle zeigt jetzt immer alle 5 Namen, auch ganz
  ohne Daten (kein Zusammenklappen mehr beim Tab-Wechsel oder bei Monaten ohne
  Daten).
- **Neuer separater Voice-Earnings-Collector** (`collectVoiceEarnings.js`,
  eigener taeglicher Workflow 22:15 UTC+Backfill-Modus für die komplette
  Kontohistorie seit 30.01.2025) speist diesen Tab.
- **Kurs-Sparkline** im Header (USD/EUR, letzte 10 Tage, immer blau, mit
  Trendpfeil+aktuellem Kurswert) - Code.gs liefert dafür jetzt den täglichen
  FX-Kurs mit in der Tages-Historie.
- **Fix: Trendfarbe in Feld4-6 war vertauscht** (Dashboard UND iOS-App) - der
  Vergleichswert (Vorwoche/Vormonat/Vorjahr) wurde faelschlich eingefaerbt, der
  aktuelle Wert blieb neutral. Jetzt umgekehrt: aktueller Wert orange/blau je nach
  Trend, Vergleichswert immer weiss.
- **Ferienradar**: Schuljahr 2027/28 ergänzt (KMK-Primärquelle FER2027_28.pdf),
  2028/29 bereits als nächster Schritt identifiziert (KMK-Quelle verifiziert,
  noch nicht eingepflegt).
- Feinschliff: Feld4-6-Summen font-medium statt font-semibold (Lesbarkeit),
  einheitliche größere Pfeil-Navigation (Balkendiagramm + Monatsnavigation).

## 2026-08-21

- **App-Sync (Tagesabschluss)**: iOS-App zieht mit dem HTML-Dashboard gleich -
  Feld2-Zeilenreihenfolge (bis jetzt ca./aktuell gesamt/Vorwoche gleicher
  Zeitraum/Startwert/Prognose/Rekord Woche ganz unten), Feld3 "Ø/Tag letzte 3
  Monate"/"Ø/Tag 12 Monate" mit Trend-Prozent. Sicherheits-Audit ergänzt
  (`docs/security/2026-08-19-security-audit.md`): keine neuen Secrets/Endpunkte
  heute, öffentliches Repo war stark veraltet und wurde synchronisiert (dadurch
  ist der aktuell gültige `ACCESS_TOKEN` jetzt auch dort sichtbar - unverändert
  akzeptiertes Risiko wie beim Rotations-Audit vom 19.08.).

- **Feld3: "Ø/Tag letzte 3 Monate" + "Ø/Tag 12 Monate"** ergänzt, je mit +/-%-Trend
  ggü. dem aktuellen Wochendurchschnitt (Nutzer-Anforderung). Ersetzen die
  bisherigen Platzhalterzeilen.
- **Trend-Farbschema "heiß/kalt" (Orange=Anstieg, Blau=Rückgang) wieder fest
  verankert, überall**: Nutzer-Anforderung "Ein Anstieg ist heiss = orange, ein
  Abstieg ist blau = kalt. Bitte im Design fest verankern!!" - die vorherige
  Zwischenversion (Grün/Amber-Deep, siehe vorheriger Eintrag) war ein
  Missverständnis und wurde wieder zurückgesetzt, in Dashboard UND iOS-App
  (Header-Sparkline, DeltaPill, Feld4-6-Pillen, Tabellenzeilen) konsistent.

- **Feld2-Zeilenreihenfolge**: "bis jetzt ca." + "aktuell gesamt" nach oben,
  "Vorwoche gleicher Zeitraum" an 3. Stelle, "Rekord Woche" ganz unten
  (Nutzer-Anforderung).

- **"Wochenerlöse (letzte 12 Wochen)"-Balken jetzt abrechnungswochen- statt
  kalenderwochen-basiert**: Nutzer-Frage "stimmen die Werte? in dieser Woche 180$" -
  Antwort war nein: der letzte Balken zeigte 179,95 $ statt der korrekten 138,95 $ aus
  Feld2, weil `buildWeeklyBars()` nach Kalenderwoche (Mo-So) gruppierte statt nach der
  echten Abrechnungswoche (11:59-Rollover) - der Montag vor dem Rollover gehörte noch
  zur ALTEN Woche, wurde aber der neuen Kalenderwoche zugerechnet. Gruppierung jetzt
  wie in `buildWeekCompare()` anhand der echten Wochenanker (isWeekAnchor-Flag +
  WeeklyHistory-Zeitstempel als Fallback für ältere Wochen). Letzter Balken zeigt jetzt
  korrekt 139 $, deckungsgleich mit Feld2.

- **Trend-Farbschema vereinheitlicht: Grün = Anstieg, Amber-Deep = Rückgang,
  überall**: Nutzer-Feedback "die Welle im Header ist bei Negativtrend blau und
  bei Aufwärtstrend orange, das ist falsch" - `TREND_UP_COLOR`/`TREND_DOWN_COLOR`
  (Dashboard) und `trendColor()` (iOS) nutzten bisher ein "heiß/kalt"-Schema
  (Orange=Anstieg, Blau=Rückgang), das mit dem separaten Grün/Amber-Deep-Schema
  des Header-Sparkline-Pfeils inkonsistent war. Jetzt einheitlich Grün/Amber-Deep
  überall (Feld4-6-Pillen, Tabellenzeilen, Header-Sparkline). Die eine Stelle, die
  die alte Amber-Farbe als reine Hervorhebung (nicht als Trend) nutzte ("bis jetzt
  ca."-Zeile in Feld2), bekam einen eigenen Farbwert, damit sie nicht fälschlich
  grün wird.
- **Y-Achsen ohne Nachkommastellen**: Nutzer-Feedback "die Kommas und Kommastellen
  in der y-Achse löschen, das nimmt zu viel Platz weg" - neue `fmtUsdAxis()`/
  `fmtEurAxis()` runden auf ganze Zahlen, die großen Kartenwerte behalten weiterhin
  2 Nachkommastellen.
- **"11:59"-Beschriftung über der ersten Ankerlinie im Wochenchart**: kommt live aus
  `readoutTimeWeekly`, passt sich also automatisch an, falls sich der wöchentliche
  Ablesezeitpunkt verschiebt.

- **Wochenchart: x-Achse zurück auf Kalendertag (0:00), Datenpunkte + 11:59-Linie
  bleiben versetzt**: Nutzer-Entscheidung nach laengerer Klaerung (siehe Chat) - die
  x-Achse ist wieder kalendertag-verankert (0:00-Raster, Datumslabel = Kalendertag,
  wie vor dem heutigen Vormittags-Umbau), aber die Datenpunkte selbst UND die
  gepunktete orange Ankerlinie sitzen weiterhin versetzt an der echten taeglichen
  Ablesezeit (11:59) - "sonst waeren das ja nach Adam und Riese keine 24 Stunden".
  Die zugrundeliegende Datengruppierung (Abrechnungstag-basiert, GesamtwertUSD-
  Rekonstruktion, dynamische 7-8-Tage-Laenge) bleibt unveraendert, nur die visuelle
  Positionierung im Chart aendert sich.
- **"Vorwoche gleicher Zeitraum" jetzt stundengenau (sobald moeglich)**: Nutzer-
  Anforderung "das muss genau auf die Stunde abgestimmt sein, sonst verwirrt dieser
  Wert" - bisher war der Vergleich nur tagesgenau (heute LIVE gegen den SPAETESTEN
  Messwert des Vorwochen-Offset-Tags, konnte je nach Tageszeit stark auseinanderlaufen).
  `computeWeekOverWeek()` nutzt jetzt zuerst die Intraday-Historie (seit 18.08.2026):
  Vorwochenwert = Zaehlerstand exakt zur gleichen verstrichenen Zeit seit dem
  jeweiligen Wochenanfang. Nur nutzbar, sobald die Intraday-Abdeckung sowohl den
  Vorwochen-Start als auch den Zielzeitpunkt umfasst (aktuell noch nicht der Fall,
  faellt automatisch auf den bisherigen tagesgenauen Fallback zurueck) - verbessert
  sich von selbst, sobald genug Intraday-Historie vorliegt.
- **Feld4: kein Zeilenumbruch mehr im EUR-Wert**: Nutzer-Feedback "IN den EUR-Werten
  darf kein Zeilenumbruch sein" - der jetzt gefuellte Trendtext ("▼ 16,8% ggü.
  Vorwoche") liess "261,12 €" umbrechen. `white-space: nowrap` auf den Wert,
  `flex-wrap` auf den Container, damit nur das kleine Pct-Badge umbricht.

- **"Vorwoche gleicher Zeitraum" zeigt jetzt echte Werte statt "—" (Feld2, Feld3,
  Feld4-Trendpille)**: Nutzer-Feedback "schon 3x geschrieben!!" - Ursache war, dass
  sowohl `WochenumsatzUSD` als auch `TagesumsatzUSD` fuer Wochen vor dem 18.08.2026 in
  der Sheet-Zelle leer sind (Anfangsguthaben-Anker war da noch nicht gesetzt).
  `computeWeekOverWeek()` (Code.gs) rekonstruiert den Wochenumsatz jetzt direkt aus dem
  durchgehend vorhandenen `GesamtwertUSD`-Rohzaehler: sucht den echten Reset-Tag (an
  dem der Zaehler gegenueber dem Vortag sinkt) in einem Fenster um den nominellen
  WeeklyHistory-Zeitstempel (der kann durch Collector-Lauf-Timing bis zu 1 Tag
  danebenliegen) und zaehlt von dort die gleiche Anzahl Tage weiter wie in der
  aktuellen Woche.
- **Wochenchart: dynamische Laenge (7-8 Tage) statt fest 7**: Nutzer-Feedback "muss
  links das Koordinatensystem 8 Tage zeigen, sonst hat man keinen Vergleich, wenn der
  Tag sofort verschwindet" - die echte Ablesezeit-Kadenz liegt nicht immer exakt bei 7
  Tagen (7,0 bis 8,2 Tage laut Prognose-Modell), `buildWeekCompare()` zeigt jetzt so
  viele Tage wie die laengere der beiden verglichenen Wochen tatsaechlich hatte.
- **Label "Vorwoche" → "Vorwoche gleicher Zeitraum:"** in Feld2/Feld3 (Dashboard + iOS).
- **Header: Werte links, Kurve rechts**: Nutzer-Anforderung "die Werte muessen links
  stehen, die Kurve ist vergleichsweise unwichtig" - per CSS `order` vertauscht statt
  DOM-Verschiebung (die riesige Logo-Base64-Zeile dazwischen blieb unangetastet).
- **Ungelesen-Badge am News-Tab**: kleiner Punkt erscheint, sobald neuere Branchen-News
  vorliegen als beim letzten Besuch des Tabs (Zeitstempel in localStorage) -
  verschwindet beim Anklicken des Tabs.

- **Wochenchart: Tageswerte zeigen jetzt Tagesbeginn statt Tagesende, alle 7
  Labels sichtbar, redundante Ankerlinie entfernt**: Nutzer-Feedback "gestern um
  11:59 stand der Wert doch nicht bei 194,3!! das ist doch falsch" - `daily[i].usd`
  (GesamtwertUSD) ist die LETZTE Ablesung innerhalb eines Abrechnungstags, also
  naeher am Tagesende als am -beginn, obwohl das Tages-Label den Beginn (11:59)
  suggeriert. `buildWeekCompare()` nutzt fuer die aktuelle Woche jetzt den ersten
  Intraday-Messwert ab der jeweiligen taeglichen Ablesezeit (echter Stand bei
  Tagesbeginn), mit Sicherheitsabstand (max. 2 Tage Luecke), damit z.B. die
  Vorjahreswoche (ohne Intraday-Abdeckung) nicht faelschlich auf den
  allerersten 2026er-Messwert matcht (das hatte die Vorjahreslinie kurzzeitig
  komplett flach gezeichnet). Ausserdem: x-Achse zeigt jetzt immer alle 7
  Wochentage inkl. noch nicht erreichter Tage (vorher fehlten die, Nutzer-
  Feedback "warum fehlen die naechsten Datumsangaben"); die separate gepunktete
  11:59-Ankerlinie wieder entfernt (lag exakt auf der ohnehin vorhandenen
  Gitternetzlinie und war dadurch nur verwirrend doppelt, Nutzer-Feedback "warum
  ist jetzt die Tages-0:00-Uhr-Linie orange... alles nicht klar auf den ersten
  Blick").
- **"Vorwoche" → "Vorwoche gleicher Zeitraum:"** in Feld2/Feld3 (Dashboard + iOS):
  macht explizit, dass der Vergleichswert zum exakt gleichen relativen Zeitpunkt
  der Vorwoche gehoert, nicht die volle Vorwochensumme.
- **Kompakte Datumsangaben mit 2-stelligem statt fehlendem/4-stelligem Jahr**:
  "Rekord Tag"/"Rekord Woche" zeigten bisher gar kein Jahr ("29.01"), "Progn.
  bis" das volle Jahr ("26.08.2026") - jetzt einheitlich "TT.MM.JJ" (neue Helfer
  `fmtShortDateYY()`/`formatShortDateYY()`, Dashboard + iOS).
- **"ggü. Ø letzte 8 Fr" → "... 8 Freitage"**: Nutzer-Feedback "was heisst 8 Fr?"
  - Wochentags-Kuerzel neben einer Zahl war missverstaendlich, jetzt ausgeschrieben
    im Plural (Dashboard + iOS).
- **Feld2-Großzahl orange**: Nutzer-Feedback "die große Zahl in Feld2 muss orange
  sein" - `text-amber` ergänzt (war zuvor als einziges der drei Kopf-Felder weiß).
- **Y-Achsen-Beschriftung an allen Verlaufs-Koordinatensystemen**: Nutzer-Feedback "Es
  fehlt bei allen Verlaufs-Koordinatensystemen noch die Beschriftung der y-Achse" -
  Haupt-Liniendiagramm und Balken-Diagramm zeigen jetzt `$`/`€` je nach Ansicht
  (Tag/Woche/Monat = USD-Zaehler, Jahr/Gesamt = EUR-Auszahlungswerte).
- **Bildschirmsperre uebersteht jetzt einen Seiten-Reload**: Nutzer-Feedback "Wenn man
  die Seite refreshed, dann werden die Inhalte wieder gezeigt" - `lastActivityAt` lag
  bisher nur im Arbeitsspeicher und wurde bei jedem Seitenaufruf auf "gerade eben"
  zurueckgesetzt, ein simpler Reload hat die Sperre komplett ausgehebelt. Jetzt in
  `localStorage` persistiert.
- **Feld6 "Vergleich zu TT.MM.JJJJ" statt "Vergleich JJJJ bis heute"**: Nutzer-Korrektur,
  App-Sync (Dashboard + iOS). Die zugrundeliegende Berechnung
  (`computeLastYearSamePeriodEur`) war bisher nur monatsgenau (ganzer Vorjahresmonat
  statt exaktem Stichtag) - jetzt tagesgenau, damit Label und Zahl zusammenpassen.
- **KW34-Deployment-Nachtrag**: der `isWeekAnchor`-Fix und alle folgenden Aenderungen
  waren zunaechst nur im Apps-Script-Editor gespeichert, aber NICHT auf der aktiven
  Web-App-Bereitstellung live (diese war seit Version 27 vom fruehen Morgen eingefroren)
  - dadurch blieben Vorwoche/Vorjahr-Linien und der Tagesumsatz-Balkenchart trotz
    korrektem Code unsichtbar. Jetzt ueber "Bereitstellungen verwalten" auf die neueste
    Version aktualisiert. Die gepunktete 11:59-Ankerlinie (vorher an einer
    Tagesanteil-Fraktion, jetzt an jedem Tages-Tick) blieb dabei erhalten.
- **Wochen-Koordinatensystem startet am Abrechnungs-Wochenanfang statt an der
  Kalenderwoche**: Nutzer-Feedback "das Koordinatensystem in KW34 muss immer
  am Starttag (in dem Fall 18.08. um die Stichpunktzeit 11:59) starten" — der
  Wochenchart wurde bisher Montag-0-Uhr-verankert (ISO-Kalenderwoche) mit
  nachtraeglich eingezeichneter Ablesezeit-Linie irgendwo im ersten Tag.
  `buildDailyHistoryWithBackfill()` (Code.gs) liefert jetzt pro Tag ein
  `isWeekAnchor`-Flag (aus der Sheet-Spalte `Anfangsguthaben_USD`),
  `buildWeekCompare()` (index.html) gruppiert Wochen jetzt anhand dieser
  echten Rollover-Tage statt `isoWeekKey()`. Index 0 der Chart-x-Achse ist
  dadurch immer der tatsaechliche Wochenstart. Nachtrag: die Funktion verlangte
  zunaechst 2 volle Anker (fuer Vorwoche-Vergleich) und lieferte bei nur 1 Anker
  komplett `null` - dadurch fiel der ganze Chart auf die alte Notloesung zurueck
  (Nutzer-Feedback "in kw34 fehlen jetzt die gepunkteten Linien alle"). Jetzt zeigt
  "diese Woche" bereits ab 1 Anker, Vorwoche/Vorjahr bleiben nur leer, wenn sie
  wirklich fehlen. Aktuell nur 1 valider Anker vorhanden (aeltere Historie hat die
  Datenluecke Aug 1-17), Vorwoche-Vergleich erscheint automatisch ab dem naechsten
  Rollover (vsl. 25.08.2026) - Vorjahr (KW34) ist bereits sichtbar. Die gepunktete
  11:59-Ankerlinie bleibt erhalten, jetzt an jedem Tages-Tick statt an einer
  Tagesanteil-Fraktion.
- **Feld3-Durchschnitt (Ø pro Tag) nutzt fraktionale statt ganzzahlige
  Kalendertage**: Nutzer-Feedback "ist in Feld3 der Durchschnittswert richtig
  (Berechnet aus 3 vollen Tagen à 24h??) - nein oder?" — der Divisor im
  Collector (`daysElapsedThisWeek`) sprang bisher an jeder taeglichen
  Ablesezeit-Grenze sprunghaft um 1 Tag, statt kontinuierlich mit der
  tatsaechlich vergangenen Zeit zu wachsen. Jetzt fraktionale Tage aus der
  echten Millisekunden-Differenz zum Wochenanker (`collector/src/collect.js`,
  separates Repo `boarsti/elevenlabs-earnings-automation`, per isoliertem
  Cherry-Pick gepusht).
- **Karten-Unterzeilen auf Label-links/Wert-rechts-Schema umgestellt**:
  Nutzer-Anforderung "der Text vorne Zeile für Zeile linksbündig ist und
  startet und rechts dann auch rechtsbündig endet" — jede Info-Zeile in allen
  6 Karten ist jetzt ein Flex-Row (`.info-row`) mit Label links (muted) und
  Wert rechts (farbig bei Trend-Zeilen, Nutzer-Vorschlag umgesetzt). CSS `gap`
  garantiert Mindestabstand auch an der engsten Stelle; Label wird per
  Ellipsis gekürzt statt den Wert zu verdrängen. Nebenbei vereinfacht: Feld2
  "Progn. bis DATUM" + Betrag brauchen dank des neuen Schemas keinen
  `<br>`-Zeilenumbruch mehr (Datum als Label links, Betrag als Wert rechts,
  eine Zeile statt zwei). iOS-App unverändert, nutzt bereits ein natives
  Label/Wert-Zeilenschema (`CompareLine`). ([8df7a69](../../commit/8df7a69))
- **Feld2-Label "Aktueller Gesamtwert" gekürzt zu "aktuell gesamt"** (Nutzer-
  Feedback: zu lang). Dashboard + iOS-App.
  ([61b184a](../../commit/61b184a))
- **Startwert in den Header verschoben, Feld1–3 zeilenweise ausgerichtet,
  Feld6-Label präzisiert**: Feld2 war nach den letzten Ergänzungen "zu hoch und
  zu voll" (Nutzer-Feedback) — der Startwert zog in den Dashboard-Header um,
  dort die Ablesezeit-Zeile gekürzt ("abgelesen diese KW: TT.MM. HH:MM" statt
  "Ablesezeit diese Woche: TT.MM.JJJJ, HH:MM"), Startwert aufgerundet ohne
  Nachkommastellen. Feld1/Feld2/Feld3 über unsichtbare Platzhalterzeilen exakt
  auf dieselbe Zeilenzahl/-höhe gebracht (Nutzer: "in einer Flucht"), inkl.
  einer Leerzeile vor "Rekord Tag" in Feld1. Feld6 "Vorjahr (bis hierhin)" →
  "Vergleich JJJJ bis heute" (konkrete Jahreszahl statt "Vorjahr"), Dashboard +
  iOS-App. ([5dc2b61](../../commit/5dc2b61))
- **Startwert (von ElevenLabs nicht ausgezahltes Restguthaben) ergänzt**:
  Nutzer-Anmerkung: "das ist der Startwert, den Elevenlabs willkürlich stehen
  lässt und nicht auszahlt" — `data.weekStartBalanceUsd` (das Guthaben, das
  beim letzten wöchentlichen Rollover auf dem Konto stehen blieb, statt
  ausgezahlt zu werden) war bereits im JSON-Payload vorhanden, aber nirgends
  sichtbar. Neue Zeile "Startwert (nicht ausgezahlt): ~X $" in Feld2
  (Dashboard + iOS-App) sowie eine kleine Zusatzzeile "+ Startwert X $" unter
  "Diese Woche (USD)" im Email-Report. Live verifiziert: 60,00 $ (~51,37 €),
  exakt der vom Nutzer genannte Wert; `currentPeriodUsd = weekStartBalanceUsd +
  thisWeekUsdNet` bestätigt (186,99 $ = 60,00 $ + 126,99 $). Kein Web-App-
  Redeploy nötig (nur `sendWeeklyReportEmail()` betroffen, kein `doGet()`-
  Response-Feld). ([8c55f36](../../commit/8c55f36))
- **Aktueller Gesamtwert (Live-Wert, keine Projektion) in Feld2 ergänzt**:
  Nutzer-Anforderung vom 20.08.2026 ("wo schreiben wir den aktuellen Gesamt-
  Dollar-Wert hin?") wurde damals nur als Prognose (Ist + geschätzter Rest bis
  Wochenende) umgesetzt — der tatsächliche, taufrische Live-Wert
  (`data.currentPeriodUsd`, Startwert + reale Steigerung seit dem letzten
  Ablesezeitpunkt) war zwar schon im JSON-Payload vorhanden, aber nirgends
  sichtbar. Neue Zeile "Aktueller Gesamtwert: ~X $ (~Y €)" in Feld2, Dashboard
  und iOS-App. Live verifiziert: weicht leicht von "Diese Woche" ab (60,00 $
  Differenz), da Letzteres nur so aktuell ist wie der letzte Collector-
  Schreibvorgang ins Sheet — genau der "Restbetrag ca. 60 $", den der Nutzer
  am 20.08.2026 beschrieben hatte.
  ([b44deba](../../commit/b44deba))
- **iOS-App auf heutigen Dashboard-Stand synchronisiert**: `computeDayVsLastYear`
  ersetzt durch `computeDayVsRecentSameWeekday` (Ø letzte 8 gleiche Wochentage,
  identisch zur neuen Feld1-Logik im Dashboard), `computeWeekProjection` nutzt
  jetzt `nextReadoutEstimateIso` statt starrer +7-Tage-Annahme, Prognose-Zeile
  zeigt "Progn. vorauss. bis TT.MM.JJJJ" mit Zeilenumbruch. Syntaxgeprüft
  (`swiftc -parse`), volle Xcode-Build-Verifikation nicht möglich (Toolchain/SDK-
  Versionskonflikt auf diesem Rechner, unabhängig von dieser Änderung).
  ([fb2766d](../../commit/fb2766d))
- **Feld2-Prognose: Zeilenumbruch + volles Datum**: "Progn. vorauss. bis
  26.08.2026" steht jetzt in eigener Zeile über dem Betrag (Nutzer-Feedback),
  Datum ausgeschrieben mit Jahr (TT.MM.JJJJ) statt nur TT.MM.
  ([ec4b58a](../../commit/ec4b58a))
- **Feld2-Prognose nutzt geschätztes nächstes Ablesezeitpunkt statt starrer
  7-Tage-Annahme**: "Prognose bis Wochenende" nahm bisher schlicht
  `readoutTimeWeekly + 7 Tage` an. Gemeinsame Analyse aller 75 historischen
  Ablesezeitpunkte seit Feb 2025 im Chat zeigte zwei Regime — bis ca. 07.03.2026
  ein festes 2×-täglich-Batch-Raster (fast immer exakt 7 oder 7,5 Tage), danach
  (vermutlich nach einer Systemumstellung bei ElevenLabs) eine kontinuierlichere
  Verteilung zwischen 7,0 und 8,2 Tagen ohne festes Zeitraster. Neue Funktion
  `estimateNextReadout()` (Code.gs) berechnet live aus den letzten 10
  Auszahlungsabständen Mittelwert + Standardabweichung und schätzt daraus den
  nächsten Termin — rollierendes Fenster statt festem Stichtag, passt sich also
  automatisch an, falls sich der Rhythmus erneut ändert. Feld2 zeigt jetzt
  "Progn. vorauss. bis TT.MM.: ~X" mit Tooltip (genaue Schätzung ± Std.abw.,
  ausdrücklich als Schätzung ohne Garantie gekennzeichnet). Live verifiziert:
  nächster Termin aktuell auf 26.08.2026 ca. 02:04 Uhr geschätzt (±10,45 Std.).
  ([11b482d](../../commit/11b482d))
- **Feld1 "ggü. Vorjahr" durch statistisch belastbareren Vergleich ersetzt**: der
  bisherige Vergleich (aktueller 24h-Wert gegen einen einzelnen Tag vor genau 364
  Tagen) war zu verrauscht - Tageswerte schwanken um bis zu das 15-fache
  (z.B. "Rekord Tag" 619 $ vs. Normaltag ~35 $), ein einzelner Vorjahrestag sagt
  darum kaum etwas über einen echten Trend aus (Nutzer-Feedback 21.08.2026:
  "das macht in der Wochenabrechnung wenig Sinn"). Neue Basis: Ø der letzten 8
  Tagesumsätze am selben Wochentag - bleibt wochentags-synchron (Wochenende vs.
  Werktag weiterhin vergleichbar), glättet aber die Einzeltag-Ausreißer. Zeigt
  jetzt z.B. "▼ 28% ggü. Ø letzte 8 Fr." statt "ggü. Vorjahr (22.08.)".
  ([0c4722d](../../commit/0c4722d))
- **Karten-Hover-Effekt entfernt + Rand-Kante beim Hintergrund behoben**: der
  ältere `.card:hover`-Effekt (Karte hebt sich beim Drüberfahren minimal an,
  `translateY(-1px)` + stärkerer Schatten) wurde als "sinnlos" empfunden und
  komplett entfernt (inkl. der dadurch verwaisten `--card-shadow-hover`-Variable).
  Zusätzlich: der neue lebendige Hintergrund (Eintrag unten) zeigte am
  Bildschirmrand eine sichtbare harte Kante, sobald die Mausbindung den Layer bis
  zum Anschlag (±26px) verschob — der Layer war exakt viewport-groß (`inset:0`)
  und rutschte dadurch kurz über den Rand hinaus. Behoben durch `inset:-40px`
  (Layer bewusst größer als der Viewport, deckt auch bei maximaler Verschiebung
  immer vollständig ab). ([a176321](../../commit/a176321))
- **Lebendiger Hintergrund im Dashboard**: dezente, sanft driftende Farbflächen
  hinter den Karten (Brand-Blue/Amber, aus der bestehenden Farbpalette), adaptiert
  vom "KI Telefonansagen Studio"-Hintergrund (thorsten-schmidt.de). Rein CSS-
  Keyframe-animiert und läuft daher automatisch ohne Maus, zusätzlich mit dezenter
  Mausbindung (Layer folgt der Cursorposition leicht verzögert). Fixed-Layer mit
  `z-index:-1` und `pointer-events:none`, dadurch keine Interferenz mit Klicks/
  Layout; theme-fähig (eigene, etwas kräftigere Opacity-Werte im Dark Mode via
  `prefers-color-scheme`) und respektiert `prefers-reduced-motion`. Keine neuen
  Datenflüsse/Endpunkte, rein optisch. ([23e1747](../../commit/23e1747))
- **Kompakter Kennzahlen-Betreff für den Email-Report**: Betreffzeile zeigt jetzt
  auf einen Blick "🤑 11labs Auszahlung [XXX,XX €, Ø ~XX,XX €/Tag, [Monat]
  XXX,XX €]" statt "Abschlussbericht vom [Datum]" — ohne die Mail öffnen zu
  müssen die letzte Auszahlung, den Ø-EUR/Tag-Wert der letzten Woche und die
  Monatsprognose ablesbar. Monatsname konsistent zum selben Abrechnungstag-
  Anker (`billingDayIso()`) wie die übrige Monatsberechnung.
  ([f655a34](../../commit/f655a34))
- **`computeSummary()` nutzte für Feld3 weiterhin Kalender-Mitternacht statt
  Abrechnungstag**: der Collector-Fix (Eintrag unten) hatte nur `collect.js`
  auf den 11:59-Anker umgestellt, `computeSummary()` in `apps-script/Code.gs`
  berechnete "heute" aber weiterhin über Kalender-Mitternacht — dadurch fiel
  "Ø pro Tag" weiterhin exakt um 0:00 Uhr ab, statt erst um 11:59. Neue
  Funktion `billingDayIso()` (identische Logik zu `billingDayInBerlin()` im
  Collector) plus ein Filter, der "Geister-Zeilen" verwirft, die der Collector
  vor der Umstellung schon für den nächsten Kalendertag angelegt hatte (Ursache
  für den verfrüht sichtbaren 11:59-Datenpunkt in KW34).
  ([fc5801e](../../commit/fc5801e))
- **Feld1-Vergleich "ggü. Vorwoche" repariert + Tooltip-Text vereinfacht**: Die
  EUR-Abrechnungskarte im Email-Report zeigte oft nur "—" statt eines
  Vergleichswerts, weil `data.thisWeekVsLastWeekPct` intern den USD-
  Tagesumsatz-Trend vergleicht statt der tatsächlich gezeigten EUR-Auszahlung.
  Berechnet den Vergleich jetzt direkt aus den Auszahlungszeilen als echten
  +/- EUR-Betrag zur Vorwoche. Zusätzlich: Balken-Tooltip zeigt nur noch
  "▲/▼ X,X%" ohne den überflüssigen Zusatz "ggü. vorherigem".
  ([e5a5f7e](../../commit/e5a5f7e), [398f1b5](../../commit/398f1b5))
- **Collector-Fix live auf dem GitHub-Actions-Repo**: der Tagesanker-Fix
  (`billingDayInBerlin()`, siehe Eintrag unten) wurde zusätzlich sicher als
  isolierter Einzel-Commit auf `origin/main` (`boarsti/elevenlabs-earnings-
  automation`) gepusht, ohne die dort bereits bereinigte Historie anzutasten -
  greift ab dem nächsten Collector-Lauf (alle 15 Minuten). Commit `cfcc66c`
  auf `origin/main` des Collector-Repos (separates GitHub-Repo, nicht dieses
  lokale Projekt-Repo).
- **Email-Report: EUR-Monatsprognose, rollover-basierter Versand, klarere Betreffzeile**:
  "Prognose bis Monatsende" jetzt in EUR statt USD; Versand nicht mehr fix
  montags 8 Uhr, sondern `maybeSendWeeklyReportEmail()` prüft alle 15 Minuten
  (getaktet wie der Collector) auf einen neuen `readoutTimeWeekly`-Rollover und
  verschickt dann sofort; Betreff/Kopfzeile "Wochenreport · KWxx" (irreführend,
  da nicht an die ISO-Kalenderwoche gebunden) durch "Abschlussbericht vom
  [Datum]" ersetzt. ([2a0fe64](../../commit/2a0fe64), [2080fcd](../../commit/2080fcd))
- **Balken-Tooltip zeigt %-Veränderung statt Wertwiederholung**: Mouse-over auf
  den Balkendiagrammen (Woche/Monat/Jahr/Tag) zeigte bisher nur den bereits als
  Beschriftung sichtbaren Wert erneut - zeigt jetzt die prozentuale Veränderung
  zum vorherigen Balken. ([2a0fe64](../../commit/2a0fe64))
- **Collector-Tagesbucket auf Abrechnungstag statt Mitternacht umgestellt**:
  `TagesumsatzUSD`/`Datum` in `collector/src/collect.js` wurden bisher strikt nach
  Kalendertag (Europe/Berlin-Mitternacht) gebucketet, unabhängig von der
  tatsächlichen täglichen Ablesezeit (11:59) — kurz nach Mitternacht zeigte der
  aktuelle Tag dadurch fälschlich einen winzigen Bruchteilwert. Neue Funktion
  `billingDayInBerlin()` fällt auf den Vortag zurück, bis die Ablesezeit erreicht
  ist (identisch zu `computeDailyAnchorMs()` in `apps-script/Code.gs`) — Collector
  und Dashboard teilen sich jetzt denselben Tages-Anker. Bekannter
  Übergangs-Nebeneffekt: eine einzelne "21.08."-Zeile mit nur ~1h Teilumsatz bleibt
  als kleines Datenartefakt stehen, bis sie manuell bereinigt wird.
  ([43605c4](../../commit/43605c4))
- **Neues Logo in Dashboard-Header + Email**: vom Nutzer bereitgestelltes
  Balken-Icon ersetzt das bisherige Logo, unbeschnitten (volle Komposition
  erhalten) und von ~72 KB auf ~11 KB verkleinert; Anzeigegröße von 40px auf
  50px erhöht. ([6bdbacd](../../commit/6bdbacd))
- **Email-Report im Dashboard-Design + Wochenchart/Prognosen + Datenlücken-Fix**:
  der Wochenreport (`sendWeeklyReportEmail`) übernimmt jetzt 1:1 das Dashboard-
  Design (Dark-Mode-Farbschema, Logo, Fonts, responsives Layout), zeigt
  Tausendertrennzeichen korrekt, enthält ein eingebettetes Balkendiagramm
  "Tagesumsatz (diese Woche)" sowie eine live berechnete Monats- und
  Jahresprognose. Empfänger fest auf `info@thorsten-schmidt.de`. Zusätzlich
  behoben: `computeSummary()` zeigte kurz nach Mitternacht (bevor der
  stündliche Collector für den neuen Tag gelaufen war) fälschlich 0,00 $/"—"
  in "Diese Woche", "Ø pro Tag", "Kurs" und im Prognose-Aufsatz-Balken der
  "Woche"-Ansicht (KW-Balkendiagramm) — betraf Dashboard und Email-Report
  gleichermaßen, da beide dieselbe Funktion nutzen; fällt jetzt auf den
  zuletzt bekannten Tages-Datensatz zurück. ([40b1c1a](../../commit/40b1c1a))

## 2026-08-20

- **iOS-App auf heutigen Dashboard-Stand gebracht**: war seit 18.08.2026
  nicht mehr synchron. Branchennews (neuer Tab in "Auszahlungen", identisch
  zur Dashboard-Loesung im selben Screen), Balkendiagramm-Zuordnung Tag/
  Woche/Monat/Jahr korrigiert + neue Wochenerloese-/Monatsumsaetze-/
  Jahresvergleich-Balken samt Prognose-Aufsatz, Prognose-Zeilen in "Diese
  Woche" (+$) und "Ø pro Tag". ([76171c0](../../commit/76171c0))
- **Feinschliff Wochen-Prognose**: Tooltip auf dem Prognose-Aufsatz im
  Balkendiagramm zeigte nur den Restbetrag statt der Gesamtsumme ("Prognose
  gesamt: ~314 $" statt nur "152,24"). Feld3-Prognose wandert ganz nach
  unten (analog Feld2). "◂"/"▸"-Pfeile über den Balkendiagrammen vergrößert.
  ([4c4ec43](../../commit/4c4ec43))
- **Wochen-Prognose sichtbar gemacht (Balken + Feld2/Feld3)**: der laufende
  Wochen-Balken im "Woche"-Balkendiagramm zeigt jetzt einen transparenten
  Prognose-Aufsatz (wie in der Jahresansicht). Feld2 "Diese Woche" zeigt die
  Prognose zusätzlich in $ (bisher nur €) - das ist der gesuchte "aktuelle
  Gesamt-Dollar-Wert" (Ist + Restbetrag). Feld3 "Ø pro Tag" bekommt eine neue
  Zeile mit dem hochgerechneten Tagesschnitt über die volle Woche.
  ([1272293](../../commit/1272293))
- **Branchennews als Liste - inline statt eigener Seite**: die News waren
  bisher nur per Hover auf die violetten Chart-Punkte lesbar. Erst als eigene
  Seite (`news.html`) gebaut, auf Nutzerwunsch ("bleiben auf der Seite und
  wechseln nicht") wieder verworfen zugunsten von zwei Tabs
  ("Auszahlungen"/"📰 News") im selben "Alle Auszahlungen"-Feld - News zeigen
  sich dort anstelle der Auszahlungstabellen, kein Seitenwechsel nötig.
  ([db514df](../../commit/db514df))
- **Referenzlinien-Kollision im Tagesumsatz-Chart behoben**: zwei gepunktete
  Linien mit ähnlichem Wert überlagerten sich unlesbar (Nutzer-Feedback zum
  Do 20.08.) - Labels weichen jetzt bei zu geringem Abstand vertikal aus,
  die Linien selbst bleiben exakt an ihrer Position. ([db514df](../../commit/db514df))
- **Branchennews live aktiviert + rückwirkender Backfill**: der tägliche RSS-
  Trigger lief erstmals (16 aktuelle Artikel gesammelt). Da RSS-Feeds kein
  Archiv für 2025 haben, zusätzlich 9 von Hand recherchierte, quellenbelegte
  historische Ereignisse (ElevenLabs-Produktlaunches, Series-D-Finanzierung,
  OpenAI/Weights.gg-Übernahme, BIPA-Sammelklagen) ergänzt - zum manuellen
  Abgleich, ob sich Branchenereignisse im eigenen Kurvenverlauf
  wiederfinden. ([92078d7](../../commit/92078d7))
- **Echte Zeit-Achse in Woche-Ansicht**: die Datenpunkte im KW34-Linienchart
  saßen bisher visuell auf 0:00 statt an der tatsächlichen Ablesezeit
  (z.B. 11:59), was den Anschein erweckte, das Update fände um Mitternacht
  statt. Jetzt lineare X-Achse mit Tagesbruchteil-Positionierung plus
  orange gepunktete vertikale Linien an der täglichen Ablesezeit
  (Tag/Monat/Jahr/Gesamt bleiben unverändert). ([18ba86c](../../commit/18ba86c))
- **Wöchentlicher Email-Report + Branchennews-Sammlung**: montags automatisch eine
  HTML-Mail mit Wochenzusammenfassung (MailApp, kein neues Secret). Neu: täglich
  gesammelte, deutsch übersetzte Branchennews (Voicebot.ai, Synthedia, TechCrunch AI,
  VentureBeat AI) als violette Info-Punkte im "Gesamt"-Chart. ([1024820](../../commit/1024820))
- **Jahresdiagramm-Feinschliff**: Prognose jetzt auch als gestapelter transparenter
  Balken-Aufsatz sichtbar, "Vorjahr bis heute"-Linie auf Click-Blau (war auf Orange
  unsichtbar), deutscher Tausenderpunkt überall. "Alle Auszahlungen": Monatsübersicht/
  Einzelne-Wochen-Boxen jetzt klar getrennt erkennbar. ([1024820](../../commit/1024820))
- **Lesbarkeit + Pfeil-Navigation in Balkendiagrammen**: größere Schrift und
  entrümpelter Jahresvergleich, Monatsansicht zeigt jetzt 13 statt 12 Balken
  (Vorjahresmonat direkt vergleichbar) mit optimierter Achsenbeschriftung, neue
  "◂"/"▸"-Pfeile zum Durchblättern der Historie in Tag-/Woche-/Monatsansicht.
  ([c77631f](../../commit/c77631f))
- **Balkendiagramme neu sortiert**: Tagesumsatz-Balken (7 Tage, Ablesezeit-Grenze)
  zog von "Woche" nach "Tag" um. Neu: "Woche" zeigt Wochenerlöse der letzten 12
  Wochen, "Jahr" zeigt einen Jahresvergleich (1/4 Breite) mit Vorjahr-bis-heute/
  Vorjahr-gesamt/Prognose als Referenzlinien. ([2a28ab8](../../commit/2a28ab8))
- **Monatsübersicht + CSV-Export**: neue Monatstabelle (Summe, Ø/Woche, Δ Vormonat)
  in "Alle Auszahlungen", plus ⬇ CSV-Button für eine unabhängig archivierbare
  Momentaufnahme aller Auszahlungen (Steuernachweis/Backup, unabhängig von
  Google/ElevenLabs). ([32796f2](../../commit/32796f2))
- **Kompaktes Desktop-Layout**: Kopfzeile von gestapelt auf eine Zeile umgebaut
  (Kurve/Trend links, Logo/Titel mittig, Ablesezeit/Letzter Datenpunkt rechts),
  Karten und Verlauf-Sektion enger gepolstert - passt jetzt bei 1920x1080
  komplett auf eine Ansicht ohne Scrollen. "(Höhepunkt)" aus den Ferien-Labels
  entfernt. ([17a09c1](../../commit/17a09c1))
- **Ferienzeiten-Info-Punkte im "Gesamt"-Chart**: Ostern, Sommer, Herbst und
  Weihnachten jeweils als grüner Punkt markiert - am kalendarisch typischen
  Überschneidungspunkt, an dem die meisten Bundesländer gleichzeitig Ferien haben
  (Näherung, keine exakte 16-Bundesländer-Kalenderdatenbank). ([06a6fef](../../commit/06a6fef))
- **iOS-App auf Dashboard-Stand synchronisiert**: "bis jetzt ca." orange, "Prognose"
  blau + in EUR, Rechenbasis-Text bei "Ø pro Tag" - sowie neu ein Tagesumsatz-
  Balkendiagramm im Verlauf-Tab (bislang fehlte das komplett) mit Ablesezeit-Farb-
  markierung und 3 Referenzlinien (Ø, Ø Vorwoche, Ø Vorjahr-KW). ([f6e47f1](../../commit/f6e47f1))
- **Prognose in EUR + 2 Referenzlinien im Balkendiagramm**: "Prognose bis
  Wochenende:" jetzt in EUR statt USD; Tagesumsatz-Balkendiagramm zeigt zusaetzlich
  zum Gesamt-Ø den Durchschnitt aus Vorwoche und aus derselben KW im Vorjahr.
  ([74c85e8](../../commit/74c85e8))
- **Dashboard-Feinschliff**: $/€-Zeichen jetzt hinter dem Betrag ("12,82 $"), Karte
  "Diese Woche" farblich differenziert (Amber/Blau), Karte "Ø pro Tag" zeigt jetzt die
  Rechenbasis ("berechnet aus 2T 4Std"), Tagesumsatz-Balkendiagramm mit
  Tagesdurchschnitts-Linie und präziserer "neue Woche"-Beschriftung.
  ([8a3509c](../../commit/8a3509c))
- **Automatischer Collector-Trigger**: Refresh-Button löst jetzt den GitHub-Actions-
  Collector direkt aus (statt nur die Bridge neu abzufragen) und wartet automatisch auf
  das Ergebnis. GitHub-Token liegt sicher in Apps-Script-Skripteigenschaften, nie im
  Code. ([828b660](../../commit/828b660))
- **Ablesezeit-Grenze im Balkendiagramm**: Balken vor der wöchentlichen Ablesezeit
  jetzt blau markiert (Vorwoche) statt ununterscheidbar von der aktuellen Periode.
  ([ce21c51](../../commit/ce21c51))
- **Tagesumsatz-Balkendiagramm**: neue 2/3+1/3-Ansicht in der Wochenansicht zeigt den
  Tagesumsatz jedes einzelnen Tages als Balken neben dem bestehenden Linienchart.
  ([081673f](../../commit/081673f))
- **iOS-App**: volle Feature-Parität zum HTML-Dashboard hergestellt (Rekorde, Insights,
  Vorjahresvergleich, KW-/Δ-Spalten in der Auszahlungsliste). ([7913d79](../../commit/7913d79))
- **Vollständiger Verlaufs-Audit**: verbleibende Lücken aus der Datenverlust-
  Rekonstruktion (siehe unten) geschlossen - einklappbare Auszahlungsliste, saisonale
  Hinweise im Gesamt-Chart, Original-Fassung von `fmtSinceLabel`.
  ([9083c9b](../../commit/9083c9b))
- **Git-Sicherheitsregel dokumentiert**: nach dem Datenverlust-Vorfall (siehe unten)
  als CLAUDE.md-Regel verankert - vor jeder destruktiven Git-Operation zwingend erst
  uncommitete Änderungen sichern. ([ff52c10](../../commit/ff52c10))
- **Kopfzeilen-Karten (Insights) wiederhergestellt**: Sparkline, Rekorde, Prognose,
  Musterkennung (saisonal/Wochentag/Ausreißer) - aus einer vorangegangenen Session
  verlorene und aus den Sitzungsprotokollen rekonstruierte Arbeit.
  ([e37eec0](../../commit/e37eec0))
- **sinceAnchorIso-Regression behoben** + Vorjahresvergleich im Chart wiederhergestellt
  (ebenfalls Teil der Datenverlust-Rekonstruktion). ([96e680f](../../commit/96e680f))

## 2026-08-19

- **Datenverlust-Vorfall**: ein `git-filter-repo --force`-Lauf (zum Entfernen privater
  Dateien aus der Git-Historie) hat versehentlich ~10 Stunden uncommitete Arbeit am
  Dashboard verworfen. Teilweise am selben Tag, teilweise am 20.08. aus den
  Sitzungsprotokollen rekonstruiert.
- **Security-Audit**: vollständige Prüfung auf Hacker-/Fremdzugriff durchgeführt
  (`docs/security/2026-08-19-security-audit.md`). Einziger echter Fund (private
  Recherchedokumente im Repo) behoben, ACCESS_TOKEN rotiert.
- **Täglicher Reset-Zeitpunkt-Fix**: "Seit gestern"-Wert berechnet sich jetzt exakt ab
  dem wöchentlichen Ablesezeitpunkt statt als rollierende 24h-Differenz.
- **iOS-App**: komplett auf aktuelle Bridge-Feldnamen umgestellt, 3-Tab-Design.
- Diverse Fixes: Intraday-Historie dauerhaft statt 48h-rollierend, Tag-Chart-
  Kollisionen durch zu grobes Stunden-Raster behoben.

## 2026-08-18

- Erste vollständige Implementierung: Collector (Playwright + GitHub Actions),
  Apps-Script-Datenbrücke, HTML-Dashboard, iOS-App-Grundgerüst.
- Marken-Styleguide, Vorwochenvergleich, 5 eigenständige Graph-Ansichten
  (Tag/Woche/Monat/Jahr/Gesamt), PIN-Sperre, Logo.

---

*Ältere/detailliertere Historie: `git log`.*
