/**
 * Datenbrücke (Google Apps Script Web App).
 * Liest die vom Collector befüllten Tabs "Status", "Automatisiert" und "WeeklyHistory"
 * und liefert sie als JSON aus - für das lokale HTML-Dashboard und die iOS-App.
 *
 * Deployment: Erweiterungen > Apps Script > dieses Skript einfügen > Bereitstellen >
 * Web App ("Wer hat Zugriff": Jeder). Siehe README.md in diesem Ordner.
 */
const ACCESS_TOKEN = "1088d19ba9d9fb5910f0e9b2ee07fea7"; // rotiert am 19.08.2026 (Security-Audit)
const STALE_AFTER_MINUTES = 90; // an die ~stuendliche GitHub-Actions-Taktung angepasst (Nutzer-Feedback 19.08.2026)
function doGet(e) {
  if (e?.parameter?.token !== ACCESS_TOKEN) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const status = readStatus(ss);
  const daily = readDailyRows(ss);
  const weekly = readWeeklyRows(ss);
  const intraday = readIntradayRows(ss);
  const lastUpdated = status.lastUpdated ? new Date(status.lastUpdated) : null;
  const stale = !lastUpdated || Date.now() - lastUpdated.getTime() > STALE_AFTER_MINUTES * 60 * 1000;
  const todayIso = Utilities.formatDate(new Date(), "Europe/Berlin", "yyyy-MM-dd");
  const todayRow = daily.find((r) => r.Datum === todayIso) || null;
  const thisWeekUsdNet = Number(todayRow?.WochenumsatzUSD || 0);
  const intradaySorted = intraday
    .filter((r) => r.Timestamp)
    .map((r) => ({ ts: r.Timestamp, usd: parseFlexibleNumber(r.GesamtwertUSD) }))
    .filter((r) => r.usd !== null && !isNaN(r.usd))
    .sort((a, b) => (a.ts < b.ts ? -1 : 1));
  const nowMs = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const currentPeriodUsdNow = Number(status.currentPeriodUsd || 0);
  const weekStartBalanceUsd = Number(status.weekStartBalanceUsd || 0);
  const readoutMs = status.readoutTimeWeekly ? new Date(status.readoutTimeWeekly).getTime() : null;

  // Tages-Counter (Feld1): zaehlt seit dem taeglichen Reset-Zeitpunkt, der sich IMMER
  // nach der Uhrzeit des letzten woechentlichen Ablese-/Auszahlungszeitpunkts richtet
  // (status.readoutTimeWeekly) - diese Uhrzeit variiert von Woche zu Woche, gilt aber
  // dann jeden Tag als fester Reset-Punkt (Nutzer-Feedback 19.08.2026: NICHT "die
  // letzten 24h ab jetzt", sondern ein exakter taeglicher Reset auf $0,00 an dieser
  // festen Uhrzeit).
  let sinceYesterdayUsd, sinceAnchorIso;
  if (readoutMs && nowMs - readoutMs < dayMs) {
    // Wir sind noch innerhalb der ersten 24h nach dem tatsaechlichen woechentlichen
    // Ablesezeitpunkt - dort ist weekStartBalanceUsd die exakte, unmittelbare Basis
    // (kein Suchen in der Intraday-Historie noetig).
    sinceYesterdayUsd = currentPeriodUsdNow - weekStartBalanceUsd;
    sinceAnchorIso = status.readoutTimeWeekly;
  } else if (readoutMs) {
    const anchorMs = computeDailyAnchorMs(readoutMs, nowMs, dayMs);
    const baseline = valueAtOrBefore(intradaySorted, anchorMs);
    if (baseline !== null) {
      sinceYesterdayUsd = currentPeriodUsdNow - baseline;
      sinceAnchorIso = new Date(anchorMs).toISOString();
    } else {
      sinceYesterdayUsd = Number(todayRow?.TagesumsatzUSD || 0);
      sinceAnchorIso = null;
    }
  } else {
    sinceYesterdayUsd = Number(todayRow?.TagesumsatzUSD || 0);
    sinceAnchorIso = null;
  }
  const weeklySortedRaw = weekly
    .filter((r) => r.DatumIso)
    .map((r) => ({ weekStart: r.DatumIso, eur: Number(r.BetragEUR || 0), status: r.Status }))
    .sort((a, b) => (a.weekStart < b.weekStart ? -1 : 1));
  const weeklySorted = weeklySortedRaw.map((w, i) => {
    const next = weeklySortedRaw[i + 1];
    if (!next) return { ...w, avgPerDayEur: null };
    const days = Math.max(1, daysBetweenIso(w.weekStart.slice(0, 10), next.weekStart.slice(0, 10)));
    return { ...w, avgPerDayEur: round2(w.eur / days) };
  });
  const yearlyAgg = buildPeriodAggregate(weekly, 4);
  const currentYear = String(new Date().getFullYear());
  const thisYearEur = (yearlyAgg.find((y) => y.year === currentYear) || {}).eur || 0;
  const lastYearEurSamePeriod = computeLastYearSamePeriodEur(weekly, todayIso);
  const monthlyAgg = buildPeriodAggregate(weekly, 7);
  const currentMonthKey = todayIso.slice(0, 7);
  const thisMonthEur = (monthlyAgg.find((m) => m.month === currentMonthKey) || {}).eur || 0;
  const lastMonthRow = [...monthlyAgg].reverse().find((m) => m.month < currentMonthKey);
  const lastMonthEur = lastMonthRow ? lastMonthRow.eur : null;
  const weekOverWeek = computeWeekOverWeek(daily, weeklySorted, todayIso);
  const thisWeekStartIso = weeklySorted.length ? Utilities.formatDate(new Date(weeklySorted[weeklySorted.length - 1].weekStart), "Europe/Berlin", "yyyy-MM-dd") : null;
  const periodStartedToday = thisWeekStartIso === todayIso;
  const avgDailyUsd = periodStartedToday ? null : Number(todayRow?.DurchschnittUSD_Woche || 0);
  const payload = {
    readoutTimeWeekly: status.readoutTimeWeekly || "",
    sinceYesterdayUsd: round2(sinceYesterdayUsd),
    sinceAnchorIso: sinceAnchorIso || "",
    thisWeekUsdNet: round2(thisWeekUsdNet),
    avgDailyUsd: avgDailyUsd === null ? null : round2(avgDailyUsd),
    thisWeekEur: weeklySorted.length ? weeklySorted[weeklySorted.length - 1].eur : 0,
    lastWeekEurDirect: weeklySorted.length >= 2 ? weeklySorted[weeklySorted.length - 2].eur : null,
    thisWeekVsLastWeekPct: weekOverWeek ? weekOverWeek.pct : null,
    lastWeekUsdSameOffset: weekOverWeek ? weekOverWeek.lastWeekUsd : null,
    lastWeekAvgDailyUsd: weekOverWeek ? weekOverWeek.lastWeekAvgDailyUsd : null,
    thisYearEur: round2(thisYearEur),
    lastYearEurSamePeriod: lastYearEurSamePeriod === null ? null : round2(lastYearEurSamePeriod),
    fxRateUsdEur: Number(todayRow?.FXRate_USD_EUR || 0),
    thisMonthEur: round2(thisMonthEur),
    lastMonthEur: lastMonthEur === null ? null : round2(lastMonthEur),
    currentPeriodUsd: Number(status.currentPeriodUsd || 0),
    // Zaehlerstand GENAU beim woechentlichen Rollover - Basis fuer die "ab 0"-Skalierung
    // der Tagesansicht, wenn fuer den exakten Fensterbeginn keine Intraday-Daten
    // existieren (Kaltstart-Luecke, siehe Nutzer-Feedback 19.08.2026).
    weekStartBalanceUsd: weekStartBalanceUsd,
    currentPeriodCurrency: status.currentPeriodCurrency || "USD",
    lastUpdated: status.lastUpdated || "",
    stale: stale,
    history: {
      daily: buildDailyHistoryWithBackfill(daily),
      weekly: weeklySorted,
      monthly: buildPeriodAggregate(weekly, 7),
      yearly: yearlyAgg,
      intraday: intraday.filter((r) => r.Timestamp).map((r) => ({ ts: r.Timestamp, usd: parseFlexibleNumber(r.GesamtwertUSD) })).sort((a, b) => (a.ts < b.ts ? -1 : 1)),
    },
  };
  return jsonResponse(payload, 200);
}
function readStatus(ss) {
  const sheet = ss.getSheetByName("Status");
  if (!sheet) return {};
  const [headers, values] = sheet.getDataRange().getValues();
  const row = values || [];
  const out = {};
  headers.forEach((h, i) => (out[h] = row[i]));
  return out;
}
function readDailyRows(ss) {
  return readSheetAsObjects(ss, "Automatisiert", normalizeDate);
}
function readIntradayRows(ss) {
  return readSheetAsObjects(ss, "Intraday", (obj) => {
    if (obj.Timestamp instanceof Date) {
      obj.Timestamp = Utilities.formatDate(obj.Timestamp, "UTC", "yyyy-MM-dd'T'HH:mm:ss'Z'");
    }
    return obj;
  });
}
function readWeeklyRows(ss) {
  return readSheetAsObjects(ss, "WeeklyHistory", (obj) => {
    if (obj.DatumIso instanceof Date) {
      obj.DatumIso = Utilities.formatDate(obj.DatumIso, "UTC", "yyyy-MM-dd'T'HH:mm:ss'Z'");
    }
    return obj;
  });
}
function readSheetAsObjects(ss, sheetName, normalize) {
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  return data.slice(1).map((row) => {
    let obj = {};
    headers.forEach((h, i) => (obj[h] = row[i]));
    if (normalize) obj = normalize(obj);
    return obj;
  });
}
function normalizeDate(obj) {
  if (obj.Datum instanceof Date) {
    obj.Datum = Utilities.formatDate(obj.Datum, Session.getScriptTimeZone(), "yyyy-MM-dd");
  }
  return obj;
}
function buildPeriodAggregate(weekly, sliceLen) {
  const byPeriod = {};
  weekly.forEach((r) => {
    const iso = r.DatumIso;
    if (!iso) return;
    const period = Utilities.formatDate(new Date(iso), "Europe/Berlin", sliceLen === 4 ? "yyyy" : "yyyy-MM");
    byPeriod[period] = byPeriod[period] || { sumEur: 0, count: 0 };
    byPeriod[period].sumEur += Number(r.BetragEUR || 0);
    byPeriod[period].count += 1;
  });
  const key = sliceLen === 4 ? "year" : "month";
  return Object.entries(byPeriod).map(([period, v]) => ({ [key]: period, eur: round2(v.sumEur), avgEur: round2(v.sumEur / v.count) })).sort((a, b) => (a[key] < b[key] ? -1 : 1));
}
function computeWeekOverWeek(daily, weeklySorted, todayIso) {
  if (weeklySorted.length < 2) return null;
  const thisWeekStart = Utilities.formatDate(new Date(weeklySorted[weeklySorted.length - 1].weekStart), "Europe/Berlin", "yyyy-MM-dd");
  const lastWeekStart = Utilities.formatDate(new Date(weeklySorted[weeklySorted.length - 2].weekStart), "Europe/Berlin", "yyyy-MM-dd");
  const daysElapsed = daysBetweenIso(thisWeekStart, todayIso);
  const lastWeekSameOffsetDate = addDaysIso(lastWeekStart, daysElapsed);
  const lastRow = daily.find((r) => r.Datum === lastWeekSameOffsetDate);
  const thisRow = daily.find((r) => r.Datum === todayIso);
  const thisVal = Number(thisRow?.WochenumsatzUSD || 0);
  const lastVal = Number(lastRow?.WochenumsatzUSD || 0);
  if (!lastRow || lastVal === 0) return null;
  return {
    pct: round2(((thisVal - lastVal) / lastVal) * 100),
    lastWeekUsd: round2(lastVal),
    lastWeekAvgDailyUsd: round2(lastVal / (daysElapsed + 1)),
  };
}
function computeLastYearSamePeriodEur(weekly, todayIso) {
  const lastYear = String(Number(todayIso.slice(0, 4)) - 1);
  const cutoffMonth = todayIso.slice(5, 7);
  let sum = 0;
  let found = false;
  weekly.forEach((r) => {
    if (!r.DatumIso) return;
    const berlinDate = Utilities.formatDate(new Date(r.DatumIso), "Europe/Berlin", "yyyy-MM-dd");
    if (berlinDate.slice(0, 4) === lastYear && berlinDate.slice(5, 7) <= cutoffMonth) {
      sum += Number(r.BetragEUR || 0);
      found = true;
    }
  });
  return found ? sum : null;
}
function daysBetweenIso(a, b) {
  return Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000);
}
function addDaysIso(iso, days) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function jsonResponse(obj, _statusCode) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function parseFlexibleNumber(v) {
  if (v === "" || v === null || v === undefined) return 0;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(",", "."));
  return isNaN(n) ? 0 : n;
}
function round2(n) {
  return Math.round(n * 100) / 100;
}

