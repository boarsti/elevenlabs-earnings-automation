#!/usr/bin/env python3
"""
forecast_check.py - Phase 3 Forecast-Monitoring (11.12.2026)
Laeuft nach jedem Collector-Run, schreibt Ist-Wert und ggf. Claude-Interpretation
in den Forecast_Tracking-Tab via Bridge-Endpunkt.

Benoetigt GitHub Secrets: BRIDGE_URL, BRIDGE_TOKEN, ANTHROPIC_API_KEY
"""
import json
import os
import sys
import urllib.request
import urllib.parse
from datetime import date, timedelta

# Prognose-Werte v1 (deckungsgleich mit FORECAST_2027_V1 in Code.gs und FC_2027_MONTHS in index.html)
# Aenderungen hier muessen auch dort nachgezogen werden.
MONTHLY_FORECAST = {
    "2027-01": (1850, 2350, 3350),
    "2027-02": (2400, 3100, 4350),
    "2027-03": (1950, 2500, 3500),
    "2027-04": (1750, 2250, 3150),
    "2027-05": (2050, 2650, 3700),
    "2027-06": (2000, 2600, 3650),
    "2027-07": (2150, 2750, 3850),
    "2027-08": (1700, 2250, 3100),
    "2027-09": (2250, 2900, 4100),
    "2027-10": (2600, 3350, 4700),
    "2027-11": (3500, 5500, 7750),
    "2027-12": (3250, 5200, 7250),
}
WEEKS_PER_MONTH = 4.333


def fetch_json(url, headers=None, data=None, timeout=20):
    req = urllib.request.Request(url, data=data, headers=headers or {})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def main():
    bridge_url = os.environ.get("BRIDGE_URL", "").rstrip("/")
    bridge_token = os.environ.get("BRIDGE_TOKEN", "")
    anthropic_key = os.environ.get("ANTHROPIC_API_KEY", "")
    summary_file = os.environ.get("GITHUB_STEP_SUMMARY", "")

    if not bridge_url or not bridge_token:
        print("BRIDGE_URL oder BRIDGE_TOKEN fehlen - Schritt uebersprungen.")
        print("Bitte BRIDGE_URL und BRIDGE_TOKEN als GitHub Secrets hinterlegen.")
        return

    today = date.today()
    week_start = today - timedelta(days=today.weekday())  # letzter Montag
    month_key = week_start.strftime("%Y-%m")
    kw = week_start.isocalendar()[1]

    # Nur 2027-Wochen tracken
    if not month_key.startswith("2027"):
        print(f"Woche {week_start} ist noch nicht in 2027 - Schritt uebersprungen.")
        _write_summary(summary_file, week_start, kw, 0.0, 0.0, 0.0, "ausstehend", "")
        return

    base_url = f"{bridge_url}?token={urllib.parse.quote(bridge_token)}"

    # 1. Aktuelle Wochen-Einnahmen vom Bridge-Endpunkt lesen (Standard-Endpunkt)
    try:
        summary_data = fetch_json(base_url)
    except Exception as exc:
        print(f"Bridge-Fehler beim Lesen der Wochen-Einnahmen: {exc}")
        sys.exit(1)

    week_usd = float(summary_data.get("thisWeekUsdNet") or 0)
    fx = float(summary_data.get("fxRateUsdEur") or 0.9)
    actual_eur = round(week_usd * fx, 2)

    # 2. Forecast-Werte fuer diese Woche (Monatsbudget / WEEKS_PER_MONTH)
    fc_tuple = MONTHLY_FORECAST.get(month_key, (0, 0, 0))
    fc_base = round(fc_tuple[1] / WEEKS_PER_MONTH, 2)
    deviation_pct = round(
        ((actual_eur - fc_base) / fc_base * 100) if fc_base > 0 else 0.0, 1
    )
    is_anomaly = abs(deviation_pct) > 20

    # 3. Bestehenden Kommentar lesen (um ihn zu erhalten falls kein neuer generiert wird)
    existing_comment = ""
    try:
        fc_data = fetch_json(f"{base_url}&action=forecastTracking")
        for w in fc_data.get("weeks", []):
            ws = str(w.get("week_start", ""))[:10]
            if ws == str(week_start):
                existing_comment = w.get("comment", "")
                break
    except Exception as exc:
        print(f"forecastTracking-Lese-Fehler (nicht kritisch): {exc}")

    # 4. Claude-Interpretation generieren:
    #    - Einmal pro Woche wenn noch kein Kommentar (erster Eintrag fuer diese Woche)
    #    - Zusaetzlich bei Anomalie (Abweichung > +-20%), auch wenn Kommentar vorhanden
    new_comment = existing_comment
    should_interpret = anthropic_key and (not existing_comment or is_anomaly)
    if should_interpret:
        anomaly_hint = " ACHTUNG: Deutliche Abweichung." if is_anomaly else ""
        prompt = (
            f"KW{kw} {week_start}: Einnahmen {actual_eur:.2f} EUR, "
            f"Prognose-Basis {fc_base:.2f} EUR, Abweichung {deviation_pct:+.1f}%.{anomaly_hint} "
            "Gib eine sachliche, knappe Einordnung in genau 2 deutschen Saetzen."
        )
        try:
            resp = fetch_json(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": anthropic_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                data=json.dumps({
                    "model": "claude-haiku-5-5",
                    "max_tokens": 150,
                    "messages": [{"role": "user", "content": prompt}],
                }).encode(),
                timeout=30,
            )
            new_comment = resp["content"][0]["text"].strip()
            print(f"Claude-Interpretation generiert ({len(new_comment)} Zeichen)")
        except Exception as exc:
            print(f"Claude-API-Fehler (nicht kritisch): {exc}")
            new_comment = existing_comment  # behalte bestehenden Kommentar bei Fehler

    # 5. Ist-Daten in Forecast_Tracking-Tab schreiben
    write_params = urllib.parse.urlencode(
        {
            "action": "writeForecastActual",
            "week_start": str(week_start),
            "actual_eur": actual_eur,
            "comment": new_comment[:250],  # Spalte hat praktische Laengenbeschraenkung
        }
    )
    try:
        result = fetch_json(f"{base_url}&{write_params}")
        print(f"writeForecastActual: {result}")
    except Exception as exc:
        print(f"Schreib-Fehler Forecast_Tracking: {exc}")
        sys.exit(1)

    status = "ANOMALIE (>20%)" if is_anomaly else "normal"
    print(f"Forecast KW{kw} / {week_start}: {actual_eur:.2f} EUR | {deviation_pct:+.1f}% | {status}")

    _write_summary(summary_file, week_start, kw, actual_eur, fc_base, deviation_pct, status, new_comment)


def _write_summary(path, week_start, kw, actual_eur, fc_base, deviation_pct, status, comment):
    if not path:
        return
    dev_icon = "🔴" if "ANOMALIE" in str(status) else ("⏳" if status == "ausstehend" else "✅")
    lines = [
        f"## {dev_icon} Forecast-Check KW{kw} / {week_start}\n",
        "| Kennzahl | Wert |",
        "|---|---|",
        f"| Ist-Wert | EUR {actual_eur:,.2f} |",
        f"| Prognose-Basis | EUR {fc_base:,.2f} |",
        f"| Abweichung | {deviation_pct:+.1f}% |",
        f"| Status | {status} |",
        "",
    ]
    if comment:
        lines.append(f"> **Interpretation:** {comment}")
        lines.append("")
    with open(path, "a", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
