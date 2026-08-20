import Foundation
import SwiftUI

/// Portiert 1:1 die Vergleichs-Logik aus html-dashboard/index.html (buildDayCompare /
/// buildWeekCompare / buildMonthCompare / buildYearCompare), damit App und HTML-
/// Dashboard exakt dieselben Werte zeigen (Nutzer-Anforderung: "vollwertig das
/// gleiche koennen").
struct ComparePoint: Identifiable {
    let id: Int
    let label: String
    let thisValue: Double?
    let lastValue: Double?
    var lastYearValue: Double? = nil
    var seasonalHint: String? = nil
}

struct CompareSeries {
    let points: [ComparePoint]
    let thisLabel: String
    let lastLabel: String
    var lastYearLabel: String? = nil
}

enum ChartRange: String, CaseIterable, Identifiable {
    case daily, weekly, monthly, yearly, total
    var id: String { rawValue }
}

/// "Tag": 24h-Fenster ab der woechentlichen Ablesezeit (nicht Mitternacht) - siehe
/// Nutzer-Feedback 18.08.2026 ("heute ab 11:59 bis morgen 11:58 sind 24h").
func buildDayCompare(intraday: [EarningsData.IntradayPoint], readoutTimeWeeklyIso: String, daily: [EarningsData.DailyPoint] = []) -> CompareSeries? {
    guard let anchor = parseIso(readoutTimeWeeklyIso) else { return nil }
    let dayMs: TimeInterval = 24 * 60 * 60
    let now = Date()
    let windowsElapsed = floor(now.timeIntervalSince(anchor) / dayMs)
    let windowStart = anchor.addingTimeInterval(windowsElapsed * dayMs)
    let prevWindowStart = windowStart.addingTimeInterval(-dayMs)

    func pointsIn(_ start: Date) -> [EarningsData.IntradayPoint] {
        intraday.filter {
            guard let t = parseIso($0.ts) else { return false }
            return t >= start && t < start.addingTimeInterval(dayMs)
        }
    }
    let thisWindow = pointsIn(windowStart)
    let lastWindow = pointsIn(prevWindowStart)

    let timeFmt = DateFormatter()
    timeFmt.locale = Locale(identifier: "de_DE")
    timeFmt.dateFormat = "HH:mm"

    // Bugfix (Nutzer-Feedback 18.08.2026): Stunden-Raster war zu grob fuer den
    // 15-Minuten-Collector-Takt - mehrere Punkte pro Stunde ueberschrieben sich
    // gegenseitig. 15-Minuten-Raster passt exakt zum Collector-Takt.
    let slotMin = 15.0
    let slotSec = slotMin * 60
    let slotCount = Int(24 * 60 / slotMin) + 1 // 97

    func bucket(_ pts: [EarningsData.IntradayPoint], start: Date) -> [Double?] {
        var arr = [Double?](repeating: nil, count: slotCount)
        for p in pts {
            guard let t = parseIso(p.ts) else { continue }
            let i = Int((t.timeIntervalSince(start) / slotSec).rounded())
            if i >= 0, i < slotCount { arr[i] = p.usd }
        }
        return arr
    }
    let thisValues = bucket(thisWindow, start: windowStart)
    let lastValues = lastWindow.isEmpty ? [Double?](repeating: nil, count: slotCount) : bucket(lastWindow, start: prevWindowStart)
    let hasLast = !lastWindow.isEmpty

    let labels = (0..<slotCount).map { i in timeFmt.string(from: windowStart.addingTimeInterval(Double(i) * slotSec)) }

    // Vorjahres-Referenzpunkt: echte Stundenwerte von vor einem Jahr existieren nicht
    // (Intraday-Erfassung startete erst 18.08.2026) - stattdessen der damalige
    // Tages-ENDwert als flache Referenzlinie.
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = berlinTZ
    let windowDayComps = cal.dateComponents([.year, .month, .day], from: windowStart)
    var lastYearRefValue: Double?
    var lastYearLabel: String?
    if let windowDay = cal.date(from: windowDayComps), let lastYearDate = cal.date(byAdding: .day, value: -364, to: windowDay) {
        let outFmt = DateFormatter()
        outFmt.dateFormat = "yyyy-MM-dd"
        outFmt.timeZone = TimeZone(identifier: "UTC")
        let lastYearIso = outFmt.string(from: lastYearDate)
        if let entry = daily.first(where: { $0.date == lastYearIso }) {
            lastYearRefValue = entry.tagesumsatzUsd
            let labelFmt = DateFormatter()
            labelFmt.dateFormat = "dd.MM."
            labelFmt.timeZone = TimeZone(identifier: "UTC")
            lastYearLabel = "Vorjahr (Tagesumsatz \(labelFmt.string(from: lastYearDate)))"
        }
    }

    let points = (0..<slotCount).map { i in
        ComparePoint(id: i, label: labels[i], thisValue: thisValues[i], lastValue: hasLast ? lastValues[i] : nil, lastYearValue: lastYearRefValue)
    }
    return CompareSeries(points: points, thisLabel: "Heute (ab Ablesezeit)", lastLabel: "Vortag (gleicher Zeitraum)", lastYearLabel: lastYearRefValue != nil ? lastYearLabel : nil)
}

