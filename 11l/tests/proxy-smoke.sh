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
