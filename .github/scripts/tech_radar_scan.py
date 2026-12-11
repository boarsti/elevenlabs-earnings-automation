#!/usr/bin/env python3
"""
tech_radar_scan.py - Phase 5 Monatlicher Tech-Radar-Scan (11.12.2026)
Scannt ElevenLabs, Anthropic, OpenAI und Dt. Hoerbuch-Markt auf relevante Neuigkeiten,
bewertet via Claude Haiku und schreibt Eintraege in Tech_Radar-Tab via Bridge.

Benoetigt GitHub Secrets: BRIDGE_URL, BRIDGE_TOKEN, ANTHROPIC_API_KEY
"""
import json
import os
import re
import sys
import urllib.request
import urllib.parse
from datetime import date, datetime

SOURCES = [
    {
        "id": "elevenlabs_changelog",
        "url": "https://elevenlabs.io/changelog",
        "category": "Platform",
        "label": "ElevenLabs Changelog",
    },
    {
        "id": "anthropic_news",
        "url": "https://www.anthropic.com/news",
        "category": "KI-Modelle",
        "label": "Anthropic News",
    },
    {
        "id": "openai_tts",
        "url": "https://openai.com/api/pricing/",
        "category": "Competitor-TTS",
        "label": "OpenAI TTS Pricing",
    },
    {
        "id": "hoerbu_news",
        "url": "https://www.boersenblatt.net/themen/hoerbuch",
        "category": "Markt-DE",
        "label": "Boersenblatt Hoerbuch",
    },
]

MAX_CHARS_PER_SOURCE = 6000
MIN_RELEVANCE = "MITTEL"


def fetch_text(url: str, timeout: int = 20) -> str:
    headers = {
        "User-Agent": "Mozilla/5.0 (compatible; ElevenLabs-Radar/1.0)",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "de,en;q=0.9",
    }
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read(300_000)
            charset = r.headers.get_content_charset() or "utf-8"
            return raw.decode(charset, errors="replace")
    except Exception as exc:
        print(f"Fetch-Fehler {url}: {exc}")
        return ""


def strip_html(html: str) -> str:
    text = re.sub(r"<style[^>]*>.*?</style>", " ", html, flags=re.DOTALL | re.IGNORECASE)
    text = re.sub(r"<script[^>]*>.*?</script>", " ", text, flags=re.DOTALL | re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s{2,}", " ", text)
    return text.strip()


def call_claude(api_key: str, prompt: str, max_tokens: int = 400) -> str:
    data = json.dumps({
        "model": "claude-haiku-5-5",
        "max_tokens": max_tokens,
        "messages": [{"role": "user", "content": prompt}],
    }).encode()
    req = urllib.request.Request(
        "https://api.anthropic.com/v1/messages",
        data=data,
        headers={
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            resp = json.loads(r.read())
            return resp["content"][0]["text"].strip()
    except Exception as exc:
        print(f"Claude-API-Fehler: {exc}")
        return ""


def write_radar_entry(bridge_url: str, bridge_token: str, entry: dict) -> bool:
    params = urllib.parse.urlencode({
        "action": "writeTechRadar",
        "source": entry["source"][:100],
        "title": entry["title"][:200],
        "relevance": entry["relevance"],
        "category": entry["category"],
        "recommendation": entry["recommendation"][:300],
    })
    url = f"{bridge_url}?token={urllib.parse.quote(bridge_token)}&{params}"
    try:
        with urllib.request.urlopen(url, timeout=20) as r:
            result = json.loads(r.read())
            return result.get("ok", False)
    except Exception as exc:
        print(f"Bridge-Schreib-Fehler: {exc}")
        return False


def parse_claude_json(text: str) -> list:
    text = text.strip()
    m = re.search(r"\[.*\]", text, re.DOTALL)
    if not m:
        return []
    try:
        return json.loads(m.group(0))
    except Exception:
        return []


def main():
    bridge_url = os.environ.get("BRIDGE_URL", "").rstrip("/")
    bridge_token = os.environ.get("BRIDGE_TOKEN", "")
    anthropic_key = os.environ.get("ANTHROPIC_API_KEY", "")
    summary_file = os.environ.get("GITHUB_STEP_SUMMARY", "")

    if not bridge_url or not bridge_token:
        print("BRIDGE_URL oder BRIDGE_TOKEN fehlen - Schritt uebersprungen.")
        return

    if not anthropic_key:
        print("ANTHROPIC_API_KEY fehlt - Schritt uebersprungen.")
        return

    today = date.today().isoformat()
    month = today[:7]
    all_entries = []

    for src in SOURCES:
        print(f"\nScanne {src['label']} ...")
        html = fetch_text(src["url"])
        if not html:
            print(f"  -> Kein Inhalt erhalten, uebersprungen.")
            continue
        text = strip_html(html)[:MAX_CHARS_PER_SOURCE]

        prompt = f"""Du analysierst folgenden Webseitentext vom {today} (Quelle: {src['label']}).

Extrahiere bis zu 3 relevante Neuigkeiten der letzten 6 Wochen, die fuer einen deutschen Voice-Actor
mit ElevenLabs-Sprachklonen wichtig sein koennten (neue TTS-Features, Preisaenderungen, Markttrends,
Konkurrenzprodukte, regulatorische Entwicklungen im Dt. Hoerbuchmarkt).

Antworte NUR mit einem JSON-Array (kein Text davor/danach):
[
  {{
    "title": "Kurzer Titel (max. 100 Zeichen)",
    "relevance": "HOCH|MITTEL|NIEDRIG",
    "recommendation": "2 Saetze auf Deutsch: Bedeutung fuer den Voice-Actor und empfohlene Reaktion."
  }}
]

Wenn nichts Relevantes gefunden wurde: []

Webseitentext:
{text}"""

        raw = call_claude(anthropic_key, prompt, max_tokens=500)
        entries = parse_claude_json(raw)
        for entry in entries:
            relevance = str(entry.get("relevance", "MITTEL")).upper()
            if relevance not in ("HOCH", "MITTEL", "NIEDRIG"):
                relevance = "MITTEL"
            if relevance == "NIEDRIG":
                continue
            all_entries.append({
                "source": src["label"],
                "title": str(entry.get("title", ""))[:200],
                "relevance": relevance,
                "category": src["category"],
                "recommendation": str(entry.get("recommendation", ""))[:300],
            })
            print(f"  [{relevance}] {entry.get('title','')[:60]}")

    written = 0
    for entry in all_entries:
        ok = write_radar_entry(bridge_url, bridge_token, entry)
        if ok:
            written += 1
            print(f"-> Bridge: OK | {entry['title'][:50]}")

    _write_summary(summary_file, month, all_entries, written)
    print(f"\nFertig: {len(all_entries)} Eintraege gefunden, {written} ins Sheet geschrieben.")


def _write_summary(path: str, month: str, entries: list, written: int):
    if not path:
        return
    lines = [
        f"## Tech Radar Scan {month}\n",
        f"**{written} Eintraege** in Tech_Radar-Tab geschrieben.\n",
    ]
    if entries:
        lines += ["| Relevanz | Quelle | Titel |", "|---|---|---|"]
        for e in entries:
            lines.append(f"| {e['relevance']} | {e['source']} | {e['title'][:60]} |")
    else:
        lines.append("Keine relevanten Neuigkeiten gefunden.")
    lines.append("")
    with open(path, "a", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
