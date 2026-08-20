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
  // Faellt auf den zuletzt bekannten Tages-Datensatz zurueck, wenn fuer "heute" noch
  // keine Zeile existiert (Nutzer-Feedback 21.08.2026: Email-Report kurz nach
  // Mitternacht zeigte "Diese Woche"/"Ø pro Tag"/"Kurs" als 0,00 $/"—", weil der
  // stuendliche Collector fuer den neuen Tag noch nicht gelaufen war). "daily" ist
  // chronologisch aufsteigend (Sheet-Schreibreihenfolge), das letzte Element ist
  // also der zuletzt bekannte Stand - betrifft Dashboard UND Email-Report gleichermassen,
  // da beide auf demselben computeSummary()-Ergebnis aufbauen.
  const todayRow = daily.find((r) => r.Datum === todayIso) || daily[daily.length - 1] || null;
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

// Design-Tokens 1:1 aus html-dashboard/index.html uebernommen (Nutzer-Anforderung
// 20.08.2026: "muss exakt das Design der html uebernehmen") - selbe Hex-Werte wie
// die CSS-Variablen --bg/--text/--muted/--card-bg/--card-border sowie die im
// Dashboard fest verdrahteten Akzentfarben TREND_UP_COLOR/TREND_DOWN_COLOR und die
// Status-Farben aus historyTableBody (paid ? "#3FBF6F" : "#B35A0A"). Bei einer
// Aenderung des Dashboard-Farbschemas MUESSEN diese Werte hier mitgezogen werden,
// sonst laufen Dashboard und Email-Report wieder auseinander.
//
// Nutzer-Feedback 20.08.2026 (2. Runde): "Hintergrund nicht grau sondern dunkelblau
// gemaess Design CD/CI" - das entspricht 1:1 dem DARK-MODE-Farbschema des
// Dashboards (@media (prefers-color-scheme: dark) in html-dashboard/index.html),
// nicht dem hellen Standard-Modus. Email-Clients koennen kein "prefers-color-scheme"
// zuverlaessig auswerten, deshalb hier fest auf das dunkle Schema verdrahtet statt
// beide Varianten per Media Query anzubieten.
const EMAIL_COLOR_BG = "#0b0f2b";
const EMAIL_COLOR_TEXT = "#f1f2fa";
const EMAIL_COLOR_MUTED = "#9aa0c7";
const EMAIL_COLOR_CARD_BG = "#182055";
const EMAIL_COLOR_CARD_BORDER = "#29347a";
const EMAIL_COLOR_TREND_UP = "#FF8A1F"; // Anstieg - identisch zu TREND_UP_COLOR im Dashboard
const EMAIL_COLOR_TREND_DOWN = "#3355FF"; // Rueckgang - identisch zu TREND_DOWN_COLOR im Dashboard
const EMAIL_COLOR_SUCCESS = "#3FBF6F"; // "Ausgezahlt" - identisch zur Payout-Tabelle im Dashboard
const EMAIL_COLOR_PENDING = "#B35A0A"; // "Ausstehend" - identisch zur Payout-Tabelle im Dashboard
// Font-Stacks identisch zur Tailwind-Konfiguration im Dashboard (font-display =
// Archivo, body = Inter, font-num = IBM Plex Mono). Web-Fonts werden per @import
// versucht (von Gmail/Apple Mail groesstenteils unterstuetzt), mit denselben
// System-Fallbacks wie im Dashboard, falls ein Mail-Client sie ignoriert.
const EMAIL_FONT_DISPLAY = "'Archivo','Segoe UI',sans-serif";
const EMAIL_FONT_BODY = "'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";
const EMAIL_FONT_NUM = "'IBM Plex Mono',ui-monospace,monospace";
// Dasselbe App-Icon wie im Dashboard-Header (<img ... alt="Logo">, html-dashboard/index.html)
// - fuer den Wiedererkennungswert 1:1 aus der dortigen Base64-Kodierung uebernommen.
const EMAIL_LOGO_DATA_URI = "data:image/png;base64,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";

