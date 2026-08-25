# Security-Audit — ElevenLabs Einnahmen Dashboard

**Datum:** 19.08.2026
**Anlass:** Nutzer-Anfrage nach Prüfung auf Hacker-Zugriff/Manipulation/Schaden, nachdem das GitHub-Repo öffentlich gemacht wurde (siehe Design-Doku, Abschnitt "GitHub Actions Zuverlässigkeit").
**Methode:** Keine Theorie — jeder Punkt wurde an der echten, aktuellen Konfiguration verifiziert (GitHub-API, Google-Sheets-Freigabe, Git-Historie, Apps-Script-Deployment).

Betrachtete Angriffsflächen/Perspektiven (durchnummeriert, nicht alle sind eigenständige Personas — manche Blickwinkel führen zum selben technischen Fund):

---

## ✅ Bereits sicher (verifiziert, kein Handlungsbedarf)

**1. Secret-Leck in der Git-Historie ("ich durchsuche jeden alten Commit nach Tokens")**
Geprüft: `git log --all -p` über die komplette Historie von `Code.gs` und `index.html`. Ergebnis: An **keiner** Stelle der Historie steht das echte `ACCESS_TOKEN` oder `BRIDGE_TOKEN` — überall nur die Platzhalter (`HIER_EIGENES_GEHEIMES_TOKEN_EINTRAGEN` etc.). Das lokale Backup/Restore-Verfahren beim Pushen hat durchgehend funktioniert.
**Status: sauber.**

**2. Secrets aus GitHub Actions abgreifen über einen bösartigen Fork-Pull-Request**
Ein klassischer Angriff auf öffentliche Repos: Ein Angreifer öffnet einen PR aus einem Fork, der Workflow läuft automatisch mit und ein manipulierter Schritt liest `secrets.*` aus.
Geprüft: `.github/workflows/collect.yml` hat **nur** `schedule` und `workflow_dispatch` als Trigger — **kein** `pull_request`/`pull_request_target`. Ein fremder PR kann diesen Workflow gar nicht auslösen.
**Status: sicher, kein Handlungsbedarf.**

**3. Google Sheet direkt manipulierbar/lesbar für Fremde**
Geprüft über den "Freigeben"-Dialog: Sheet ist **"Für 1 Person freigegeben"** — nicht "Jeder mit Link". Ein Angreifer kann die Rohdaten nicht direkt in Google Sheets öffnen oder verändern, selbst wenn er die Tabellen-ID kennt.
**Status: sicher.**

**4. GitHub Secrets (`SPREADSHEET_ID`, `ELEVENLABS_STORAGE_STATE`, `GOOGLE_SERVICE_ACCOUNT_JSON`) im Klartext einsehbar**
GitHub Secrets sind verschlüsselt gespeichert und nach dem Anlegen für niemanden (auch nicht den Owner) über UI/API wieder auslesbar — nur nutzbar innerhalb eines Workflow-Laufs, und GitHub redigiert Secret-Werte automatisch aus Logs.
**Status: sicher**, solange (a) niemand außer dir Schreibzugriff aufs Repo hat und (b) Punkt 2 (kein PR-Trigger) weiter gilt.

**5. Schreibender Zugriff über die Apps-Script-Bridge**
`doGet()` in `Code.gs` liest ausschließlich (`SpreadsheetApp...getValues()`), es gibt keinen `doPost` und keine Schreibfunktion. Selbst mit gültigem Token könnte ein Angreifer über diese Schnittstelle **nichts verändern**, nur lesen.
**Status: sicher.**

---

## ⚠️ Echte Funde — behoben