/// Montag-verankerter ISO-Wochenschluessel.
private func isoWeekKey(_ dateStr: String) -> String? {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "UTC")!
    let fmt = DateFormatter()
    fmt.dateFormat = "yyyy-MM-dd"
    fmt.timeZone = TimeZone(identifier: "UTC")
    guard let d = fmt.date(from: dateStr) else { return nil }
    let weekday = cal.component(.weekday, from: d) // 1=So...7=Sa
    let dayOffset = (weekday + 5) % 7 // Mo=0...So=6
    guard let monday = cal.date(byAdding: .day, value: -dayOffset, to: d) else { return nil }
    return fmt.string(from: monday)
}

func buildWeekCompare(daily: [EarningsData.DailyPoint]) -> CompareSeries? {
    var byWeek: [String: [EarningsData.DailyPoint]] = [:]
    for p in daily {
        guard let wk = isoWeekKey(p.date) else { continue }
        byWeek[wk, default: []].append(p)
    }
    let weekKeys = byWeek.keys.sorted()
    guard weekKeys.count >= 2 else { return nil }
    let thisWeek = byWeek[weekKeys[weekKeys.count - 1]] ?? []
    let lastWeek = byWeek[weekKeys[weekKeys.count - 2]] ?? []
    let dayNames = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]

    let fmt = DateFormatter()
    fmt.dateFormat = "yyyy-MM-dd"
    fmt.timeZone = TimeZone(identifier: "UTC")
    guard let mondayDate = fmt.date(from: weekKeys[weekKeys.count - 1]) else { return nil }
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "UTC")!

    // Vorjahr: die Woche exakt 364 Tage (52 Wochen) vor dieser Woche - gleiche
    // Wochentag-Ausrichtung (Montag), damit die Punkte exakt vergleichbar sind.
    let lastYearMonday = cal.date(byAdding: .day, value: -364, to: mondayDate)
    let lastYearKey = lastYearMonday.map { fmt.string(from: $0) }
    let lastYearWeek = lastYearKey.flatMap { byWeek[$0] }
    let lastYearWeekNum = lastYearMonday.map { isoWeekNumber($0) }

    let points = (0..<7).map { i -> ComparePoint in
        let d = cal.date(byAdding: .day, value: i, to: mondayDate) ?? mondayDate
        let dayNum = cal.component(.day, from: d)
        let monthNum = cal.component(.month, from: d)
        let label = "\(dayNames[i]) \(String(format: "%02d", dayNum)).\(String(format: "%02d", monthNum))."
        return ComparePoint(
            id: i,
            label: label,
            thisValue: i < thisWeek.count ? thisWeek[i].usd : nil,
            lastValue: i < lastWeek.count ? lastWeek[i].usd : nil,
            lastYearValue: lastYearWeek.flatMap { i < $0.count ? $0[i].usd : nil }
        )
    }
    return CompareSeries(
        points: points, thisLabel: "Diese Woche", lastLabel: "Vorwoche",
        lastYearLabel: lastYearWeek != nil ? "Vorjahr (KW\(lastYearWeekNum ?? 0))" : nil
    )
}

// MARK: - Tagesumsatz-Balkendiagramm "diese Woche" (Nutzer-Feedback 20.08.2026)

/// Daten fuer das Balkendiagramm "Tagesumsatz (diese Woche)" - Pendant zum
/// 2/3+1/3-Layout im HTML-Dashboard. Anders als buildWeekCompare (kumulierter
/// Wochenzaehler `usd`) nutzt dies den echten Tagesumsatz `tagesumsatzUsd` je Tag,
/// plus zwei Referenz-Durchschnitte (Vorwoche, dieselbe KW im Vorjahr).
struct WeekDailyBars {
    let labels: [String]
    let values: [Double?]
    let readoutDayIndex: Int?
    let readoutLabel: String
    let avgDailyUsd: Double?
    let lastWeekAvg: Double?
    let lastYearWeekAvg: Double?
}

