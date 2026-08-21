import Foundation

/// Spiegelt das JSON aus apps-script/Code.gs (siehe Design-Doku, Abschnitt "Datenbrücke").
/// Wird in BEIDEN Targets gebraucht (App + Widget) - siehe README, Schritt 4.
/// Feldnamen 1:1 zum HTML-Dashboard (html-dashboard/index.html) - Stand 18.08.2026.
struct EarningsData: Codable {
    let readoutTimeWeekly: String
    /// Geschaetzter naechster Ablesezeitpunkt, live aus den letzten 10 Auszahlungs-
    /// abstaenden berechnet (siehe estimateNextReadout() in Code.gs, Nutzer-Anforderung
    /// 21.08.2026) - ersetzt die alte starre "+7 Tage"-Annahme in computeWeekProjection().
    let nextReadoutEstimateIso: String?
    let nextReadoutEstimateStddevHours: Double?
    let sinceYesterdayUsd: Double
    let sinceAnchorIso: String?
    let thisWeekUsdNet: Double
    let avgDailyUsd: Double? // null am Rollover-Tag selbst (siehe Code.gs)
    let thisWeekEur: Double
    let lastWeekEurDirect: Double?
    let thisWeekVsLastWeekPct: Double?
    let lastWeekUsdSameOffset: Double?
    let lastWeekAvgDailyUsd: Double?
    let thisYearEur: Double
    let lastYearEurSamePeriod: Double?
    let fxRateUsdEur: Double
    let thisMonthEur: Double
    let lastMonthEur: Double?
    let currentPeriodUsd: Double
    let weekStartBalanceUsd: Double?
    let currentPeriodCurrency: String
    let lastUpdated: String
    let stale: Bool
    let history: History
    /// Branchennews (Audio/KI/Voice), von der Bruecke ueber RSS gesammelt + uebersetzt,
    /// ergaenzt um manuell recherchierte historische Ereignisse (siehe Code.gs
    /// fetchIndustryNews()/backfillHistoricalIndustryNews()). Optional, da aeltere
    /// Bruecken-Antworten das Feld ggf. noch nicht liefern.
    let industryNews: [IndustryNewsItem]?

    struct History: Codable {
        let daily: [DailyPoint]
        let weekly: [WeeklyPoint]
        let monthly: [MonthlyPoint]
        let yearly: [YearlyPoint]
        let intraday: [IntradayPoint]
    }

    struct DailyPoint: Codable, Identifiable {
        let date: String
        let usd: Double
        let tagesumsatzUsd: Double?
        var id: String { date }
    }

    struct WeeklyPoint: Codable, Identifiable {
        let weekStart: String
        let eur: Double
        let status: String?
        let avgPerDayEur: Double?
        var id: String { weekStart }
    }

    struct MonthlyPoint: Codable, Identifiable {
        let month: String
        let eur: Double
        let avgEur: Double
        var id: String { month }
    }

    struct YearlyPoint: Codable, Identifiable {
        let year: String
        let eur: Double
        let avgEur: Double
        var id: String { year }
    }

    struct IntradayPoint: Codable, Identifiable {
        let ts: String
        let usd: Double?
        var id: String { ts }
    }

    /// Ein Branchennews-Eintrag (siehe Code.gs readIndustryNews()) - `title` ist bereits
    /// der deutsche Titel (Uebersetzung passiert serverseitig in der Bruecke).
    struct IndustryNewsItem: Codable, Identifiable {
        let date: String
        let title: String
        let link: String
        let source: String
        var id: String { link }
    }

    static let placeholder = EarningsData(
        readoutTimeWeekly: "",
        nextReadoutEstimateIso: nil,
        nextReadoutEstimateStddevHours: nil,
        sinceYesterdayUsd: 0,
        sinceAnchorIso: nil,
        thisWeekUsdNet: 0,
        avgDailyUsd: nil,
        thisWeekEur: 0,
        lastWeekEurDirect: nil,
        thisWeekVsLastWeekPct: nil,
        lastWeekUsdSameOffset: nil,
        lastWeekAvgDailyUsd: nil,
        thisYearEur: 0,
        lastYearEurSamePeriod: nil,
        fxRateUsdEur: 0,
        thisMonthEur: 0,
        lastMonthEur: nil,
        currentPeriodUsd: 0,
        weekStartBalanceUsd: nil,
        currentPeriodCurrency: "USD",
        lastUpdated: "",
        stale: true,
        history: History(daily: [], weekly: [], monthly: [], yearly: [], intraday: []),
        industryNews: []
    )
}