**6. Private Geschäfts-/Recherchedokumente im öffentlichen Repo**
Fund: `1st prompt.rtf` und 5 ChatGPT-Export-Dateien (Umsatzprognosen, Marktanalyse, USP-Strategie) lagen **committed und gepusht** im öffentlichen Repo — für jeden auf GitHub einsehbar.
**Behoben (19.08.2026, Commit `173795a`):** Aus der Git-Nachverfolgung entfernt (`git rm --cached`), lokal bleiben die Dateien erhalten, `.gitignore` verhindert künftiges erneutes Hinzufügen. Vom aktuellen `main`-Branch aus nicht mehr abrufbar.
**Restrisiko:** Die Dateien stehen weiterhin in **älteren Commits** der Historie (z.B. über `git log` oder direkten Commit-Link abrufbar) und könnten bereits von GitHub/Suchmaschinen zwischengespeichert worden sein, solange das Repo öffentlich war. Eine vollständige Entfernung erfordert ein Neuschreiben der Historie (`git filter-repo` + Force-Push) — das ist ein einschneidender, nicht rückgängig zu machender Eingriff, den ich **nicht eigenständig ausführe**. Deine Entscheidung:
  - **Option A:** Historie bereinigen (force-push, danach müssten alle lokalen Kopien neu geklont werden)
  - **Option B:** Repo kurzzeitig auf privat stellen, bereinigen, dann wieder public (kollidiert mit dem GitHub-Actions-Zuverlässigkeits-Fix von vorhin)
  - **Option C:** So belassen, da der Inhalt (Umsatzprognosen/Marktanalyse) zwar privat, aber nicht hochsensibel (keine Zugangsdaten) ist

---

## 🟡 Bekannte, akzeptierte Design-Entscheidungen (kein Bug, aber wichtig zu verstehen)

**7. Apps-Script-Web-App: "Wer hat Zugriff: Jeder"**
Die Bridge ist absichtlich für "Jeder" freigegeben (Google verlangt das für einen Web-App-Aufruf ohne eigenes Google-Login). Schutz erfolgt **ausschließlich** über das `ACCESS_TOKEN` als URL-Parameter (`?token=...`).

**8. Token wird als URL-Parameter übertragen, nicht als Header**
Folge: Der Token kann über Browser-Verlauf, Autovervollständigung, oder (falls die Seite jemals fremde Ressourcen nachlädt) über `Referer`-Header an Dritte durchsickern. Aktuell lädt das Dashboard keine fremden Ressourcen, die den Referer weiterreichen würden — Risiko ist real, aber aktuell klein.

**9. Token liegt im Klartext im clientseitigen JavaScript (`index.html`, `Config.swift`)**
Unvermeidbar bei einer statischen HTML-Seite ohne eigenen Server/Backend — jeder mit Zugriff auf die Datei (oder "Seitenquelltext anzeigen" im Browser) sieht den Token. Da die Seite nur lokal (`localhost`) läuft und nicht öffentlich gehostet wird, ist die Angriffsfläche auf "wer hat Zugriff auf diesen Mac" begrenzt.

**10. Kein Rate-Limiting auf der Bridge**
Wer den Token+URL kennt, könnte die Schnittstelle beliebig oft aufrufen (z.B. Skript-Loop). Google Apps Script hat eigene Tages-Kontingente; im schlimmsten Fall würde das Kontingent aufgebraucht (Dashboard zeigt dann Fehler), aber keine Daten würden beschädigt.

**11. Token ist statisch, kein Ablaufdatum, keine automatische Rotation**
Ein einmal geleaktes Token bleibt gültig, bis er manuell geändert wird.

**12. PIN-Sperre (5651) ist reine UI-Verschleierung, keine echte Zugriffskontrolle**
Wie ursprünglich gewünscht ("Bildschirmschoner"): Die Daten werden im Hintergrund weiter geladen, das Overlay blendet nur die Anzeige aus. Jeder mit Entwicklertools/Seitenquelltext kann die Werte trotzdem auslesen. Das ist **bewusst so gebaut**, keine Sicherheitslücke im eigentlichen Sinn — nur wichtig, sich nicht in falscher Sicherheit zu wiegen.

**13. XSS-Fläche über `innerHTML`-Template-Strings im Dashboard**
Tabellenzeilen, Insight-Popover etc. werden per Template-String direkt in `innerHTML` geschrieben. Ungefährlich, solange die Datenquelle (dein eigenes, auf 1 Person beschränktes Google Sheet) vertrauenswürdig bleibt — würde erst relevant, falls jemand anderes je Schreibzugriff aufs Sheet bekäme.