func buildWeekDailyBars(_ data: EarningsData) -> WeekDailyBars? {
    var byWeek: [String: [EarningsData.DailyPoint]] = [:]
    for p in data.history.daily {
        guard let wk = isoWeekKey(p.date) else { continue }
        byWeek[wk, default: []].append(p)
    }
    let weekKeys = byWeek.keys.sorted()
    guard let thisWeekKey = weekKeys.last else { return nil }
    let thisWeek = byWeek[thisWeekKey] ?? []
    let dayNames = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]

    let fmt = DateFormatter()
    fmt.dateFormat = "yyyy-MM-dd"
    fmt.timeZone = TimeZone(identifier: "UTC")
    guard let mondayDate = fmt.date(from: thisWeekKey) else { return nil }
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "UTC")!

    let labels = (0..<7).map { i -> String in
        let d = cal.date(byAdding: .day, value: i, to: mondayDate) ?? mondayDate
        let dayNum = cal.component(.day, from: d)
        let monthNum = cal.component(.month, from: d)
        return "\(dayNames[i]) \(String(format: "%02d", dayNum)).\(String(format: "%02d", monthNum))."
    }
    let values = (0..<7).map { i -> Double? in i < thisWeek.count ? thisWeek[i].tagesumsatzUsd : nil }

    let lastWeek = weekKeys.count >= 2 ? (byWeek[weekKeys[weekKeys.count - 2]] ?? []) : []
    let lastWeekValues = (0..<7).map { i -> Double? in i < lastWeek.count ? lastWeek[i].tagesumsatzUsd : nil }

    let lastYearMonday = cal.date(byAdding: .day, value: -364, to: mondayDate)
    let lastYearWeek = lastYearMonday.flatMap { byWeek[fmt.string(from: $0)] } ?? []
    let lastYearValues = (0..<7).map { i -> Double? in i < lastYearWeek.count ? lastYearWeek[i].tagesumsatzUsd : nil }

    func avgOf(_ arr: [Double?]) -> Double? {
        let vals = arr.compactMap { $0 }
        return vals.isEmpty ? nil : vals.reduce(0, +) / Double(vals.count)
    }

    // Balken sind Montag-verankert, die Abrechnungsperiode beginnt aber erst mit der
    // Ablesezeit - Tage davor gehoeren noch zur Vorwoche (siehe readoutLinePlugin im
    // HTML-Dashboard).
    var readoutDayIndex: Int?
    if let readout = parseIso(data.readoutTimeWeekly) {
        let idx = Int((readout.timeIntervalSince(mondayDate) / (24 * 60 * 60)).rounded())
        if idx >= 0, idx <= 6 { readoutDayIndex = idx }
    }
    let readoutTimeLabel: String = {
        guard let d = parseIso(data.readoutTimeWeekly) else { return "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "de_DE")
        f.dateFormat = "HH:mm"
        return f.string(from: d)
    }()
    let readoutLabel: String = {
        guard let idx = readoutDayIndex else { return "neue Woche" }
        return "neue Woche ab \(dayNames[idx]), \(readoutTimeLabel)"
    }()

    return WeekDailyBars(
        labels: labels,
        values: values,
        readoutDayIndex: readoutDayIndex,
        readoutLabel: readoutLabel,
        avgDailyUsd: data.avgDailyUsd,
        lastWeekAvg: avgOf(lastWeekValues),
        lastYearWeekAvg: avgOf(lastYearValues)
    )
}

