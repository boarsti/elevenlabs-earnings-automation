/**
 * Lokaler Render-Test fuer die Verlaufs-Charts in index.html.
 *
 * Warum: updateChart() + die buildX-Funktionen sind lang und stark verzahnt;
 * Scope-Fehler und Chart.js/Flexbox-Layoutprobleme fallen bei einem reinen
 * node --check NICHT auf (schmerzhaft gelernt 03.09.2026 - siehe CHANGELOG).
 * Dieser Test laedt die echte index.html headless (Chromium via Playwright),
 * stubbt 11l.php mit synthetischen Daten und prueft jeden Tab + die
 * Kurven-Zurueck-Pfeile.
 *
 * Ausfuehren (Playwright kommt aus collector/node_modules):
 *   node 11l/tests/chart-render.js
 *   node 11l/tests/chart-render.js --shots   # + PNGs nach /tmp
 */
const fs = require("fs");
const path = require("path");
const http = require("http");

const REPO = path.resolve(__dirname, "..", "..");
const SRC = path.join(REPO, "11l");
const { chromium } = require(path.join(REPO, "collector", "node_modules", "playwright"));
const SHOTS = process.argv.includes("--shots");
const SHOT_DIR = "/tmp/11l-chart-test";

// ---- synthetische Daten -----------------------------------------------------
function iso(d) { return d.toISOString().slice(0, 10); }
function genDaily(startIso, endIso, baseCum) {
  const out = []; let cum = baseCum;
  let cur = new Date(startIso + "T00:00:00Z"); const end = new Date(endIso + "T00:00:00Z");
  let i = 0;
  while (cur <= end) {
    const wd = cur.getUTCDay();
    const daily = Math.round((wd === 0 || wd === 6 ? 28 : 55) + Math.sin(i / 3) * 12 + (i % 5) * 2);
    cum += daily;
    out.push({ date: iso(cur), usd: cum, tagesumsatzUsd: daily, isWeekAnchor: i >= 2 && (i - 2) % 7 === 0 });
    cur = new Date(cur); cur.setUTCDate(cur.getUTCDate() + 1); i++;
  }
  return out;
}
function buildFixture() {
  const daily = [...genDaily("2025-06-01", "2025-09-30", 0), ...genDaily("2026-05-01", "2026-09-03", 9000)];
  const anchors = daily.map((d, i) => (d.isWeekAnchor ? i : -1)).filter((i) => i >= 0);
  const weekly = anchors.map((s, a) => {
    const e = a + 1 < anchors.length ? anchors[a + 1] : daily.length;
    const seg = daily.slice(s, e);
    const usd = seg.reduce((x, r) => x + r.tagesumsatzUsd, 0);
    return { weekStart: daily[s].date, eur: Math.round(usd * 0.92), avgPerDayEur: Math.round((usd * 0.92) / seg.length) };
  });
  const byM = {}; daily.forEach((d) => { const k = d.date.slice(0, 7); byM[k] = (byM[k] || 0) + d.tagesumsatzUsd; });
  const monthly = Object.keys(byM).sort().map((m) => ({ month: m, eur: Math.round(byM[m] * 0.92) }));
  const byY = {}; daily.forEach((d) => { const y = d.date.slice(0, 4); byY[y] = (byY[y] || 0) + d.tagesumsatzUsd; });
  const yearly = Object.keys(byY).sort().map((y) => ({ year: y, eur: Math.round(byY[y] * 0.92) }));
  const readout = new Date("2026-09-01T09:59:00Z");
  const lastCum = daily[daily.length - 1].usd;
  const intraday = [];
  for (let day = 2; day >= 0; day--) for (let s = 0; s < 96; s++) {
    const ts = new Date(readout.getTime() - day * 864e5 + s * 9e5);
    if (ts > new Date("2026-09-03T12:00:00Z")) break;
    intraday.push({ ts: ts.toISOString(), usd: Math.round(lastCum - day * 60 - (96 - s) * 0.6) });
  }
  const thisWeekUsdNet = 190;
  return {
    ok: true, stale: false, error: null, lastUpdated: "2026-09-03T11:45:00Z",
    readoutTimeWeekly: "2026-09-01T20:41:00Z", weekStartBalanceUsd: lastCum - thisWeekUsdNet,
    thisWeekUsdNet, currentPeriodUsd: thisWeekUsdNet, sinceYesterdayUsd: 41,
    sinceAnchorIso: "2026-09-01T20:41:00Z", avgDailyUsd: 52, lastWeekAvgDailyUsd: 55,
    lastWeekUsdSameOffset: 178, lastWeekEurDirect: 320, fxRateUsdEur: 0.92, thisWeekEur: 175,
    thisWeekEurVsLastWeekPct: 3.1, thisWeekVsLastWeekPct: 6.7, thisMonthEur: 120, lastMonthEur: 1450,
    thisYearEur: yearly.find((y) => y.year === "2026").eur, lastYearEurSamePeriod: 4200,
    lastYearSamePeriodCutoffIso: "2025-09-03", nextReadoutEstimateIso: "2026-09-04T20:41:00Z",
    nextReadoutEstimateStddevHours: 1.5, industryNews: [], rows: [],
    history: { daily, weekly, monthly, yearly, intraday },
  };
}