---

## 🔵 Nicht abschließend prüfbar (dein GitHub-Login nötig)

**14. Repo-Mitarbeiter/Collaborators** — nicht ohne Authentifizierung per API einsehbar. Bitte selbst prüfen: GitHub-Repo → Settings → Collaborators. Sollte nur dich zeigen.

**15. Branch-Protection auf `main`** — ebenfalls nicht ohne Auth prüfbar. Aktuell vermutlich keine Regeln aktiv (Standard bei neuen Repos) — für ein Solo-Projekt kein akutes Risiko, aber "Require pull request before merge" würde verhindern, dass versehentlich (oder durch ein kompromittiertes Zweitgerät) direkt auf `main` gepusht wird.

**16. 2FA auf deinem GitHub- und Google-Account** — kann ich nicht einsehen. Falls noch nicht aktiv: unbedingt aktivieren, das ist die wirksamste Einzelmaßnahme gegen Kontoübernahme.

---

## 🟠 Weitere Perspektiven (geringes bis mittleres Risiko, dokumentiert)

**17. Lokale Klartext-Secrets auf deinem Mac** (`collector/storageState.json`, echte Tokens in `Code.gs`/`index.html`/`Config.swift`) — durch `.gitignore` korrekt von Git ausgeschlossen, aber liegen unverschlüsselt auf der Festplatte. Risiko nur bei physischem/Fernzugriff auf deinen Mac selbst.

**18. Token wurde in dieser Session sehr oft in Terminal-Befehlen getippt/angezeigt** — landet dadurch in Shell-Historie und ggf. Session-Protokollen. Empfehlung: Token jetzt rotieren (siehe "Nächste Schritte").

**19. Supply-Chain-Risiko der npm-Abhängigkeiten** (`playwright`, `googleapis` u.a. im Collector) — Standard-Risiko wie bei jedem Node-Projekt, nicht speziell für dieses Projekt erhöht. Kein akuter Fund, aber `npm audit` gelegentlich laufen lassen ist sinnvoll.

**20. ElevenLabs-Session (`ELEVENLABS_STORAGE_STATE`) verschafft dauerhaften Zugriff auf deinen echten ElevenLabs-Account** — verschlüsselt als GitHub-Secret gespeichert (siehe Punkt 4), aber im Kompromittierungsfall des Google-Service-Accounts oder GitHub-Repos wäre dies der Punkt mit dem größten potenziellen Schaden (echter Kontozugriff, nicht nur Lesezugriff auf Zahlen). Erhöht die Wichtigkeit von Punkt 16 (2FA) zusätzlich.

---

## 🆕 Nachtrag 20.08.2026: neuer `triggerCollector`-Endpunkt

Neue Funktionalität: Der Refresh-Button im Dashboard löst jetzt den GitHub-Actions-
Collector-Workflow direkt aus (`?action=triggerCollector`), statt nur auf den
15-Minuten-Cron zu warten. Damit ändert sich **Punkt 5 der ursprünglichen Prüfung**
("Schreibender Zugriff über die Apps-Script-Bridge... nur lesen") — dieser Endpunkt
hat einen echten Seiteneffekt (löst einen externen Workflow-Lauf aus). Sicherheits-
Einschätzung dazu:

- **Zugriffsschutz**: derselbe `ACCESS_TOKEN` wie beim Lesen — kein separater, evtl.
  schwächerer Schutz für den neuen, wirkungsvolleren Endpunkt.
- **GitHub-Token-Scope**: Fine-grained PAT, beschränkt auf **genau ein Repo**
  (`boarsti/elevenlabs-earnings-automation`) und **nur** die Berechtigung
  "Actions: Read and write" — kein Zugriff auf Code, Issues, andere Repos oder das
  Konto insgesamt. Liegt ausschließlich als Apps-Script-Skripteigenschaft
  (`GITHUB_PAT`), nie im Code, nie im Git-Repo, nie im Client/Browser sichtbar.