func buildMonthCompare(daily: [EarningsData.DailyPoint]) -> CompareSeries? {
    var byMonth: [String: [EarningsData.DailyPoint]] = [:]
    for p in daily {
        let mk = String(p.date.prefix(7))
        byMonth[mk, default: []].append(p)
    }
    let monthKeys = byMonth.keys.sorted()
    guard monthKeys.count >= 2 else { return nil }
    let thisMonthKey = monthKeys[monthKeys.count - 1]
    let thisMonth = byMonth[thisMonthKey] ?? []
    let lastMonth = byMonth[monthKeys[monthKeys.count - 2]] ?? []
    let maxLen = max(thisMonth.count, lastMonth.count, 28)
    let dayNames = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"]

    let fmt = DateFormatter()
    fmt.dateFormat = "yyyy-MM-dd"
    fmt.timeZone = TimeZone(identifier: "UTC")
    guard let firstOfMonth = fmt.date(from: "\(thisMonthKey)-01") else { return nil }
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "UTC")!

    // Vorjahr: derselbe Kalendermonat im Vorjahr.
    let monthKeyParts = thisMonthKey.split(separator: "-")
    let lastYearMonthKey = monthKeyParts.count == 2 ? "\(Int(monthKeyParts[0])! - 1)-\(monthKeyParts[1])" : nil
    let lastYearMonth = lastYearMonthKey.flatMap { byMonth[$0] }
    let monthNamesShort = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"]
    let lastYearMonthLabel = monthKeyParts.count == 2 ? monthNamesShort[(Int(monthKeyParts[1]) ?? 1) - 1] : ""

    let points = (0..<maxLen).map { i -> ComparePoint in
        let d = cal.date(byAdding: .day, value: i, to: firstOfMonth) ?? firstOfMonth
        let weekday = cal.component(.weekday, from: d) - 1 // 0=So
        let label = "\(dayNames[weekday]) \(i + 1)."
        return ComparePoint(
            id: i,
            label: label,
            thisValue: i < thisMonth.count ? thisMonth[i].usd : nil,
            lastValue: i < lastMonth.count ? lastMonth[i].usd : nil,
            lastYearValue: lastYearMonth.flatMap { i < $0.count ? $0[i].usd : nil }
        )
    }
    return CompareSeries(
        points: points, thisLabel: "Dieser Monat", lastLabel: "Vormonat",
        lastYearLabel: lastYearMonth != nil ? "Vorjahr (\(lastYearMonthLabel))" : nil
    )
}

func buildYearCompare(monthly: [EarningsData.MonthlyPoint]) -> CompareSeries? {
    var byYear: [String: [Int: Double]] = [:]
    for m in monthly {
        let parts = m.month.split(separator: "-")
        guard parts.count == 2, let mm = Int(parts[1]) else { continue }
        let y = String(parts[0])
        byYear[y, default: [:]][mm] = m.eur
    }
    let years = byYear.keys.sorted()
    guard years.count >= 2 else { return nil }
    let thisYear = years[years.count - 1]
    let lastYear = years[years.count - 2]
    let monthNames = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"]

    let points = (0..<12).map { i in
        ComparePoint(
            id: i,
            label: monthNames[i],
            thisValue: byYear[thisYear]?[i + 1],
            lastValue: byYear[lastYear]?[i + 1]
        )
    }
    return CompareSeries(points: points, thisLabel: thisYear, lastLabel: lastYear)
}

/// "Gesamt": voller Verlauf seit Aufzeichnungsbeginn, ohne Vergleichslinie. Monatsmarken
/// ("04.2025") statt Einzeldaten.
func totalSeries(weekly: [EarningsData.WeeklyPoint]) -> [ComparePoint] {
    let hints = computeSeasonalDips(weekly)
    return weekly.enumerated().map { i, w in
        let iso = w.weekStart
        let label = iso.count >= 7 ? "\(iso.prefix(7).suffix(2)).\(iso.prefix(4))" : ""
        return ComparePoint(id: i, label: label, thisValue: w.eur, lastValue: nil, seasonalHint: hints[i])
    }
}

// MARK: - Balkendiagramme Tag/Woche/Monat/Jahr (Nutzer-Feedback 20.08.2026: "vollwertig
// das gleiche koennen" wie das HTML-Dashboard) - Pendant zu buildWeeklyBars/
// buildMonthlyBars/buildYearlyBars in index.html. buildWeekDailyBars() oben bleibt fuer
// die "Tag"-Ansicht (dort zeigt das HTML-Dashboard seit dem 20.08.2026 den
// Tagesumsatz-Balken, nicht mehr in "Woche" - siehe HistoryView).

struct BarReferenceLine {
    let value: Double
    let color: Color
    let label: String
    let unit: String
}

