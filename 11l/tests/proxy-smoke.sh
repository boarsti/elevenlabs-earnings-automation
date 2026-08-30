#!/usr/bin/env bash
# Lokaler Smoke-Test für Proxy + Cookie-Login gegen die echte Brücke.
# Voraussetzung: PHP-CLI und 11l/config.php mit echten Werten.
# Passwort (für die authentifizierten Prüfungen) via Argument oder $ELEVEN_PW:
#   bash tests/proxy-smoke.sh 'DEIN_PASSWORT'
# Ohne Passwort werden nur die unauthentifizierten Prüfungen ausgeführt.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"   # .../11l
ROOT="$(dirname "$DIR")"                                  # Repo-Wurzel (Server-Root-Analog)
PORT=8787
BASE="http://127.0.0.1:${PORT}/11l"                       # die App wohnt unter /11l/ (Cookie-Path)
PW="${1:-${ELEVEN_PW:-}}"
JAR="$(mktemp)"
fail=0

rm -rf "$DIR/.rl"                                         # Rate-Limit-Zähler vor dem Lauf leeren
php -S "127.0.0.1:${PORT}" -t "$ROOT" >/dev/null 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null || true; rm -f "$JAR"; rm -rf "$DIR/.rl"' EXIT
sleep 1

echo "1) ohne Cookie -> 11l.php gibt HTTP 401 {\"error\":\"auth\"}"
out=$(curl -s -o /tmp/11l_401.txt -w '%{http_code}' "${BASE}/11l.php")
[ "$out" = "401" ] || { echo "  FAIL: Status $out"; fail=1; }
grep -q '"error":"auth"' /tmp/11l_401.txt || { echo "  FAIL: falscher Body"; fail=1; }

echo "2) auth.php per GET -> HTTP 405"
out=$(curl -s -o /dev/null -w '%{http_code}' "${BASE}/auth.php")
[ "$out" = "405" ] || { echo "  FAIL: Status $out"; fail=1; }

echo "3) auth.php mit falschem Passwort -> HTTP 401 {\"ok\":false}"
out=$(curl -s -o /tmp/11l_bad.txt -w '%{http_code}' -X POST -d 'password=falsch-xyz' "${BASE}/auth.php")
[ "$out" = "401" ] || { echo "  FAIL: Status $out"; fail=1; }
grep -q '"ok":false' /tmp/11l_bad.txt || { echo "  FAIL: falscher Body"; fail=1; }

if [ -n "$PW" ]; then
  echo "4) Login mit korrektem Passwort -> Cookie gesetzt"
  out=$(curl -s -o /tmp/11l_login.txt -w '%{http_code}' -c "$JAR" -X POST \
        --data-urlencode "password=${PW}" "${BASE}/auth.php")
  { [ "$out" = "200" ] && grep -q '"ok":true' /tmp/11l_login.txt \
      && grep -q '11l_session' "$JAR"; } || { echo "  FAIL: Login (Status $out)"; fail=1; }

  echo "5) mit Cookie: Hauptdaten HTTP 200 + JSON-Objekt"
  out=$(curl -s -o /tmp/11l_main.json -w '%{http_code}' -b "$JAR" "${BASE}/11l.php")
  [ "$out" = "200" ] || { echo "  FAIL: Status $out"; fail=1; }
  head -c1 /tmp/11l_main.json | grep -q '{' || { echo "  FAIL: kein JSON-Objekt"; fail=1; }

  echo "6) mit Cookie: action=voiceEarnings HTTP 200"
  out=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR" "${BASE}/11l.php?action=voiceEarnings")
  [ "$out" = "200" ] || { echo "  FAIL: Status $out"; fail=1; }

  echo "7) mit Cookie: ungültige action -> HTTP 400"
  out=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR" "${BASE}/11l.php?action=pwnage")
  [ "$out" = "400" ] || { echo "  FAIL: Status $out"; fail=1; }

  echo "8) Brücken-Token taucht in der Antwort NICHT auf"
  tok=$(php -r 'require "'"$DIR"'/config.php"; echo defined("BRIDGE_TOKEN") ? BRIDGE_TOKEN : "";' 2>/dev/null || echo "")
  if [ -n "$tok" ] && grep -qF "$tok" /tmp/11l_main.json; then
    echo "  FAIL: Token in Antwort"; fail=1
  fi
else
  echo "(4-8 übersprungen: kein Passwort übergeben)"
fi

[ "$fail" = "0" ] && echo "ALLE OK" || { echo "FEHLER"; exit 1; }