// Rekonstruiert TagesumsatzUSD rueckwirkend aus den GesamtwertUSD-Differenzen
// aufeinanderfolgender Tage, wenn kein echter (vom Collector direkt geschriebener)
// Wert vorliegt (Nutzer-Feedback 19.08.2026: "TagesumsatzUSD rueckwirkend
// auffuellen"). Nur uebernommen, wenn der Zaehler zwischen den beiden Tagen NICHT
// gesunken ist - ein Ruecksetzer bedeutet woechentlichen Rollover, und der echte
// Tageswert direkt nach einem Rollover laesst sich aus diesen zwei Werten allein
// nicht rekonstruieren (das Anfangsguthaben der neuen Woche fehlt hier). Solche
// Tage bleiben bewusst null statt eines falschen Werts.
function buildDailyHistoryWithBackfill(daily) {
  const sorted = daily.filter((r) => r.Datum).map((r) => ({ date: r.Datum, usd: Number(r.GesamtwertUSD || 0), rawTagesumsatzUsd: r.TagesumsatzUSD === "" || r.TagesumsatzUSD === undefined ? null : Number(r.TagesumsatzUSD) })).sort((a, b) => (a.date < b.date ? -1 : 1));
  return sorted.map((d, i) => {
    let tagesumsatzUsd = d.rawTagesumsatzUsd;
    if (tagesumsatzUsd === null && i > 0) {
      const delta = d.usd - sorted[i - 1].usd;
      if (delta >= 0) tagesumsatzUsd = round2(delta);
    }
    return { date: d.date, usd: d.usd, tagesumsatzUsd: tagesumsatzUsd };
  });
}