/// Generisches Balken-Datenpaket fuer Woche/Monat/Jahr - `projectionRemainder` traegt
/// (falls gesetzt) den Prognose-Restbetrag als 2. gestapeltes Segment auf dem letzten
/// Balken (Woche/Jahr); `projectedIndex` markiert stattdessen einen einzelnen bereits
/// hochgerechneten Balken mit "~"-Praefix (Monat) - beide Mechanismen spiegeln exakt
/// die zwei Prognose-Darstellungen aus dem HTML-Dashboard.
struct PeriodBars {
    let title: String
    let labels: [String]
    let values: [Double?]
    var projectionRemainder: [Double?]? = nil
    var projectedIndex: Int? = nil
    let unit: String
    var referenceLines: [BarReferenceLine] = []
}

/// Hochrechnung des laufenden Monats aus dem bisherigen Datenstand - dieselbe
/// wochentag-bewusste Methode wie computeWeekProjection: fuer jeden Tag des Monats der
/// echte Tagesumsatz falls bekannt, sonst der Wochentags-Durchschnitt (faellt auf den
/// Gesamtschnitt zurueck, wenn fuer den Wochentag noch keine eigene Historie vorliegt).
func computeMonthProjection(_ daily: [EarningsData.DailyPoint], year: Int, month: Int) -> Double {
    let (avgs, _) = computeWeekdayAverages(daily)
    let withVal = daily.compactMap { $0.tagesumsatzUsd }
    let fallback = withVal.isEmpty ? 0 : withVal.reduce(0, +) / Double(withVal.count)
    var byDate = [String: EarningsData.DailyPoint]()
    for d in daily { byDate[d.date] = d }
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "UTC")!
    guard let firstOfMonth = cal.date(from: DateComponents(year: year, month: month, day: 1)),
          let range = cal.range(of: .day, in: .month, for: firstOfMonth) else { return 0 }
    var sum = 0.0
    for day in range {
        let iso = "\(year)-\(String(format: "%02d", month))-\(String(format: "%02d", day))"
        if let row = byDate[iso], let t = row.tagesumsatzUsd {
            sum += t
        } else if let date = cal.date(from: DateComponents(year: year, month: month, day: day)) {
            let wd = cal.component(.weekday, from: date)
            sum += avgs[wd] ?? fallback
        } else {
            sum += fallback
        }
    }
    return sum
}

/// "Wochenerlöse (letzte 12 Wochen)" fuer die "Woche"-Ansicht - Summe der echten
/// Tagesumsaetze je Kalenderwoche (Montag-verankert). Der letzte (laufende) Balken
/// bekommt zusaetzlich den Prognose-Restbetrag als transparenten Aufsatz (analog zur
/// Jahresansicht), berechnet ueber denselben computeWeekProjection()-Wert wie in
/// OverviewView.
func buildWeeklyBars(_ data: EarningsData) -> PeriodBars? {
    let daily = data.history.daily
    guard !daily.isEmpty else { return nil }
    var byWeekTotal = [String: Double]()
    for d in daily {
        guard let t = d.tagesumsatzUsd, let wk = isoWeekKey(d.date) else { continue }
        byWeekTotal[wk, default: 0] += t
    }
    let weekKeys = Array(byWeekTotal.keys.sorted().suffix(12))
    guard !weekKeys.isEmpty else { return nil }
    let labels = weekKeys.map { wk -> String in
        guard let d = parseIso(wk + "T00:00:00Z") else { return "" }
        return "KW\(isoWeekNumber(d))"
    }
    let values: [Double?] = weekKeys.map { byWeekTotal[$0] }

    var projectionRemainder: [Double?]? = nil
    if let projection = computeWeekProjection(data) {
        let lastIdx = weekKeys.count - 1
        projectionRemainder = weekKeys.enumerated().map { i, wk in
            i == lastIdx ? max(0, projection - (byWeekTotal[wk] ?? 0)) : nil
        }
    }
    return PeriodBars(title: "Wochenerlöse (letzte 12 Wochen)", labels: labels, values: values, projectionRemainder: projectionRemainder, unit: "$")
}