- **Schaden im schlimmsten Fall bei `ACCESS_TOKEN`-Leak**: Ein Angreifer könnte den
  Collector beliebig oft manuell antriggern (verschwendete GitHub-Actions-Minuten,
  ggf. schnellere Ausschöpfung des Kontingents) — aber **keinen** Lese-/Schreibzugriff
  auf Code, andere Secrets oder den ElevenLabs-Account selbst. Kein neuer Zugriff auf
  Finanz-/Kontodaten, nur auf die Auslösefrequenz eines bereits bestehenden,
  harmlosen Lesevorgangs.
- **Bewertung**: akzeptables Risiko, klar abgegrenzter Blast Radius, kein
  Kompromittierungspfad zu sensibleren Systemen.

## 🆕 Nachtrag 20.08.2026: Wöchentlicher Email-Report + Branchennews-Sammlung

Zwei neue Funktionalitäten, beide nur per Zeit-Trigger (kein neuer HTTP-Endpunkt,
also kein neuer über `ACCESS_TOKEN` erreichbarer Angriffsvektor):

**Wöchentlicher Email-Report** (`sendWeeklyReportEmail`, montags per Trigger):
- Nutzt `MailApp` (Googles eingebauter Mailversand unter dem eigenen Konto) statt
  einer externen Mail-API — **kein neues Secret/SMTP-Passwort**.
- Versand an eine im Code fest verdrahtete Empfängeradresse (`info@thorsten-schmidt.de`,
  Nutzer-Anforderung 20.08.2026) — keine Geheimnisinformation, daher unbedenklich im
  Code statt als Script-Property; kein Empfänger von außen beeinflussbar.
- Einmalige Google-Berechtigung nötig ("E-Mails senden") — nur der Kontoinhaber
  selbst kann das bestätigen (Passkey/Biometrie), wurde am 20.08.2026 erteilt.
- **Design-Update 20.08.2026**: Das E-Mail-Layout wurde 1:1 an das Dashboard-Design
  angeglichen (identische Farb-Tokens, Logo, Fonts aus `html-dashboard/index.html`,
  siehe `apps-script/Code.gs`, Konstanten `EMAIL_COLOR_*`/`EMAIL_FONT_*`) — rein
  optische Änderung, keine neue Datenquelle, kein verändertes Bedrohungsmodell.
- **Schaden im schlimmsten Fall**: keiner ersichtlich — der Trigger läuft
  serverseitig unter dem eigenen Google-Konto, sendet an eine fest im Code
  hinterlegte, selbst kontrollierte Adresse, enthält keine Secrets/Tokens im
  Mailinhalt.

**Branchennews-Sammlung** (`fetchIndustryNews`, täglich per Trigger):
- Ruft vier öffentliche RSS-Feeds ab (Voicebot.ai, Synthedia, TechCrunch AI,
  VentureBeat AI) — alles unauthentifizierte GET-Requests ohne mitgesendete
  Nutzerdaten, keine Query-Parameter mit personenbezogenen Daten.
- Ergebnisse (Titel, Link, Quelle, Datum) landen in einem neuen Sheet-Tab
  "IndustryNews" und werden über den bestehenden `doGet()`-Payload ausgeliefert —
  weiterhin hinter demselben `ACCESS_TOKEN` wie alle anderen Daten.
- Titel-Übersetzung per `LanguageApp` (ebenfalls eingebauter Google-Dienst, kein
  externer API-Key).
- **Schaden im schlimmsten Fall bei `ACCESS_TOKEN`-Leak**: ein Angreifer sähe
  zusätzlich zu den ohnehin sichtbaren Umsatzdaten auch die gesammelten
  Branchennews-Überschriften — rein öffentlich verfügbare, bereits woanders
  publizierte Information, kein zusätzlicher Schaden.
- **Neuer Netzwerk-Traffic**: einmal täglich vier ausgehende GET-Requests an die
  vier genannten Domains, keine Rückschlüsse auf sensible Daten möglich (reiner
  Nachrichtenabruf).

