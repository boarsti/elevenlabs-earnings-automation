# ElevenLabs Einnahmen App — Projektregeln

## 🇩🇪 Kommunikationssprache — IMMER Deutsch

**Nutzer-Feedback (20.08.2026):** Nach Kontext-Zusammenfassungen/Kompaktierung
("Terminal-Zusammenfassungen") ist die Kommunikation mehrfach unbeabsichtigt auf
Englisch umgesprungen. Das darf nicht passieren, auch nicht zwischendurch bei
Status-Updates oder Tool-Kommentaren.

**Deshalb: in diesem Repo IMMER auf Deutsch kommunizieren** - alle Chat-Antworten,
Status-Updates und Zwischenkommentare, ausnahmslos und dauerhaft, auch nach einem
Neustart des Chats oder einer Kontext-Kompaktierung mitten in der Session. Englisch
nur dort, wo es fachlich zwingend ist (z.B. Code, Variablennamen, Terminal-Befehle
selbst).

## ⚠️ Git-Sicherheit — VOR JEDER destruktiven Git-Operation lesen

**Vorfall (19.08.2026):** Ein `git-filter-repo --force`-Lauf (zum Entfernen privater
Dateien aus der Historie) hat rund 10 Stunden uncommitete Dashboard-Arbeit
kommentarlos verworfen. `git-filter-repo` verlangt einen sauberen Arbeitsbaum und
setzt den Working Tree auf den letzten Commit zurück — alles Uncommitete war weg,
ohne Warnung, ohne Backup. Ein Teil der verlorenen Arbeit musste mühsam aus den
Sitzungsprotokollen rekonstruiert werden (siehe Commits vom 20.08.2026).

**Deshalb zwingend, bevor `git filter-repo`, `git reset --hard`, `git checkout --`,
`git clean -f`, `git stash drop`, oder jede andere Operation läuft, die den
Arbeitsbaum überschreiben/zurücksetzen könnte:**

1. `git status` prüfen — gibt es uncommitete Änderungen (auch an Dateien, die
   gerade nicht im Fokus der aktuellen Aufgabe stehen)?
2. Falls ja: **zuerst committen** (auch als Zwischenstand/WIP-Commit) — niemals
   nur stashen, wenn danach eine Operation folgt, die den Stash-Ref selbst
   gefährden könnte (z.B. `filter-repo` räumt auch den Reflog/Stash auf).
3. Erst danach die eigentliche (destruktive) Operation ausführen.
4. Direkt danach `git log --oneline -5` + `git status` zeigen, um zu bestätigen,
   dass nichts verloren ging.

**Bei sehr langen Arbeits-Sessions (mehrere Stunden, viele Feature-Iterationen):**
Lieber öfter in kleinen, funktionsfähigen Schritten committen, statt stundenlang
uncommitet weiterzuarbeiten. Ein Zwischenstand-Commit kostet nichts und ist die
einzige echte Versicherung gegen genau diesen Fehler.

## 🔒 Sicherheits-Check — bei JEDER Änderung, dauerhaft, nicht nur auf Nachfrage

**Nutzer-Anforderung (20.08.2026):** Sicherheit gegen Hacker-/Fremdzugriff muss bei
jedem Schritt automatisch mitgedacht werden, ohne dass der Nutzer das jedes Mal neu
einfordern muss. Diese Regel gilt für jede künftige Session in diesem Repo, auch nach
einem Neustart des Chats.

**Konkret, bei jeder Änderung an Code.gs, dem Dashboard, der iOS-App oder dem
Collector:**

1. **Neue Secrets/Tokens?** Niemals im Code, niemals im Client (HTML/JS/Swift) sichtbar
   - nur in Apps-Script-Skripteigenschaften (`PropertiesService`) oder GitHub Secrets.
   Vor dem Commit kurz grep-pen, dass kein echter Token/Key im Diff steht.
2. **Neue Endpunkte/Funktionen mit Seiteneffekten?** (z.B. der `triggerCollector`-
   Endpunkt vom 20.08.2026, der einen externen GitHub-Workflow auslöst) - genauso wie
   die Datenabfrage hinter `ACCESS_TOKEN` absichern, nie ungeschützt erreichbar machen.
   Prüfen: Was ist der Schaden im schlimmsten Fall bei Token-Leak (hier: verschwendete
   Actions-Minuten, kein Datenverlust/Kontoübernahme) - und ist das akzeptabel?
3. **Neue externe API-Aufrufe (`UrlFetchApp`, `fetch`)?** Ziel-Domain, mitgesendete
   Daten und benoetigte Berechtigungen (OAuth-Scopes) kurz nennen. Verwendete Tokens
   so eng wie moeglich scopen (siehe GitHub PAT vom 20.08.2026: nur "Actions: Read and
   write" auf genau ein Repo, sonst nichts).
4. **Nach jeder sicherheitsrelevanten Änderung:** kurzer Satz im Commit oder Chat, was
   sich am Bedrohungsmodell geändert hat - nicht nur "funktioniert", sondern auch
   "das ist der neue Angriffsvektor, das ist die Absicherung dagegen".
5. **Größere Änderungen (neue Endpunkte, neue Tokens, neue Datenflüsse):** kurzen
   Eintrag in `docs/security/` ergänzen (siehe `2026-08-19-security-audit.md` als
   Vorlage) statt nur im Commit zu erwähnen - Commits verschwinden aus dem Blick,
   die Audit-Datei ist der bleibende Überblick.

Diese Datei (CLAUDE.md) wird bei jeder Session in diesem Verzeichnis automatisch
geladen - die Regel muss also nicht erneut eingefordert werden.

## Projektstruktur

Siehe `README.md` (Root) für die Komponenten-Übersicht (Collector, Apps-Script-
Bridge, HTML-Dashboard, iOS-App), `docs/superpowers/specs/` für die ursprüngliche
Design-Dokumentation, `docs/security/` für Sicherheits-Audits und `CHANGELOG.md` für
eine chronologische Übersicht aller nennenswerten Änderungen.
