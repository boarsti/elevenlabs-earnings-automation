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
// GitHub-Repo des Collector-Workflows (siehe .github/workflows/collect.yml) - kein
// Geheimnis, daher hier direkt im Code statt als Script-Property.
const GITHUB_REPO = "boarsti/elevenlabs-earnings-automation";
const GITHUB_WORKFLOW_FILE = "collect.yml";
const GITHUB_BRANCH = "main";

function doGet(e) {
  if (e?.parameter?.token !== ACCESS_TOKEN) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }
  // Manueller Collector-Trigger vom Dashboard-Refresh-Button (Nutzer-Feedback
  // 20.08.2026): loest den GitHub-Actions-Workflow sofort aus, statt auf den
  // naechsten Cron-Lauf zu warten. Der GitHub-Token liegt ausschliesslich als
  // Script-Property (PropertiesService) - nie im Code, nie im Client sichtbar.
  if (e?.parameter?.action === "triggerCollector") {
    return triggerCollectorWorkflow();
  }
  return jsonResponse(computeSummary(), 200);
}

// Kernberechnung, aus doGet() herausgezogen (Nutzer-Anforderung 20.08.2026: woechentlicher
// Email-Report) - damit sendWeeklyReportEmail() dieselben Zahlen liefert wie die
// Datenbruecke, statt einer zweiten, eigenstaendigen Berechnung, die mit der Zeit
// auseinanderlaufen koennte.
function computeSummary() {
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
    // Branchennews (Nutzer-Anforderung 20.08.2026: Marktereignisse rund um Audio/KI/
    // ChatBots optisch in den Verlauf einfliessen lassen) - siehe fetchIndustryNews()
    // weiter unten fuer die Sammel-Logik.
    industryNews: readIndustryNews(ss),
    history: {
      daily: buildDailyHistoryWithBackfill(daily),
      weekly: weeklySorted,
      monthly: buildPeriodAggregate(weekly, 7),
      yearly: yearlyAgg,
      intraday: intraday.filter((r) => r.Timestamp).map((r) => ({ ts: r.Timestamp, usd: parseFlexibleNumber(r.GesamtwertUSD) })).sort((a, b) => (a.ts < b.ts ? -1 : 1)),
    },
  };
  return payload;
}