/// "Monatsumsätze (letzte 13 Monate)" fuer die "Monat"-Ansicht - 13 statt 12 Monate,
/// damit derselbe Monat vor einem Jahr direkt neben dem laufenden Monat steht. Der
/// laufende Monat zeigt die Hochrechnung statt des bisherigen Teilwerts (mit "~"-
/// Praefix ueber projectedIndex, wie im HTML-Dashboard).
func buildMonthlyBars(_ data: EarningsData) -> PeriodBars? {
    let daily = data.history.daily
    guard !daily.isEmpty else { return nil }
    var byMonthTotal = [String: Double]()
    for d in daily {
        guard let t = d.tagesumsatzUsd else { continue }
        let mk = String(d.date.prefix(7))
        byMonthTotal[mk, default: 0] += t
    }
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "UTC")!
    let now = Date()
    let nowComps = cal.dateComponents([.year, .month], from: now)
    guard let nowYear = nowComps.year, let nowMonth = nowComps.month,
          let firstOfCurrentMonth = cal.date(from: DateComponents(year: nowYear, month: nowMonth, day: 1)) else { return nil }
    let currentMonthKey = "\(nowYear)-\(String(format: "%02d", nowMonth))"

    var monthKeys = [String]()
    for i in stride(from: 12, through: 0, by: -1) {
        guard let d = cal.date(byAdding: .month, value: -i, to: firstOfCurrentMonth) else { continue }
        let c = cal.dateComponents([.year, .month], from: d)
        monthKeys.append("\(c.year!)-\(String(format: "%02d", c.month!))")
    }
    let monthNamesShort3 = ["Jan","Feb","Mär","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Dez"]
    let labels = monthKeys.enumerated().map { i, mk -> String in
        let parts = mk.split(separator: "-")
        let y = String(parts[0]); let m = Int(parts[1])!
        let showYear = i == 0 || m == 1
        return showYear ? "\(monthNamesShort3[m - 1]) \(y.suffix(2))" : monthNamesShort3[m - 1]
    }
    let values: [Double?] = monthKeys.map { mk in
        if mk == currentMonthKey {
            let parts = mk.split(separator: "-")
            return computeMonthProjection(daily, year: Int(parts[0])!, month: Int(parts[1])!)
        }
        return byMonthTotal[mk]
    }
    let projectedIndex = monthKeys.firstIndex(of: currentMonthKey)
    return PeriodBars(title: "Monatsumsätze (letzte 13 Monate)", labels: labels, values: values, projectedIndex: projectedIndex, unit: "$")
}

/// "Jahresvergleich" fuer die "Jahr"-Ansicht - alle Jahre als Balken (EUR, aus
/// data.history.yearly). Der laufende Jahres-Balken zeigt den echten Stand
/// (data.thisYearEur) plus Prognose-Aufsatz (einfache proportionale Hochrechnung
/// "am bisherigen Tempo gemessen"); Referenzlinien fuer "Vorjahr bis heute" und die
/// Prognosezahl selbst.
func buildYearlyBars(_ data: EarningsData) -> PeriodBars? {
    let yearly = data.history.yearly
    guard !yearly.isEmpty else { return nil }
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "UTC")!
    let currentYear = String(cal.component(.year, from: Date()))
    let labels = yearly.map { $0.year }
    guard let currentYearIdx = yearly.firstIndex(where: { $0.year == currentYear }) else {
        let values: [Double?] = yearly.map { $0.eur }
        return PeriodBars(title: "Jahresvergleich", labels: labels, values: values, unit: "€")
    }
    let values: [Double?] = yearly.enumerated().map { i, y in i == currentYearIdx ? data.thisYearEur : y.eur }

    let now = Date()
    let nowYear = cal.component(.year, from: now)
    guard let startOfYear = cal.date(from: DateComponents(year: nowYear, month: 1, day: 1)) else {
        return PeriodBars(title: "Jahresvergleich", labels: labels, values: values, unit: "€")
    }
    let daysElapsed = max(1, (cal.dateComponents([.day], from: startOfYear, to: now).day ?? 0) + 1)
    let isLeap = (nowYear % 4 == 0 && nowYear % 100 != 0) || nowYear % 400 == 0
    let daysInYear = isLeap ? 366 : 365
    let yearProjection = data.thisYearEur * (Double(daysInYear) / Double(daysElapsed))

    var projectionRemainder = [Double?](repeating: nil, count: yearly.count)
    projectionRemainder[currentYearIdx] = max(0, yearProjection - data.thisYearEur)

    var referenceLines = [BarReferenceLine]()
    if let lastYearSame = data.lastYearEurSamePeriod {
        referenceLines.append(BarReferenceLine(value: lastYearSame, color: Brand.blue, label: "Vorjahr bis heute", unit: "€"))
    }
    referenceLines.append(BarReferenceLine(value: yearProjection, color: Color.white.opacity(0.85), label: "~Prognose", unit: "€"))

    return PeriodBars(
        title: "Jahresvergleich", labels: labels, values: values,
        projectionRemainder: projectionRemainder, unit: "€", referenceLines: referenceLines
    )
}