/// Parst einen ISO-Zeitstempel (z.B. "2026-08-18T11:59:00.000Z") robust - mit und ohne
/// Sekundenbruchteile.
func parseIso(_ iso: String) -> Date? {
    guard !iso.isEmpty else { return nil }
    let f1 = ISO8601DateFormatter()
    f1.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let d = f1.date(from: iso) { return d }
    let f2 = ISO8601DateFormatter()
    f2.formatOptions = [.withInternetDateTime]
    return f2.date(from: iso)
}

/// Kurzform "TT.MM.JJ" (2-stelliges Jahr) fuer knappe Klammer-/Inline-Angaben wie
/// "Rekord Tag"/"Rekord Woche"/"Progn. bis" (Nutzer-Korrektur 21.08.2026, App-Sync
/// mit dem HTML-Dashboard: spiegelt fmtShortDateYY() dort 1:1).
func formatShortDateYY(_ iso: String) -> String {
    guard let date = parseIso(iso) else { return iso.isEmpty ? "—" : iso }
    let out = DateFormatter()
    out.locale = Locale(identifier: "de_DE")
    out.timeZone = TimeZone(identifier: "Europe/Berlin")
    out.dateFormat = "dd.MM.yy"
    return out.string(from: date)
}

/// Formatiert einen ISO-Zeitstempel als deutsches Datum+Uhrzeit ("18.08.2026, 13:59").
/// Fällt auf den Rohwert zurück, wenn das Parsen fehlschlägt.
func formatReadoutDateTime(_ iso: String) -> String {
    guard let date = parseIso(iso) else { return iso.isEmpty ? "—" : iso }
    let out = DateFormatter()
    out.locale = Locale(identifier: "de_DE")
    out.dateFormat = "dd.MM.yyyy, HH:mm"
    return out.string(from: date)
}

/// Label fuer die erste Headline-Karte ("Seit heute, 11:59" / "Seit gestern, 11:59" /
/// "Seit 15.08., 11:59") - spiegelt fmtSinceLabel() im HTML-Dashboard 1:1.
func sinceLabel(_ data: EarningsData) -> String {
    guard let anchor = data.sinceAnchorIso.flatMap(parseIso) else {
        let timePart: String
        if let d = parseIso(data.readoutTimeWeekly) {
            let f = DateFormatter()
            f.locale = Locale(identifier: "de_DE")
            f.dateFormat = "HH:mm"
            timePart = f.string(from: d)
        } else {
            timePart = ""
        }
        return "Seit gestern, \(timePart)"
    }
    let berlin = TimeZone(identifier: "Europe/Berlin")!
    let timeFmt = DateFormatter()
    timeFmt.locale = Locale(identifier: "de_DE")
    timeFmt.timeZone = berlin
    timeFmt.dateFormat = "HH:mm"
    let timePart = timeFmt.string(from: anchor)

    let dayFmt = DateFormatter()
    dayFmt.timeZone = berlin
    dayFmt.dateFormat = "yyyy-MM-dd"
    let anchorKey = dayFmt.string(from: anchor)
    let todayKey = dayFmt.string(from: Date())
    let yesterdayKey = dayFmt.string(from: Date().addingTimeInterval(-24 * 60 * 60))

    if anchorKey == todayKey { return "Seit heute, \(timePart)" }
    if anchorKey == yesterdayKey { return "Seit gestern, \(timePart)" }
    let outFmt = DateFormatter()
    outFmt.locale = Locale(identifier: "de_DE")
    outFmt.timeZone = berlin
    outFmt.dateFormat = "dd.MM."
    return "Seit \(outFmt.string(from: anchor)), \(timePart)"
}