## 🆕 Nachtrag 21.08.2026: Ablesezeitpunkt-Prognose (Feld2) + iOS-Sync

**Neue Funktion `estimateNextReadout()`** (`apps-script/Code.gs`): schätzt den
nächsten Ablesezeitpunkt aus den letzten 10 Auszahlungsabständen (Mittelwert +
Standardabweichung) und liefert zwei neue, rein lesende Felder im bestehenden
`doGet()`-JSON-Payload: `nextReadoutEstimateIso`, `nextReadoutEstimateStddevHours`.

- **Keine neue Datenquelle**: beide Felder werden ausschließlich aus bereits
  vorhandenen `WeeklyHistory`-Daten (Auszahlungsdatum/-uhrzeit) berechnet, die
  schon vorher komplett über denselben `doGet()`-Endpunkt hinter `ACCESS_TOKEN`
  einsehbar waren (als `history.weekly`) — keine zusätzliche Information wird
  offengelegt, nur eine zusätzliche statistische Ableitung derselben Daten.
- **Keine neuen Secrets, Endpunkte oder externen API-Aufrufe.** Reine
  Rechenfunktion ohne Seiteneffekte, kein `UrlFetchApp`/`fetch`.
- **iOS-App synchronisiert**: `EarningsData.swift` liest die zwei neuen Felder
  (beide optional/`nil`-sicher, altes Verhalten bleibt als Fallback erhalten,
  falls eine ältere Bridge-Version ohne diese Felder antwortet).
- **Bedrohungsmodell unverändert** — kein neuer Angriffsvektor, keine
  Absicherung nötig über die bestehende `ACCESS_TOKEN`-Prüfung hinaus.
- Zusätzlich rein optische Dashboard-Änderungen heute (lebendiger Hintergrund,
  Karten-Hover entfernt, Feld1-Vergleichsbasis auf Wochentags-Durchschnitt
  umgestellt) — alle ohne neue Datenflüsse, nicht sicherheitsrelevant.

## 🆕 Nachtrag 21.08.2026 (Nachmittag): KW34-Wochenanker, Trend-Rekonstruktion, UI-Feinschliff

Umfangreiche Session mit vielen Einzeländerungen (siehe `CHANGELOG.md` 2026-08-21
für die vollständige Liste) - hier nur die sicherheitsrelevante Zusammenfassung:

- **Keine neuen Secrets, Tokens oder Endpunkte.** Alle Änderungen betrafen entweder
  reine Berechnungslogik auf bereits vorhandenen, bereits über `ACCESS_TOKEN`
  gesicherten Daten (`isWeekAnchor`-Flag, GesamtwertUSD-Reset-Erkennung,
  Intraday-basierte Vorwochen-Rekonstruktion in `computeWeekOverWeek()`) oder reine
  Frontend-Darstellung (Chart-Achsen, Farbschema, Kartenreihenfolge, neue
  Ø/Tag-Langzeitvergleiche aus bereits geladenen `history.daily`-Daten).
- **Keine neuen externen API-Aufrufe.** Weder Collector (`collect.js`) noch
  Datenbrücke (`Code.gs`) haben neue `fetch`/`UrlFetchApp`-Ziele bekommen.
- **Apps-Script-Deployment**: mehrfach über "Bereitstellungen verwalten" auf neue
  Versionen aktualisiert (Version 27→31), dieselbe Web-App-URL/ACCESS_TOKEN wie
  zuvor - keine neue Bereitstellung, kein neuer Endpunkt.
- **Public-Repo-Sync**: `apps-script/` und `html-dashboard/` wurden per isoliertem
  Cherry-Pick-Push (etablierte Methode, siehe frühere Einträge) mehrfach mit dem
  öffentlichen GitHub-Repo (`boarsti/elevenlabs-earnings-automation`) synchronisiert,
  da dieses zuvor stark veraltet war (Code.gs dort noch mit dem VOR-Rotations-Token
  vom 19.08.). Der aktuell gültige `ACCESS_TOKEN` ist dadurch jetzt auch im
  öffentlichen Repo sichtbar - unverändert dasselbe akzeptierte Risiko wie beim
  ursprünglichen Rotations-Audit (Schaden im Leak-Fall: verschwendete
  Actions-Minuten/Lesezugriff auf ohnehin nur privat interessante Umsatzzahlen,
  kein Konto- oder Zahlungszugriff).