// ---- Testlauf --------------------------------------------------------------
(async () => {
  const fixture = JSON.stringify(buildFixture());
  const server = http.createServer((req, res) => {
    const u = req.url.split("?")[0];
    if (u === "/11l.php") { res.writeHead(200, { "content-type": "application/json" }); return res.end(fixture); }
    if (u === "/badge.php") { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"eur":175}'); }
    if (u === "/auth.php") { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"ok":true}'); }
    if (u === "/sw.js") { res.writeHead(200, { "content-type": "application/javascript" }); return res.end(""); }
    const fp = path.join(SRC, u === "/" ? "index.html" : u.slice(1));
    if (!fp.startsWith(SRC) || !fs.existsSync(fp)) { res.writeHead(404); return res.end("nf"); }
    res.writeHead(200, { "content-type": u.endsWith(".js") ? "application/javascript" : u.endsWith(".css") ? "text/css" : u.endsWith(".png") ? "image/png" : "text/html" });
    fs.createReadStream(fp).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push("[console] " + m.text()); });
  page.on("pageerror", (e) => errors.push("[pageerror] " + e.message));
  if (SHOTS) fs.mkdirSync(SHOT_DIR, { recursive: true });

  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);

  const fails = [];
  const assert = (cond, msg) => { console.log((cond ? "  ok  " : "  FAIL") + "  " + msg); if (!cond) fails.push(msg); };
  const nav = () => page.evaluate(() => {
    const el = document.getElementById("curveNav");
    return {
      visible: !!el && getComputedStyle(el).display !== "none" && !el.classList.contains("hidden"),
      label: document.getElementById("curveNavLabel").textContent,
      prevVisible: getComputedStyle(document.getElementById("curvePrevBtn")).visibility !== "hidden",
      nextVisible: getComputedStyle(document.getElementById("curveNextBtn")).visibility !== "hidden",
      // curveOffset ist ein top-level `let` (globales lexikalisches Binding), NICHT
      // window.curveOffset - daher per bare name lesen.
      curveOffset: (typeof curveOffset !== "undefined" ? curveOffset : "n/a"),
    };
  });
  const dsLabels = () => page.evaluate(() => {
    const inst = window.Chart.getChart(document.getElementById("historyChart"));
    return inst ? inst.data.datasets.map((d) => d.label) : null;
  });
  const shot = (n) => SHOTS && page.$("#verlaufCard").then((e) => e.screenshot({ path: path.join(SHOT_DIR, n) }));
  // Klick nur, wenn der Button gerade sichtbar ist (sonst wuerde Playwright 30s warten).
  const clickIfVisible = async (sel) => {
    const vis = await page.evaluate((s) => getComputedStyle(document.querySelector(s)).visibility !== "hidden", sel);
    if (vis) { await page.click(sel, { timeout: 2000 }).catch(() => {}); }
    return vis;
  };

  const parseRange = (label) => {
    // "6.8. – 5.9." -> [startMs, endMs] (Jahr egal, nur Abstand pruefen)
    const m = label.match(/(\d+)\.(\d+)\.\s*[–-]\s*(\d+)\.(\d+)\./);
    if (!m) return null;
    const y = 2026;
    return [Date.UTC(y, +m[2] - 1, +m[1]), Date.UTC(y, +m[4] - 1, +m[3])];
  };

  for (const [tab, btn, o0label, winDays] of [
    ["Woche", "#btnWeekly", "diese Woche", 8],
    ["Monat", "#btnMonthly", "dieser Monat", 31],
  ]) {
    console.log(`\n# ${tab}-Tab: Pfeile + gleitendes Fenster`);
    await page.click(btn); await page.waitForTimeout(700);
    let n = await nav();
    assert(n.visible, `curveNav in ${tab} sichtbar`);
    assert(n.label === o0label, `offset 0 Label = '${o0label}' (ist '${n.label}')`);
    assert(n.prevVisible && !n.nextVisible, "offset 0: ◂ sichtbar, ▸ versteckt");
    assert(n.curveOffset === 0, "offset 0");
    let ds = await dsLabels();
    assert(ds.includes(tab === "Woche" ? "Vorwoche" : "Vormonat"), `offset 0: blaue Vorperiode-Linie da (${ds})`);
    await shot(`${tab}-o0.png`);

    console.log(`  → 1x ◂`);
    await page.click("#curvePrevBtn"); await page.waitForTimeout(700);
    n = await nav();
    const r1 = parseRange(n.label);
    assert(!!r1, `offset 1 Label ist ein Datumsbereich (ist '${n.label}')`);
    assert(r1 && Math.round((r1[1] - r1[0]) / 864e5) + 1 === winDays, `Fensterbreite ${winDays} Tage`);
    assert(n.prevVisible && n.nextVisible, "offset 1: beide Pfeile sichtbar");
    ds = await dsLabels();
    assert(!ds.includes("Vorwoche") && !ds.includes("Vormonat"), `offset 1: keine blaue Vorperiode-Linie (${ds})`);
    await shot(`${tab}-o1.png`);

    console.log(`  → noch 1x ◂ (Schritt = 1 Woche?)`);
    await page.click("#curvePrevBtn"); await page.waitForTimeout(700);
    const r2 = parseRange((await nav()).label);
    assert(r2 && Math.round((r1[0] - r2[0]) / 864e5) === 7, `Schritt = 7 Tage (ist ${r2 ? Math.round((r1[0] - r2[0]) / 864e5) : "?"})`);

    console.log(`  → bis Historien-Ende`);
    for (let i = 0; i < 100; i++) { if (!(await clickIfVisible("#curvePrevBtn"))) break; await page.waitForTimeout(35); }
    assert(!(await nav()).prevVisible, "◂ versteckt am Historien-Ende");
    assert((await nav()).nextVisible, "▸ sichtbar am Historien-Ende");
    assert(errors.length === 0, "kein Fehler beim Scrollen ans Ende");
    await shot(`${tab}-maxback.png`);

    console.log(`  → ▸ zurueck zur Normalansicht`);
    for (let i = 0; i < 120; i++) { if (!(await clickIfVisible("#curveNextBtn"))) break; await page.waitForTimeout(30); }
    n = await nav();
    assert(n.curveOffset === 0 && n.label === o0label, `wieder offset 0 ('${n.label}')`);
    ds = await dsLabels();
    assert(ds.includes(tab === "Woche" ? "Vorwoche" : "Vormonat"), "Normalansicht wiederhergestellt (blaue Linie zurueck)");
  }

  console.log("\n# Tab-Wechsel setzt curveOffset zurueck");
  await page.click("#btnMonthly"); await page.waitForTimeout(400);
  await page.click("#curvePrevBtn"); await page.waitForTimeout(400);
  await page.click("#btnWeekly"); await page.waitForTimeout(400);
  assert((await nav()).curveOffset === 0, "curveOffset nach Tab-Wechsel = 0");

  console.log("\n# Tag / Jahr / Gesamt (kein curveNav, kein Fehler)");
  for (const [id, name] of [["#btnDaily", "Tag"], ["#btnYearly", "Jahr"], ['[data-range="total"]', "Gesamt"]]) {
    await page.click(id); await page.waitForTimeout(500);
    assert(!(await nav()).visible, `curveNav in ${name} versteckt`);
    assert((await dsLabels()) !== null, `${name}: Chart gerendert`);
  }

  console.log("\n# Mobil (390px): curveNav ausgeblendet");
  const mob = await browser.newPage({ viewport: { width: 390, height: 840 } });
  await mob.goto(`http://localhost:${port}/index.html`, { waitUntil: "networkidle" });
  await mob.waitForTimeout(1000);
  const mobDisp = await mob.evaluate(() => { updateChart("monthly"); return getComputedStyle(document.getElementById("curveNav")).display; });
  assert(mobDisp === "none", `curveNav display=none auf 390px (ist '${mobDisp}')`);

  console.log("\n# Konsolen-/Seitenfehler");
  assert(errors.length === 0, errors.length ? "Fehler:\n" + errors.join("\n") : "keine");

  await browser.close();
  server.close();
  if (SHOTS) console.log(`\nPNGs -> ${SHOT_DIR}`);
  console.log(fails.length ? `\n${fails.length} FEHLGESCHLAGEN` : "\nalles gruen");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error("TESTLAUF-FEHLER:", e); process.exit(1); });