// Loest ".github/workflows/collect.yml" ueber die GitHub REST API aus
// (workflow_dispatch). Der Token kommt ausschliesslich aus den Script-Properties
// (Projekteinstellungen > Skripteigenschaften > GITHUB_PAT) - dort vom Nutzer selbst
// eingetragen, landet nie im Code oder in der Git-Historie.
function triggerCollectorWorkflow() {
  const pat = PropertiesService.getScriptProperties().getProperty("GITHUB_PAT");
  if (!pat) {
    return jsonResponse({ ok: false, error: "GITHUB_PAT ist nicht in den Skripteigenschaften gesetzt." }, 500);
  }
  const url = `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_WORKFLOW_FILE}/dispatches`;
  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: {
      Authorization: `Bearer ${pat}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "elevenlabs-earnings-dashboard",
    },
    payload: JSON.stringify({ ref: GITHUB_BRANCH }),
    muteHttpExceptions: true,
  });
  const status = response.getResponseCode();
  // GitHub antwortet bei Erfolg mit 204 No Content (kein Body).
  if (status === 204) {
    return jsonResponse({ ok: true }, 200);
  }
  return jsonResponse({ ok: false, error: `GitHub-API antwortete mit ${status}: ${response.getContentText()}` }, 502);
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

// ============================================================================
// Woechentlicher Email-Report (Nutzer-Anforderung 20.08.2026: "montags um Punkt 8
// Uhr ein Wochen-Reporting als Email, schoen aufbereitet"). Nutzt MailApp (Googles
// eingebauter Mailversand unter dem eigenen Konto) statt einer externen Mail-API -
// braucht dadurch KEIN neues Secret/SMTP-Passwort, nur eine einmalige Google-
// Berechtigung ("E-Mails senden"), die nur der Kontoinhaber selbst bestaetigen kann
// (siehe setupWeeklyReportTrigger unten). Einrichtung: siehe apps-script/README.md.
// ============================================================================

// Identischer ISO-Wochennummer-Algorithmus wie im HTML-Dashboard (isoWeekNumber in
// index.html) - garantiert, dass "KW34" im Report exakt zur Dashboard-Anzeige passt.
function isoWeekNumber(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - firstThursday) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

function sendWeeklyReportEmail() {
  const data = computeSummary();
  const recipient = PropertiesService.getScriptProperties().getProperty("REPORT_RECIPIENT_EMAIL") || Session.getEffectiveUser().getEmail();
  const weekly = data.history.weekly || [];
  const latest = weekly.length ? weekly[weekly.length - 1] : null;

  const fmtEurGs = (n) => (n === null || n === undefined ? "—" : `${Number(n).toFixed(2).replace(".", ",")} €`);
  const fmtUsdGs = (n) => (n === null || n === undefined ? "—" : `${Number(n).toFixed(2).replace(".", ",")} $`);
  const fmtPctGs = (n) => (n === null || n === undefined ? "—" : `${n >= 0 ? "▲" : "▼"} ${Math.abs(n).toFixed(1)}%`);
  const pctColor = (n) => (n === null || n === undefined ? "#5b6178" : n >= 0 ? "#B35A0A" : "#1F3ACC");

  const latestDateLabel = latest ? Utilities.formatDate(new Date(latest.weekStart), "Europe/Berlin", "dd.MM.yyyy") : "—";
  const kwLabel = latest ? `KW${isoWeekNumber(new Date(latest.weekStart))}` : "";

  const recentRowsHtml = [...weekly].slice(-5).reverse().map((w) => {
    const paid = w.status === "Paid";
    const statusLabel = paid ? "Ausgezahlt" : w.status === "Pending" ? "Ausstehend" : (w.status || "—");
    const statusColor = paid ? "#3FBF6F" : "#B35A0A";
    return `<tr>
      <td style="padding:6px 10px;border-bottom:1px solid #e7e9f4;">${Utilities.formatDate(new Date(w.weekStart), "Europe/Berlin", "dd.MM.yyyy")}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e7e9f4;text-align:right;">${fmtEurGs(w.eur)}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e7e9f4;color:${statusColor};">${statusLabel}</td>
    </tr>`;
  }).join("");

  const html = `
  <div style="font-family:-apple-system,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:0 auto;color:#10173A;">
    <div style="background:#10173A;padding:20px 24px;border-radius:10px 10px 0 0;">
      <p style="margin:0;color:#ffffff;font-size:18px;font-weight:800;">ElevenLabs Wochenreport</p>
      <p style="margin:4px 0 0;color:#9aa0c7;font-size:13px;">${kwLabel} · Stand ${latestDateLabel}</p>
    </div>
    <div style="background:#ffffff;border:1px solid #e7e9f4;border-top:none;border-radius:0 0 10px 10px;padding:20px 24px;">

      <p style="font-size:13px;color:#5b6178;margin:0 0 4px;">Letzte Abrechnung (EUR)</p>
      <p style="font-size:28px;font-weight:800;margin:0 0 4px;">${fmtEurGs(latest ? latest.eur : null)}</p>
      <p style="font-size:13px;margin:0 0 20px;color:${pctColor(data.thisWeekVsLastWeekPct)};">${fmtPctGs(data.thisWeekVsLastWeekPct)} ggü. Vorwoche</p>

      <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
        <tr>
          <td style="padding:10px;background:#F5F6FA;border-radius:8px;width:33%;">
            <p style="font-size:11px;color:#5b6178;margin:0 0 2px;">Diese Woche (USD)</p>
            <p style="font-size:16px;font-weight:700;margin:0;">${fmtUsdGs(data.thisWeekUsdNet)}</p>
          </td>
          <td style="width:8px;"></td>
          <td style="padding:10px;background:#F5F6FA;border-radius:8px;width:33%;">
            <p style="font-size:11px;color:#5b6178;margin:0 0 2px;">Ø pro Tag</p>
            <p style="font-size:16px;font-weight:700;margin:0;">${fmtUsdGs(data.avgDailyUsd)}</p>
          </td>
          <td style="width:8px;"></td>
          <td style="padding:10px;background:#F5F6FA;border-radius:8px;width:33%;">
            <p style="font-size:11px;color:#5b6178;margin:0 0 2px;">Kurs USD→EUR</p>
            <p style="font-size:16px;font-weight:700;margin:0;">${data.fxRateUsdEur ? data.fxRateUsdEur.toFixed(4) : "—"}</p>
          </td>
        </tr>
      </table>

      <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
        <tr>
          <td style="padding:10px 0;border-top:1px solid #e7e9f4;">
            <span style="font-size:13px;color:#5b6178;">Dieser Monat (EUR)</span><br>
            <span style="font-size:16px;font-weight:700;">${fmtEurGs(data.thisMonthEur)}</span>
            <span style="font-size:12px;color:#5b6178;"> (Vormonat: ${fmtEurGs(data.lastMonthEur)})</span>
          </td>
        </tr>
        <tr>
          <td style="padding:10px 0;border-top:1px solid #e7e9f4;">
            <span style="font-size:13px;color:#5b6178;">Dieses Jahr (EUR)</span><br>
            <span style="font-size:16px;font-weight:700;">${fmtEurGs(data.thisYearEur)}</span>
            <span style="font-size:12px;color:#5b6178;"> (Vorjahr bis hierhin: ${fmtEurGs(data.lastYearEurSamePeriod)})</span>
          </td>
        </tr>
      </table>

      <p style="font-size:13px;color:#5b6178;margin:0 0 8px;font-weight:600;">Letzte Auszahlungen</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="color:#5b6178;text-align:left;">
            <th style="padding:6px 10px;font-weight:600;">Woche ab</th>
            <th style="padding:6px 10px;font-weight:600;text-align:right;">EUR</th>
            <th style="padding:6px 10px;font-weight:600;">Status</th>
          </tr>
        </thead>
        <tbody>${recentRowsHtml}</tbody>
      </table>

      <p style="font-size:11px;color:#9aa0c7;margin:20px 0 0;">Automatischer Wochenreport · Letzter Datenpunkt: ${data.lastUpdated ? Utilities.formatDate(new Date(data.lastUpdated), "Europe/Berlin", "dd.MM.yyyy, HH:mm") : "—"}</p>
    </div>
  </div>`;

  MailApp.sendEmail({
    to: recipient,
    subject: `ElevenLabs Wochenreport – ${kwLabel || Utilities.formatDate(new Date(), "Europe/Berlin", "dd.MM.yyyy")}`,
    htmlBody: html,
  });
}

// EINMALIG von Hand ausfuehren (Apps-Script-Editor: Funktion "setupWeeklyReportTrigger"
// im Dropdown auswaehlen, "Ausfuehren" klicken - siehe apps-script/README.md fuer die
// genaue Klickfolge). Richtet den woechentlichen Montag-Trigger ein. Entfernt zuvor
// einen evtl. schon bestehenden Trigger fuer sendWeeklyReportEmail (Idempotenz - kein
// doppelter Versand, falls die Funktion mehrfach ausgefuehrt wird).
//
// WICHTIG: Apps-Script-Zeit-Trigger sind NICHT sekundengenau - "atHour(8)" feuert
// irgendwann im Fenster 8:00-9:00 Uhr (laut Google-Dokumentation), typischerweise
// naeher an 8:00 als an 9:00, aber ohne Garantie auf die Minute. Fuer einen woechentlichen
// Report ist das in der Praxis unkritisch.
function setupWeeklyReportTrigger() {
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === "sendWeeklyReportEmail") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("sendWeeklyReportEmail")
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.MONDAY)
    .atHour(8)
    .nearMinute(0)
    .create();
  const tz = Session.getScriptTimeZone();
  if (tz !== "Europe/Berlin") {
    Logger.log(
      `Achtung: Projekt-Zeitzone ist "${tz}", nicht "Europe/Berlin" - der Trigger feuert ` +
      `um 8 Uhr IN DIESER ZEITZONE, nicht zwingend 8 Uhr deutscher Zeit. Falls das nicht ` +
      `passt: Projekteinstellungen (Zahnrad) > Allgemein > Zeitzone auf "(GMT+01:00) ` +
      `Mitteleuropäische Zeit - Berlin" stellen und diese Funktion erneut ausfuehren.`
    );
  }
  Logger.log("Woechentlicher Report-Trigger eingerichtet: montags gegen 8 Uhr.");
}