// Montag-verankerter ISO-Wochenschluessel, identisch zu isoWeekKey() im Dashboard
// (html-dashboard/index.html) - Basis fuer den woechentlichen Tagesumsatz-Chart im
// Email-Report weiter unten.
function isoWeekKeyGs(dateStr) {
  const d = new Date(dateStr + "T00:00:00Z");
  const dayOffset = (d.getUTCDay() + 6) % 7; // Mo=0 ... So=6
  d.setUTCDate(d.getUTCDate() - dayOffset);
  return d.toISOString().slice(0, 10);
}

// Durchschnitt TagesumsatzUSD je Wochentag (0=So...6=Sa), identisch zu
// computeWeekdayAverages() im Dashboard - Basis fuer die Monats-Hochrechnung.
function computeWeekdayAveragesGs(daily) {
  const withVal = (daily || []).filter((d) => d.tagesumsatzUsd !== null && d.tagesumsatzUsd !== undefined);
  const sums = [0, 0, 0, 0, 0, 0, 0];
  const counts = [0, 0, 0, 0, 0, 0, 0];
  withVal.forEach((d) => {
    const wd = new Date(d.date + "T00:00:00Z").getUTCDay();
    sums[wd] += d.tagesumsatzUsd;
    counts[wd] += 1;
  });
  return sums.map((s, i) => (counts[i] ? s / counts[i] : null));
}

// Hochrechnung des laufenden Monats, identisch zu computeMonthProjection() im
// Dashboard (Nutzer-Anforderung 20.08.2026, 2. Runde: "liefere die Monatsprognose
// mit, bis Monatsende, dann neu generieren") - wird bei jedem Mailversand live neu
// berechnet (kein gespeicherter Zustand), daher automatisch korrekt nach jedem
// Monatswechsel.
function computeMonthProjectionGs(daily, year, month) {
  const avgs = computeWeekdayAveragesGs(daily);
  const withVal = daily.filter((d) => d.tagesumsatzUsd !== null && d.tagesumsatzUsd !== undefined);
  const fallback = withVal.length ? withVal.reduce((a, d) => a + d.tagesumsatzUsd, 0) / withVal.length : 0;
  const byDate = {};
  daily.forEach((d) => { byDate[d.date] = d; });
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let sum = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const row = byDate[iso];
    if (row && row.tagesumsatzUsd !== null && row.tagesumsatzUsd !== undefined) {
      sum += row.tagesumsatzUsd;
    } else {
      const wd = new Date(iso + "T00:00:00Z").getUTCDay();
      sum += avgs[wd] !== null && avgs[wd] !== undefined ? avgs[wd] : fallback;
    }
  }
  return sum;
}

// Einfache proportionale Jahres-Hochrechnung, identisch zur Formel im Dashboard
// (buildYearlyBars: data.thisYearEur * (daysInYear / daysElapsed)) - Nutzer-
// Anforderung 20.08.2026, 2. Runde: "liefere die aktualisierte Jahresprognose aus".
function computeYearProjectionGs(thisYearEur) {
  const now = new Date();
  const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const daysElapsed = Math.max(1, Math.floor((now - startOfYear) / 86400000) + 1);
  const y = now.getUTCFullYear();
  const isLeap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const daysInYear = isLeap ? 366 : 365;
  return thisYearEur * (daysInYear / daysElapsed);
}

// Tagesumsatz-Balken der aktuellen (Montag-verankerten) Kalenderwoche - identisch
// zum Chart "Tagesumsatz (diese Woche)" in der Tag-Ansicht des Dashboards
// (buildWeekCompare -> thisWeekDailyUsd in html-dashboard/index.html). Nutzer-
// Anforderung 20.08.2026, 2. Runde: "liefere in der Mail den Graphen mit, der bei
// Tag (Do 20.08.) die ganze Woche vollstaendig generiert wurde" - reine Ist-Werte
// fuer die bereits vergangenen Tage, keine erfundene Prognose-Ueberlagerung
// (identisch zum Original-Chart im Dashboard).
function buildCurrentWeekDailyUsdGs(daily) {
  const byWeek = {};
  (daily || []).forEach((p) => {
    const wk = isoWeekKeyGs(p.date);
    (byWeek[wk] = byWeek[wk] || []).push(p);
  });
  const weekKeys = Object.keys(byWeek).sort();
  if (!weekKeys.length) return null;
  const thisWeekKey = weekKeys[weekKeys.length - 1];
  const thisWeek = byWeek[thisWeekKey];
  const dayNames = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  const labels = dayNames.map((name, i) => {
    const d = new Date(thisWeekKey + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + i);
    return `${name} ${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.`;
  });
  const values = dayNames.map((_, i) => {
    const row = thisWeek[i];
    return row && row.tagesumsatzUsd !== null && row.tagesumsatzUsd !== undefined ? row.tagesumsatzUsd : null;
  });
  return { labels, values };
}