// Ermittelt den taeglichen Reset-Zeitpunkt (Uhrzeit von readoutTimeWeekly, jeden Tag
// angewendet): heute, falls diese Uhrzeit heute bereits erreicht wurde, sonst gestern.
function computeDailyAnchorMs(readoutMs, nowMs, dayMs) {
  const timeOfDay = Utilities.formatDate(new Date(readoutMs), "Europe/Berlin", "HH:mm:ss");
  const todayDate = Utilities.formatDate(new Date(nowMs), "Europe/Berlin", "yyyy-MM-dd");
  const todayAnchorMs = Utilities.parseDate(`${todayDate} ${timeOfDay}`, "Europe/Berlin", "yyyy-MM-dd HH:mm:ss").getTime();
  return nowMs >= todayAnchorMs ? todayAnchorMs : todayAnchorMs - dayMs;
}

// Letzter bekannter Intraday-Messwert AM ODER VOR dem Ziel-Zeitpunkt (nicht der
// zeitlich naechstgelegene - sonst waere bei fehlenden Messpunkten faelschlich ein
// Wert NACH dem taeglichen Reset-Zeitpunkt die Basis, siehe Nutzer-Feedback 19.08.2026).
function valueAtOrBefore(intradaySorted, targetMs) {
  let result = null;
  for (const p of intradaySorted) {
    if (new Date(p.ts).getTime() <= targetMs) {
      result = p.usd;
    } else {
      break;
    }
  }
  return result;
}