// ============================================================================
// Branchennews (Nutzer-Anforderung 20.08.2026: "Ereignisse im Markt, die das
// Geschaeft AUDIO, KI, ChatBot, digitale KI Audioentwicklung ... betreffen ...
// sinnvoll optisch hier einfliessen"). Sammelt taeglich per RSS aus kuratierten
// Branchenquellen, schreibt neue (noch nicht bekannte) Artikel in einen eigenen
// Sheet-Tab "IndustryNews" - die Datenbruecke liefert sie dann im JSON-Payload
// (Feld industryNews), das Dashboard zeigt sie als Info-Punkte im "Gesamt"-Chart
// (siehe computeNewsHints() in index.html). Bewusst KEINE automatische Kausalitaets-
// Behauptung ("das war die Ursache") - nur Kontext zum selbst Einordnen, siehe
// Erklaerung im Chat vom 20.08.2026 (bei wenigen Datenpunkten pro Woche waere eine
// automatische Korrelationsaussage nicht seriös).
//
// Voicebot.ai und Synthedia sind bereits eng auf Voice-/Audio-KI fokussiert (kein
// Stichwort-Filter noetig, jeder Artikel ist relevant). TechCrunch/VentureBeat AI
// sind breiter (alle KI-Themen) - dort filterKeywords, damit nur wirklich
// einschlaegige Artikel landen und der Chart nicht mit generischen KI-News zugemuellt
// wird. Liste laufend pflegen/erweitern, falls neue relevante Quellen dazukommen.
// ============================================================================
const NEWS_RSS_FEEDS = [
  { name: "Voicebot.ai", url: "https://voicebot.ai/feed/", filterKeywords: null },
  { name: "Synthedia", url: "https://synthedia.substack.com/feed", filterKeywords: null },
  {
    name: "TechCrunch AI",
    url: "https://techcrunch.com/category/artificial-intelligence/feed/",
    filterKeywords: ["voice", "audio", "speech", "elevenlabs", "chatbot", "text-to-speech", "tts", "podcast"],
  },
  {
    name: "VentureBeat AI",
    url: "https://venturebeat.com/category/ai/feed/",
    filterKeywords: ["voice", "audio", "speech", "elevenlabs", "chatbot", "text-to-speech", "tts", "podcast"],
  },
];
const NEWS_MAX_ITEMS_PER_FEED = 8;