// Rendert den Tagesumsatz-Balken der aktuellen Woche als PNG (Apps-Script-
// Charts-Service, serverseitig - eine Email kann kein Chart.js ausfuehren) und
// liefert ihn als Blob fuer den Inline-Bild-Versand (inlineImages, kein Anhang -
// direkt sichtbar im Mailtext). Farben identisch zum Dashboard-Akzent (amber
// #FF8A1F), Hintergrund identisch zum dunklen CI-Kartenhintergrund der Mail.
function buildWeeklyChartBlob(daily) {
  const week = buildCurrentWeekDailyUsdGs(daily);
  if (!week) return null;
  const dataTable = Charts.newDataTable()
    .addColumn(Charts.ColumnType.STRING, "Tag")
    .addColumn(Charts.ColumnType.NUMBER, "USD");
  week.labels.forEach((label, i) => {
    const v = week.values[i];
    dataTable.addRow([label, v === null || v === undefined ? 0 : v]);
  });
  const chart = Charts.newColumnChart()
    .setDataTable(dataTable.build())
    .setDimensions(600, 260)
    .setColors([EMAIL_COLOR_TREND_UP])
    .setBackgroundColor(EMAIL_COLOR_CARD_BG)
    .setTitle("Tagesumsatz (diese Woche)")
    .setOption("titleTextStyle", { color: EMAIL_COLOR_TEXT, fontSize: 14 })
    .setOption("hAxis", { textStyle: { color: EMAIL_COLOR_MUTED } })
    .setOption("vAxis", { textStyle: { color: EMAIL_COLOR_MUTED }, gridlines: { color: EMAIL_COLOR_CARD_BORDER } })
    .setOption("legend", { position: "none" })
    .setOption("chartArea", { backgroundColor: EMAIL_COLOR_CARD_BG })
    .build();
  return chart.getAs("image/png").setName("wochenchart.png");
}

