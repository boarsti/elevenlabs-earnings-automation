# ElevenLabs Einnahmen App — Projektregeln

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

## Projektstruktur

Siehe `README.md` (Root) für die Komponenten-Übersicht (Collector, Apps-Script-
Bridge, HTML-Dashboard, iOS-App) und `docs/superpowers/specs/` für die
ursprüngliche Design-Dokumentation.