// Minimaler RSS-2.0-Parser (title/link/pubDate je <item>) ueber XmlService -
// alle vier obigen Feeds liefern Standard-RSS-2.0, daher reicht dieser eine
// Parser (kein Atom-Support noetig).
function parseRssFeed(xmlText, sourceName) {
  const items = [];
  try {
    const doc = XmlService.parse(xmlText);
    const channel = doc.getRootElement().getChild("channel");
    if (!channel) return items;
    channel.getChildren("item").forEach((item) => {
      const title = (item.getChildText("title") || "").trim();
      const link = (item.getChildText("link") || "").trim();
      const pubDateRaw = item.getChildText("pubDate") || "";
      const pubDate = pubDateRaw ? new Date(pubDateRaw) : new Date();
      if (title && link) items.push({ title, link, pubDate, source: sourceName });
    });
  } catch (e) {
    Logger.log(`RSS-Parse-Fehler (${sourceName}): ${e}`);
  }
  return items;
}

// Taeglich per Trigger (siehe setupIndustryNewsTrigger unten): ruft alle
// NEWS_RSS_FEEDS ab, filtert nach Stichwoertern (falls konfiguriert) und haengt
// nur wirklich NEUE Artikel an (Dedupe ueber den Link) - kein doppelter Eintrag
// bei jedem taeglichen Lauf.
// Uebersetzt einen Artikel-Titel per Apps Script LanguageApp (eingebauter Dienst,
// kein extra Secret/API-Key noetig) von Englisch nach Deutsch - alle vier Quellen
// sind englischsprachig, das Dashboard ist aber komplett auf Deutsch (Nutzer-
// Anforderung 20.08.2026: "News aus der Branche muessen auf Deutsch uebersetzt
// werden"). Faellt bei Fehlern auf den Original-Titel zurueck statt die ganze
// Sammlung abzubrechen.
function translateToGerman(text) {
  try {
    return LanguageApp.translate(text, "en", "de");
  } catch (e) {
    Logger.log(`Uebersetzung fehlgeschlagen ("${text}"): ${e}`);
    return text;
  }
}