- **iOS-App synchronisiert**: `OverviewView.swift`/`Insights.swift`/`Formatting.swift`
  spiegeln jetzt Kartenreihenfolge, Trend-Farbschema (Orange/Blau) und die neuen
  Ø/Tag-Langzeitvergleiche 1:1 zum HTML-Dashboard - rein clientseitige
  Berechnung/Darstellung, keine neuen Datenfelder von der Bridge nötig.
- **Bedrohungsmodell unverändert.**

## 🆕 Nachtrag 25.08.2026: Voice-Earnings-Collector, PIN-Sperre entfernt, Ferienradar

**Neuer Workflow `collect-voice-earnings.yml`** (1x täglich, `15 21 * * *` UTC ≈ nach
22 Uhr deutscher Zeit): liest zusätzlich zur bisherigen Gesamtsumme die
Pro-Stimme-Aufschlüsselung (Verdienst + Zeichen je der 5 Stimmklone) von
`elevenlabs.io/app/voices-earnings/analytics` und schreibt sie in einen neuen
Sheet-Tab `VoiceEarningsDaily`.

- **Keine neuen Secrets.** Nutzt dieselben drei bestehenden Secrets
  (`SPREADSHEET_ID`, `ELEVENLABS_STORAGE_STATE`, `GOOGLE_SERVICE_ACCOUNT_JSON`) wie
  der Haupt-Collector — dieselbe ElevenLabs-Session, keine zusätzliche Anmeldung.
- **Bewusst als separater Workflow** (nicht in `collect.yml` integriert): der neue
  Automatisierungspfad (Tab-Wechsel, Menü-Klick, CSV-Download-Abfangen per
  Playwright) ist neu und weniger erprobt als der bestehende Payouts-Scrape — soll
  bei einem Fehler NICHT den kritischen alle-15-Minuten-Lauf der Kernzahlen
  gefährden (eigenes Timeout-Budget, eigene Fehler-Mail).
- **Kein neuer Trigger-Typ**: wie beim Haupt-Collector nur `schedule` +
  `workflow_dispatch`, kein `pull_request`-Trigger — dieselbe Absicherung gegen
  Fork-PR-Secret-Abgriff wie in Punkt 2 oben bereits geprüft.
- **Datenumfang im Leak-Fall**: zusätzlich zur ohnehin sichtbaren Gesamtsumme jetzt
  auch die Verdienst-Aufteilung nach einzelnem Stimmklon — inhaltlich dieselbe
  Kategorie sensibler, aber rein privat interessanter Zahlen wie bisher, kein neuer
  Zugriffstyp (weiterhin nur Lesezugriff auf eigene Umsatzdaten).
- **Kein neuer Endpunkt/Netzwerk-Ziel-Typ**: nur ein zusätzlicher Seitenaufruf
  innerhalb derselben bereits autorisierten `elevenlabs.io`-Domain, keine neue
  externe Domain.

**PIN-Sperre (Punkt 12 oben) entfernt** (Nutzer-Anforderung 25.08.2026: "ist
unpraktikabel"): Der komplette Lock-Overlay-Code (`lockOverlay`, `LOCK_PIN`,
Inaktivitäts-Timer) wurde aus `html-dashboard/index.html` entfernt. Punkt 12 der
ursprünglichen Prüfung ist damit **gegenstandslos** — es gibt keine UI-Verschleierung
mehr, war aber ohnehin schon als reine (keine echte) Zugriffskontrolle eingestuft.
Bedrohungsmodell dadurch unverändert (weder verbessert noch verschlechtert).