function sendWeeklyReportEmail() {
  const data = computeSummary();
  // Nutzer-Anforderung 20.08.2026: Wochenreport IMMER an diese Adresse - bewusst
  // fest verdrahtet statt ueber eine (evtl. nicht gesetzte) Script-Property, damit
  // der Versand nie stillschweigend an eine andere Adresse (z.B. den ausfuehrenden
  // Google-Account) geht. Keine sicherheitsrelevante Information (keine Geheimnisse,
  // keine Tokens) - unbedenklich im Code.
  const recipient = "info@thorsten-schmidt.de";
  const weekly = data.history.weekly || [];
  const latest = weekly.length ? weekly[weekly.length - 1] : null;

  // Nutzer-Feedback 20.08.2026 (2. Runde): "die Tausender Punkte fehlen" - toFixed()
  // liefert keine Tausendertrennzeichen, Intl.NumberFormat("de-DE", ...) dagegen
  // schon (identisch zu deNumberFmt im Dashboard, html-dashboard/index.html) und
  // erzeugt automatisch "1.234,56" statt "1234.56".
  const deNumberFmtGs = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtEurGs = (n) => (n === null || n === undefined ? "—" : `${deNumberFmtGs.format(Number(n))} €`);
  const fmtUsdGs = (n) => (n === null || n === undefined ? "—" : `${deNumberFmtGs.format(Number(n))} $`);
  const fmtPctGs = (n) => (n === null || n === undefined ? "—" : `${n >= 0 ? "▲" : "▼"} ${Math.abs(n).toFixed(1)}%`);
  const pctColor = (n) => (n === null || n === undefined ? EMAIL_COLOR_MUTED : n >= 0 ? EMAIL_COLOR_TREND_UP : EMAIL_COLOR_TREND_DOWN);

  const dailyHistory = data.history.daily || [];
  const monthProjectionUsd = computeMonthProjectionGs(dailyHistory, new Date().getFullYear(), new Date().getMonth() + 1);
  const yearProjectionEur = computeYearProjectionGs(data.thisYearEur);
  const weeklyChartBlob = buildWeeklyChartBlob(dailyHistory);

  const latestDateLabel = latest ? Utilities.formatDate(new Date(latest.weekStart), "Europe/Berlin", "dd.MM.yyyy") : "—";
  const kwLabel = latest ? `KW${isoWeekNumber(new Date(latest.weekStart))}` : "";

  const recentRowsHtml = [...weekly].slice(-5).reverse().map((w) => {
    const paid = w.status === "Paid";
    const statusLabel = paid ? "Ausgezahlt" : w.status === "Pending" ? "Ausstehend" : (w.status || "—");
    const statusColor = paid ? EMAIL_COLOR_SUCCESS : EMAIL_COLOR_PENDING;
    return `<tr>
      <td style="padding:6px 10px;border-bottom:1px solid ${EMAIL_COLOR_CARD_BORDER};font-family:${EMAIL_FONT_BODY};font-size:13px;color:${EMAIL_COLOR_TEXT};">${Utilities.formatDate(new Date(w.weekStart), "Europe/Berlin", "dd.MM.yyyy")}</td>
      <td style="padding:6px 10px;border-bottom:1px solid ${EMAIL_COLOR_CARD_BORDER};text-align:right;font-family:${EMAIL_FONT_NUM};font-size:13px;color:${EMAIL_COLOR_TEXT};">${fmtEurGs(w.eur)}</td>
      <td style="padding:6px 10px;border-bottom:1px solid ${EMAIL_COLOR_CARD_BORDER};font-family:${EMAIL_FONT_BODY};font-size:13px;color:${statusColor};">${statusLabel}</td>
    </tr>`;
  }).join("");

  // Aufbau bewusst 1:1 an html-dashboard/index.html angelehnt (Dark-Mode-Variante,
  // siehe EMAIL_COLOR_* oben): dunkler CI-Hintergrund, Karten mit --card-border/
  // 10px-Radius (.card-Klasse) in Kartenblau, Logo+Titel zentriert wie im <header>,
  // Archivo fuer Zahlen/Ueberschriften, Inter fuer Fliesstext, IBM Plex Mono fuer
  // tabellarische Zahlen (.font-num).
  const html = `
  <div style="background:${EMAIL_COLOR_BG};padding:24px 16px;">
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Archivo:wght@700;800;900&family=Inter:wght@400;500;600&family=IBM+Plex+Mono:wght@500&display=swap');
      /* Nutzer-Anforderung 20.08.2026 (2. Runde): "alles sinnvoll auch responsiv
         angeordnet" - auf schmalen Bildschirmen (Mail-App auf dem Handy) wird die
         3-Karten-Zeile von nebeneinander (33%) auf volle Breite untereinander
         gestapelt umgeschaltet. Wird von Gmail/Apple Mail auf iOS/Android
         unterstuetzt; Clients ohne Media-Query-Support (u.a. manche Outlook-
         Versionen) zeigen einfach das feste 3-Spalten-Layout, bleibt also nutzbar. */
      @media (max-width: 480px) {
        .stack-cell { display: block !important; width: 100% !important; padding: 0 0 8px 0 !important; }
        .email-container { padding: 0 4px !important; }
        .week-chart-img { width: 100% !important; height: auto !important; }
      }
    </style>
    <div class="email-container" style="max-width:600px;margin:0 auto;font-family:${EMAIL_FONT_BODY};color:${EMAIL_COLOR_TEXT};">

      <div style="text-align:center;padding-bottom:16px;">
        <img src="${EMAIL_LOGO_DATA_URI}" width="40" height="40" alt="Logo" style="display:block;margin:0 auto 4px;border-radius:8px;" />
        <p style="margin:0;font-family:${EMAIL_FONT_DISPLAY};font-weight:900;font-size:18px;line-height:1.2;color:${EMAIL_COLOR_TEXT};">ElevenLabs Einnahmen</p>
        <p style="margin:2px 0 0;font-size:12px;font-weight:500;color:${EMAIL_COLOR_MUTED};">Wochenreport · ${kwLabel} · Stand ${latestDateLabel}</p>
      </div>

      <div style="background:${EMAIL_COLOR_CARD_BG};border:1px solid ${EMAIL_COLOR_CARD_BORDER};border-radius:10px;padding:16px;text-align:center;margin-bottom:12px;">
        <p style="margin:0 0 2px;font-size:12px;font-weight:500;color:${EMAIL_COLOR_MUTED};">Letzte Abrechnung (EUR)</p>
        <p style="margin:0;font-family:${EMAIL_FONT_DISPLAY};font-weight:900;font-size:30px;line-height:1.2;color:${EMAIL_COLOR_TEXT};">${fmtEurGs(latest ? latest.eur : null)}</p>
        <p style="margin:4px 0 0;font-family:${EMAIL_FONT_NUM};font-size:13px;color:${pctColor(data.thisWeekVsLastWeekPct)};">${fmtPctGs(data.thisWeekVsLastWeekPct)} ggü. Vorwoche</p>
      </div>

      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:12px;">
        <tr>
          <td class="stack-cell" width="33.33%" style="padding:0 4px 0 0;">
            <div style="background:${EMAIL_COLOR_CARD_BG};border:1px solid ${EMAIL_COLOR_CARD_BORDER};border-radius:10px;padding:10px;text-align:center;">
              <p style="margin:0 0 2px;font-size:11px;font-weight:500;color:${EMAIL_COLOR_MUTED};">Diese Woche (USD)</p>
              <p style="margin:0;font-family:${EMAIL_FONT_NUM};font-weight:700;font-size:15px;color:${EMAIL_COLOR_TEXT};">${fmtUsdGs(data.thisWeekUsdNet)}</p>
            </div>
          </td>
          <td class="stack-cell" width="33.33%" style="padding:0 4px;">
            <div style="background:${EMAIL_COLOR_CARD_BG};border:1px solid ${EMAIL_COLOR_CARD_BORDER};border-radius:10px;padding:10px;text-align:center;">
              <p style="margin:0 0 2px;font-size:11px;font-weight:500;color:${EMAIL_COLOR_MUTED};">Ø pro Tag</p>
              <p style="margin:0;font-family:${EMAIL_FONT_NUM};font-weight:700;font-size:15px;color:${EMAIL_COLOR_TEXT};">${fmtUsdGs(data.avgDailyUsd)}</p>
            </div>
          </td>
          <td class="stack-cell" width="33.33%" style="padding:0 0 0 4px;">
            <div style="background:${EMAIL_COLOR_CARD_BG};border:1px solid ${EMAIL_COLOR_CARD_BORDER};border-radius:10px;padding:10px;text-align:center;">
              <p style="margin:0 0 2px;font-size:11px;font-weight:500;color:${EMAIL_COLOR_MUTED};">Kurs USD→EUR</p>
              <p style="margin:0;font-family:${EMAIL_FONT_NUM};font-weight:700;font-size:15px;color:${EMAIL_COLOR_TEXT};">${data.fxRateUsdEur ? data.fxRateUsdEur.toFixed(4) : "—"}</p>
            </div>
          </td>
        </tr>
      </table>

      ${weeklyChartBlob ? `<div style="background:${EMAIL_COLOR_CARD_BG};border:1px solid ${EMAIL_COLOR_CARD_BORDER};border-radius:10px;padding:12px;margin-bottom:12px;text-align:center;">
        <img src="cid:weeklyChart" alt="Tagesumsatz diese Woche" class="week-chart-img" width="576" style="display:block;width:100%;max-width:576px;height:auto;margin:0 auto;border-radius:6px;" />
      </div>` : ""}

      <div style="background:${EMAIL_COLOR_CARD_BG};border:1px solid ${EMAIL_COLOR_CARD_BORDER};border-radius:10px;padding:4px 16px;margin-bottom:12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="padding:10px 0;border-top:1px solid ${EMAIL_COLOR_CARD_BORDER};">
              <span style="font-size:13px;color:${EMAIL_COLOR_MUTED};">Dieser Monat (EUR)</span><br>
              <span style="font-family:${EMAIL_FONT_NUM};font-size:16px;font-weight:700;color:${EMAIL_COLOR_TEXT};">${fmtEurGs(data.thisMonthEur)}</span>
              <span style="font-family:${EMAIL_FONT_NUM};font-size:12px;color:${EMAIL_COLOR_MUTED};"> (Vormonat: ${fmtEurGs(data.lastMonthEur)})</span><br>
              <span style="font-family:${EMAIL_FONT_NUM};font-size:12px;color:${EMAIL_COLOR_TREND_UP};">Prognose bis Monatsende: ~${fmtUsdGs(monthProjectionUsd)}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-top:1px solid ${EMAIL_COLOR_CARD_BORDER};">
              <span style="font-size:13px;color:${EMAIL_COLOR_MUTED};">Dieses Jahr (EUR)</span><br>
              <span style="font-family:${EMAIL_FONT_NUM};font-size:16px;font-weight:700;color:${EMAIL_COLOR_TEXT};">${fmtEurGs(data.thisYearEur)}</span>
              <span style="font-family:${EMAIL_FONT_NUM};font-size:12px;color:${EMAIL_COLOR_MUTED};"> (Vorjahr bis hierhin: ${fmtEurGs(data.lastYearEurSamePeriod)})</span><br>
              <span style="font-family:${EMAIL_FONT_NUM};font-size:12px;color:${EMAIL_COLOR_TREND_UP};">Prognose Jahresende: ~${fmtEurGs(yearProjectionEur)}</span>
            </td>
          </tr>
        </table>
      </div>

      <div style="background:${EMAIL_COLOR_CARD_BG};border:1px solid ${EMAIL_COLOR_CARD_BORDER};border-radius:10px;padding:14px 16px;">
        <p style="font-family:${EMAIL_FONT_DISPLAY};font-size:14px;font-weight:800;color:${EMAIL_COLOR_TEXT};margin:0 0 8px;">Letzte Auszahlungen</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
          <thead>
            <tr style="text-align:left;">
              <th style="padding:6px 10px 6px 0;font-family:${EMAIL_FONT_BODY};font-size:11px;font-weight:600;color:${EMAIL_COLOR_MUTED};">Woche ab</th>
              <th style="padding:6px 10px;font-family:${EMAIL_FONT_BODY};font-size:11px;font-weight:600;color:${EMAIL_COLOR_MUTED};text-align:right;">EUR</th>
              <th style="padding:6px 0 6px 10px;font-family:${EMAIL_FONT_BODY};font-size:11px;font-weight:600;color:${EMAIL_COLOR_MUTED};">Status</th>
            </tr>
          </thead>
          <tbody>${recentRowsHtml}</tbody>
        </table>
      </div>

      <p style="font-size:11px;color:${EMAIL_COLOR_MUTED};margin:16px 0 0;text-align:center;">Automatischer Wochenreport · Letzter Datenpunkt: ${data.lastUpdated ? Utilities.formatDate(new Date(data.lastUpdated), "Europe/Berlin", "dd.MM.yyyy, HH:mm") : "—"}</p>
    </div>
  </div>`;

  const mailOptions = {
    to: recipient,
    subject: `ElevenLabs Wochenreport – ${kwLabel || Utilities.formatDate(new Date(), "Europe/Berlin", "dd.MM.yyyy")}`,
    htmlBody: html,
  };
  if (weeklyChartBlob) {
    mailOptions.inlineImages = { weeklyChart: weeklyChartBlob };
  }
  MailApp.sendEmail(mailOptions);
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