function fetchIndustryNews() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("IndustryNews");
  if (!sheet) {
    sheet = ss.insertSheet("IndustryNews");
    sheet.appendRow(["Datum", "Titel (DE)", "Titel (Original)", "Link", "Quelle"]);
  }
  const existingLinks = new Set(sheet.getDataRange().getValues().slice(1).map((r) => r[3]));
  const newRows = [];
  NEWS_RSS_FEEDS.forEach((feed) => {
    let xml;
    try {
      const response = UrlFetchApp.fetch(feed.url, { muteHttpExceptions: true });
      if (response.getResponseCode() !== 200) {
        Logger.log(`RSS-Abruf fehlgeschlagen (${feed.name}): HTTP ${response.getResponseCode()}`);
        return;
      }
      xml = response.getContentText();
    } catch (e) {
      Logger.log(`RSS-Abruf-Fehler (${feed.name}): ${e}`);
      return;
    }
    const items = parseRssFeed(xml, feed.name).slice(0, NEWS_MAX_ITEMS_PER_FEED);
    items.forEach((it) => {
      if (existingLinks.has(it.link)) return;
      if (feed.filterKeywords) {
        const lowerTitle = it.title.toLowerCase();
        if (!feed.filterKeywords.some((kw) => lowerTitle.includes(kw))) return;
      }
      newRows.push([it.pubDate, translateToGerman(it.title), it.title, it.link, it.source]);
      existingLinks.add(it.link);
    });
  });
  if (newRows.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, 5).setValues(newRows);
  }
  Logger.log(`Branchennews: ${newRows.length} neue Artikel hinzugefuegt.`);
}

// Liest den "IndustryNews"-Tab fuer den JSON-Payload - neueste zuerst, auf 200
// Eintraege gedeckelt (mehr braucht das Dashboard nicht). Liefert den deutschen
// Titel (Spalte 2); der englische Original-Titel bleibt nur im Sheet als Referenz,
// falls die Uebersetzung mal daneben liegt.
function readIndustryNews(ss) {
  const sheet = ss.getSheetByName("IndustryNews");
  if (!sheet) return [];
  const rows = sheet.getDataRange().getValues().slice(1);
  return rows
    .map((r) => ({
      date: r[0] instanceof Date ? r[0].toISOString() : String(r[0]),
      title: r[1],
      link: r[3],
      source: r[4],
    }))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 200);
}

// EINMALIG von Hand ausfuehren (wie setupWeeklyReportTrigger oben) - richtet den
// taeglichen Branchennews-Abruf ein. Braucht KEINE neue Google-Berechtigung (nutzt
// dieselben bereits erteilten Scopes fuer UrlFetchApp/ScriptApp/SpreadsheetApp).
function setupIndustryNewsTrigger() {
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === "fetchIndustryNews") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("fetchIndustryNews").timeBased().everyDays(1).atHour(6).create();
  Logger.log("Taeglicher Branchennews-Trigger eingerichtet (ca. 6 Uhr).");
  fetchIndustryNews(); // Direkt einen ersten Durchlauf ausfuehren statt bis morgen zu warten.
}