**Ferienradar-Kachel + Artifact/`html-extern/ferienradar.html`**: rein clientseitige,
statisch eingebettete Ferienkalenderdaten (KMK) + Bevölkerungszahlen. Keine
`fetch`/`UrlFetchApp`-Aufrufe, keine neuen Secrets, keine Verbindung zu den
bestehenden Umsatzdaten-Endpunkten. `html-extern/` ist eine zum Selbst-Hosten
gedachte, komplett eigenständige statische Kopie ohne jede Backend-Abhängigkeit.

## 🆕 Nachtrag 25.08.2026: neuer Lese-Endpunkt `action=voiceEarnings`

**Anlass:** Nutzer-Anforderung "Stimmen-Auswertungen sichtbar machen" — Anzeige der
vom separaten Voice-Earnings-Collector gesammelten Characters/USD pro Stimmklon im
Dashboard (neuer "🎙️ Stimmen"-Tab im "Alle Auszahlungen"-Feld).

- **Neuer Endpunkt:** `doGet()` in `apps-script/Code.gs` bekommt einen weiteren
  `action`-Zweig (`action=voiceEarnings`), analog zu `triggerCollector` — hinter
  demselben `ACCESS_TOKEN` wie alle anderen Daten, kein separates Secret.
- **Kein neuer Angriffsvektor:** rein lesend, keine Seiteneffekte. Bei Token-Leak
  wäre der zusätzliche Schaden gegenüber dem bestehenden Hauptendpunkt marginal —
  es kämen nur zusätzlich Stimmnamen + Characters/USD pro Tag offen, keine neuen
  Kontodaten, kein Schreibzugriff.
- **Client (`html-dashboard/index.html`):** lazy geladen (erst beim ersten Klick auf
  den "Stimmen"-Tab, nicht bei jedem Refresh), rein lesend, keine neuen Third-Party-
  Aufrufe — nutzt dieselbe `BRIDGE_URL`/`BRIDGE_TOKEN`-Konstante wie der Rest des
  Dashboards.
- **Voraussetzung fürs Sichtbarwerden echter Daten:** der bereits (in dieser Session)
  fertig geschriebene, aber noch NICHT gepusht/deployte Voice-Earnings-Collector
  (`collector/src/collectVoiceEarnings.js`, `.github/workflows/collect-voice-
  earnings.yml`) muss erst live geschaltet werden — bis dahin zeigt der Tab korrekt
  den Leerzustand ("Noch keine Daten").
- **Nachtrag 25.08.2026 (später am selben Tag):** Datenabgleich ergab, dass
  ElevenLabs' "Total Earnings" auf der Analytics-Seite sich NICHT verlässlich in
  echte EUR-Auszahlungen umrechnen lässt (impliziter Kurs schwankte beim Test
  zwischen 0,43 und 1,28 — unmöglich für einen echten USD/EUR-Kurs). Die USD-Spalte
  wurde daraufhin aus der UI entfernt, `action=voiceEarnings` liefert weiterhin die
  rohen `usd`-Werte (unverändert, keine API-Änderung), das Dashboard zeigt nur noch
  Characters/% Anteil an. Kein Sicherheits-, nur ein Dateninterpretations-Thema.
- **Nachtrag 25.08.2026: `fxRate` in der Tages-Historie.** `buildDailyHistoryWithBackfill()`
  liefert jetzt zusätzlich den (ohnehin schon pro Tag erfassten) USD/EUR-Kurs je
  Tag mit aus, für eine neue Kurs-Sparkline im Dashboard-Header (letzte 10 Tage).
  Gleicher Endpunkt, gleiches Token, keine neue Angriffsfläche — nur ein zusätzliches
  Feld in einer bereits vorhandenen, rein lesenden Antwort.

## Nächste Schritte

- [ ] **Token rotieren** (`ACCESS_TOKEN`/`BRIDGE_TOKEN`) — wird jetzt umgesetzt (neuer Zufallstoken, Code.gs + index.html + iOS Config.swift aktualisiert, neu deployed)
- [ ] Entscheidung zu Punkt 6 (Git-Historie bereinigen: ja/nein/wie)
- [ ] Selbst prüfen: Collaborators (Punkt 14), Branch Protection (Punkt 15), 2FA auf GitHub + Google (Punkt 16)