// EINMALIG von Hand ausfuehren (Nutzer-Anfrage 20.08.2026): der taegliche RSS-
// Trigger oben sammelt nur NEUE Artikel ab dem Tag seiner Einrichtung - die
// Feeds selbst haben kein Archiv fuer 2025. Damit die violetten News-Punkte im
// "Gesamt"-Chart auch rueckwirkend zur Verfuegung stehen (um von Hand zu prüfen,
// ob sich grosse Branchen-Ereignisse im eigenen Kurvenverlauf wiederfinden - siehe
// Kommentar bei NEWS_RSS_FEEDS: bewusst keine automatische Kausalitaetsbehauptung),
// hier eine von Hand recherchierte, mit echten Quellen belegte Auswahl groesserer
// Ereignisse aus der Audio-/Voice-KI-Branche seit Beginn der Datenreihe (Feb 2025).
// Tage ohne exakt bekanntes Datum (Quelle nennt nur den Monat) sind auf den 1./15.
// gesetzt - fuer die wochenweise Zuordnung im Chart reicht das, siehe readIndustryNews().
// Dedupliziert wie fetchIndustryNews() ueber den Link, daher gefahrlos mehrfach
// ausfuehrbar.
function backfillHistoricalIndustryNews() {
  const HISTORICAL_NEWS = [
    {
      date: "2025-02-10",
      titleDe: "ElevenLabs startet Scribe (Speech-to-Text) und Audiobook-Partnerschaft mit Spotify",
      titleOrig: "ElevenLabs launches Scribe speech-to-text model; Spotify partners for AI-narrated audiobooks in 29 languages",
      link: "https://thursdai.news/companies/elevenlabs",
      source: "ElevenLabs-Timeline (ThursdAI)",
    },
    {
      date: "2025-06-15",
      titleDe: "Eleven v3 Alpha: ausdrucksstärkere Sprache, 41 neue Sprachen, Conversational AI",
      titleOrig: "ElevenLabs releases Eleven v3 Alpha with expressive speech, 41 new languages, and Conversational AI",
      link: "https://thursdai.news/companies/elevenlabs#v3-alpha",
      source: "ElevenLabs-Timeline (ThursdAI)",
    },
    {
      date: "2025-08-05",
      titleDe: "ElevenLabs startet KI-Musikgenerator für kommerzielle Nutzung",
      titleOrig: "ElevenLabs launches an AI music generator, which it claims is cleared for commercial use",
      link: "https://techcrunch.com/2025/08/05/elevenlabs-launches-an-ai-music-generator-which-it-claims-is-cleared-for-commercial-use/",
      source: "TechCrunch",
    },
    {
      date: "2025-11-11",
      titleDe: "ElevenLabs Summit: Hollywood-Partnerschaften (Michael Caine, Matthew McConaughey) und Iconic Marketplace",
      titleOrig: "ElevenLabs Launches Advanced Capabilities for Enterprise AI Agents at Inaugural Summit",
      link: "https://www.businesswire.com/news/home/20251111167214/en/ElevenLabs-Launches-Advanced-Capabilities-for-Enterprise-AI-Agents-at-Inaugural-Summit",
      source: "BusinessWire",
    },
    {
      date: "2026-02-04",
      titleDe: "ElevenLabs sammelt 500 Mio. $ Series D bei 11 Mrd. $ Bewertung ein",
      titleOrig: "Nvidia-backed AI voice startup ElevenLabs hits $11 billion valuation in fresh fundraise, as it eyes IPO",
      link: "https://www.cnbc.com/2026/02/04/nvidia-backed-ai-startup-elevenlabs-11-billion-valuation.html",
      source: "CNBC",
    },
    {
      date: "2026-04-15",
      titleDe: "ElevenLabs erreicht 500 Mio. $ Jahresumsatz (ARR), von 350 Mio. $ Ende 2025",
      titleOrig: "ElevenLabs hits $500M in ARR, up from $350M at the end of 2025",
      link: "https://texttolab.com/blog/elevenlabs-news",
      source: "TextToLab",
    },
    {
      date: "2026-05-01",
      titleDe: "ElevenReader wird vollwertige Hörbuch-Plattform (200.000 Titel), Spotify-Partnerschaft erweitert",
      titleOrig: "ElevenReader becomes a full audiobook platform with 200,000 human-narrated titles; Spotify partnership expands for author-published AI audiobooks",
      link: "https://texttolab.com/blog/elevenlabs-news#elevenreader",
      source: "TextToLab",
    },
    {
      date: "2026-05-10",
      titleDe: "OpenAI übernimmt Voice-Cloning-Startup Weights.gg",
      titleOrig: "OpenAI quietly acquires AI voice cloning startup Weights.gg",
      link: "https://www.biometricupdate.com/202605/openai-quietly-acquires-ai-voice-cloning-startup-weights-gg",
      source: "Biometric Update",
    },
    {
      date: "2026-06-01",
      titleDe: "Sammelklagen (BIPA) gegen ElevenLabs und weitere Tech-Konzerne wegen KI-Stimmtraining ohne Zustimmung",
      titleOrig: "Biometric privacy lawsuits filed against ElevenLabs, Google, Amazon, Meta and others over AI voice training without consent",
      link: "https://texttolab.com/blog/elevenlabs-news#bipa",
      source: "TextToLab",
    },
  ];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("IndustryNews");
  if (!sheet) {
    sheet = ss.insertSheet("IndustryNews");
    sheet.appendRow(["Datum", "Titel (DE)", "Titel (Original)", "Link", "Quelle"]);
  }
  const existingLinks = new Set(sheet.getDataRange().getValues().slice(1).map((r) => r[3]));
  const newRows = HISTORICAL_NEWS.filter((n) => !existingLinks.has(n.link)).map((n) => [
    new Date(n.date),
    n.titleDe,
    n.titleOrig,
    n.link,
    n.source,
  ]);
  if (newRows.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, 5).setValues(newRows);
  }
  Logger.log(`Rueckwirkende Branchennews: ${newRows.length} neue Eintraege hinzugefuegt.`);
}
