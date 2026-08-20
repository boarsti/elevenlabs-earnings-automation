import SwiftUI
import Charts

/// Tab 2 "Verlauf": Segment-Picker + Gradient-Flaechenchart, orientiert an der
/// Referenz (Home-Assistant-Dashboard: orange Ist-Linie mit Gradient-Fuellung, duenne
/// gestrichelte Vergleichslinie fuer die Vorperiode).
struct HistoryView: View {
    let data: EarningsData
    @State private var range: ChartRange = .daily

    private static let dayNames = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"]
    private static let monthNames = ["Januar","Februar","März","April","Mai","Juni","Juli","August","September","Oktober","November","Dezember"]

    private func rangeLabel(_ r: ChartRange) -> String {
        let now = Date()
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Europe/Berlin")!
        switch r {
        case .daily:
            let wd = cal.component(.weekday, from: now) - 1
            let day = cal.component(.day, from: now)
            let month = cal.component(.month, from: now)
            return "\(Self.dayNames[wd]) \(String(format: "%02d", day)).\(String(format: "%02d", month))."
        case .weekly:
            let week = cal.component(.weekOfYear, from: now)
            return "KW\(week)"
        case .monthly:
            return Self.monthNames[cal.component(.month, from: now) - 1]
        case .yearly:
            return String(cal.component(.year, from: now))
        case .total:
            return "Gesamt"
        }
    }

    @State private var selectedHint: String?

    private var series: CompareSeries? {
        switch range {
        case .daily: return buildDayCompare(intraday: data.history.intraday, readoutTimeWeeklyIso: data.readoutTimeWeekly, daily: data.history.daily)
        case .weekly: return buildWeekCompare(daily: data.history.daily)
        case .monthly: return buildMonthCompare(daily: data.history.daily)
        case .yearly: return buildYearCompare(monthly: data.history.monthly)
        case .total: return nil
        }
    }

    private var points: [ComparePoint] {
        range == .total ? totalSeries(weekly: data.history.weekly) : (series?.points ?? [])
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(ChartRange.allCases) { r in
                            Button(rangeLabel(r)) { range = r }
                                .font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .background(range == r ? Brand.amber : Brand.ink2, in: Capsule())
                                .foregroundStyle(range == r ? .white : .secondary)
                        }
                    }
                }

                if let s = series, range != .total {
                    HStack(spacing: 16) {
                        legendDot(color: Brand.amber, label: s.thisLabel)
                        legendDot(color: Brand.blue, label: s.lastLabel)
                        if let lastYearLabel = s.lastYearLabel {
                            legendDot(color: Brand.grayLine, label: lastYearLabel)
                        }
                    }
                    .font(.caption2)
                }

                if range == .total, let selectedHint {
                    Text(selectedHint)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .padding(10)
                        .background(Brand.ink2, in: RoundedRectangle(cornerRadius: 10))
                }

                chart
                    .frame(height: 260)
                    .padding(16)
                    .background(Brand.ink2, in: RoundedRectangle(cornerRadius: 16))

                // Balkendiagramme - Pendant zum 2/3+1/3-Layout im HTML-Dashboard, hier
                // darunter statt daneben (schmaler Bildschirm). Seit 20.08.2026 zeigt
                // jede Range-Ansicht ihr eigenes Balkendiagramm, analog zum Dashboard:
                // Tag -> Tagesumsatz diese Woche, Woche -> Wochenerloese (12 Wochen),
                // Monat -> Monatsumsaetze (13 Monate), Jahr -> Jahresvergleich mit
                // Prognose. Pagination-Pfeile (wie im Dashboard) bewusst weggelassen -
                // auf dem kleineren Bildschirm reicht das aktuelle Fenster.
                if range == .daily, let bars = buildWeekDailyBars(data) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Tagesumsatz (diese Woche)")
                            .font(.caption).foregroundStyle(.secondary)
                        dailyBarChart(bars)
                            .frame(height: 220)
                    }
                    .padding(16)
                    .background(Brand.ink2, in: RoundedRectangle(cornerRadius: 16))
                }
                if range == .weekly, let bars = buildWeeklyBars(data) {
                    periodBarChartCard(bars)
                }
                if range == .monthly, let bars = buildMonthlyBars(data) {
                    periodBarChartCard(bars)
                }
                if range == .yearly, let bars = buildYearlyBars(data) {
                    periodBarChartCard(bars)
                }
            }
            .padding()
        }
        .background(Brand.ink.ignoresSafeArea())
    }

    @ViewBuilder
    private func dailyBarChart(_ bars: WeekDailyBars) -> some View {
        Chart {
            ForEach(Array(bars.values.enumerated()), id: \.offset) { i, v in
                if let v {
                    // Balken vor der Ablesezeit (noch Vorwoche) in Blau, ab der
                    // Ablesezeit in Amber - dieselbe Farbsprache wie im HTML-Dashboard.
                    // Kategorialer String-x wie im Linienchart oben (chartXAxis dort) -
                    // erprobtes Muster in dieser Codebase statt einer numerischen Achse.
                    let beforeReadout = (bars.readoutDayIndex.map { i < $0 }) ?? false
                    BarMark(x: .value("Tag", bars.labels[i]), y: .value("USD", v))
                        .foregroundStyle(beforeReadout ? Brand.blue : Brand.amber)
                        .cornerRadius(4)
                        .annotation(position: .top) {
                            Text(fmtUsdRounded(v)).font(.system(size: 9)).foregroundStyle(.secondary)
                        }
                }
            }
            // Grenzlinie exakt an der Tageskategorie, ab der die neue Abrechnungsperiode
            // beginnt (nicht pixelgenau zwischen zwei Balken wie im HTML-Dashboard, da
            // eine kategoriale Achse keine "Zwischenposition" kennt - der Balken selbst
            // ist ab hier bereits farblich Amber, das reicht als eindeutiges Signal).
            if let idx = bars.readoutDayIndex, idx > 0, bars.labels.indices.contains(idx) {
                RuleMark(x: .value("Grenze", bars.labels[idx]))
                    .foregroundStyle(Brand.amber)
                    .lineStyle(StrokeStyle(lineWidth: 2, dash: [4, 3]))
                    .annotation(position: .top, alignment: .leading) {
                        Text(bars.readoutLabel).font(.system(size: 9)).foregroundStyle(Brand.amber)
                    }
            }
            if let avg = bars.avgDailyUsd {
                RuleMark(y: .value("Ø", avg))
                    .foregroundStyle(Color.white.opacity(0.35))
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [2, 3]))
                    .annotation(position: .top, alignment: .trailing) {
                        Text("Ø \(fmtUsdRounded(avg))").font(.system(size: 8)).foregroundStyle(.secondary)
                    }
            }
            if let lastWeekAvg = bars.lastWeekAvg {
                RuleMark(y: .value("Ø Vorwoche", lastWeekAvg))
                    .foregroundStyle(Brand.blue.opacity(0.8))
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [2, 3]))
                    .annotation(position: .top, alignment: .trailing) {
                        Text("Ø Vorwoche \(fmtUsdRounded(lastWeekAvg))").font(.system(size: 8)).foregroundStyle(Brand.blue)
                    }
            }
            if let lastYearAvg = bars.lastYearWeekAvg {
                RuleMark(y: .value("Ø Vorjahr", lastYearAvg))
                    .foregroundStyle(Brand.grayLine)
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [2, 3]))
                    .annotation(position: .top, alignment: .trailing) {
                        Text("Ø Vorjahr \(fmtUsdRounded(lastYearAvg))").font(.system(size: 8)).foregroundStyle(Brand.grayLine)
                    }
            }
        }
        .chartXAxis {
            AxisMarks { _ in
                AxisGridLine().foregroundStyle(Color.white.opacity(0.15))
                AxisValueLabel().foregroundStyle(Color.white.opacity(0.6)).font(.system(size: 9))
            }
        }
        .chartYAxis {
            AxisMarks { _ in
                AxisGridLine().foregroundStyle(Color.white.opacity(0.15))
                AxisValueLabel().foregroundStyle(Color.white.opacity(0.6))
            }
        }
    }

    /// Karte fuer Woche/Monat/Jahr-Balkendiagramme (PeriodBars) - Titel + Chart, im
    /// selben Kartenstil wie der Tagesumsatz-Block oben.
    @ViewBuilder
    private func periodBarChartCard(_ bars: PeriodBars) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(bars.title).font(.caption).foregroundStyle(.secondary)
            periodBarChart(bars).frame(height: 220)
        }
        .padding(16)
        .background(Brand.ink2, in: RoundedRectangle(cornerRadius: 16))
    }

    /// Generisches Balkendiagramm fuer Woche/Monat/Jahr - Pendant zum gemeinsamen
    /// build*Bars()-Rendering im HTML-Dashboard (readoutLinePlugin/barValueLabelsPlugin/
    /// avgLinePlugin). Ein 2. BarMark mit identischem x-Wert stapelt sich automatisch
    /// auf den 1. (Swift-Charts-Standardverhalten) - so entsteht der transparente
    /// Prognose-Aufsatz auf dem laufenden Balken (Woche/Jahr), ohne eine eigene
    /// Stacking-API zu brauchen.
    @ViewBuilder
    private func periodBarChart(_ bars: PeriodBars) -> some View {
        Chart {
            ForEach(Array(bars.values.enumerated()), id: \.offset) { i, v in
                if let v {
                    let isProjected = i == bars.projectedIndex
                    BarMark(x: .value("x", bars.labels[i]), y: .value("Wert", v))
                        .foregroundStyle(isProjected ? Brand.amber.opacity(0.45) : Brand.amber)
                        .cornerRadius(4)
                        .annotation(position: .top) {
                            Text("\(isProjected ? "~" : "")\(fmtThousandsUnit(v, unit: bars.unit))")
                                .font(.system(size: 8)).foregroundStyle(.secondary)
                        }
                }
            }
            if let remainder = bars.projectionRemainder {
                ForEach(Array(remainder.enumerated()), id: \.offset) { i, v in
                    if let v, v > 0 {
                        BarMark(x: .value("x", bars.labels[i]), y: .value("Prognose", v))
                            .foregroundStyle(Brand.amber.opacity(0.3))
                            .cornerRadius(4)
                    }
                }
            }
            ForEach(Array(bars.referenceLines.enumerated()), id: \.offset) { _, line in
                RuleMark(y: .value(line.label, line.value))
                    .foregroundStyle(line.color)
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [2, 3]))
                    .annotation(position: .top, alignment: .trailing) {
                        Text("\(line.label) \(fmtThousandsUnit(line.value, unit: line.unit))")
                            .font(.system(size: 8)).foregroundStyle(line.color)
                    }
            }
        }
        .chartXAxis {
            AxisMarks(values: .automatic(desiredCount: 6)) { _ in
                AxisGridLine().foregroundStyle(Color.white.opacity(0.15))
                AxisValueLabel().foregroundStyle(Color.white.opacity(0.6)).font(.system(size: 9))
            }
        }
        .chartYAxis {
            AxisMarks { _ in
                AxisGridLine().foregroundStyle(Color.white.opacity(0.15))
                AxisValueLabel().foregroundStyle(Color.white.opacity(0.6))
            }
        }
    }

    private var chart: some View {
        Chart {
            ForEach(points) { p in
                if let v = p.thisValue {
                    AreaMark(x: .value("x", p.label), y: .value("Wert", v))
                        .foregroundStyle(
                            .linearGradient(colors: [Brand.amber.opacity(0.35), Brand.amber.opacity(0)], startPoint: .top, endPoint: .bottom)
                        )
                        .interpolationMethod(.catmullRom)
                    LineMark(x: .value("x", p.label), y: .value("Wert", v))
                        .foregroundStyle(Brand.amber)
                        .lineStyle(StrokeStyle(lineWidth: 2.5))
                        .interpolationMethod(.catmullRom)
                }
                // Saisonale Hinweise im "Gesamt"-Chart: markante Wochen als groesserer,
                // blauer Punkt mit weissem Rand hervorgehoben (tippen zeigt die Erklaerung).
                if range == .total, p.seasonalHint != nil, let v = p.thisValue {
                    PointMark(x: .value("x", p.label), y: .value("Wert", v))
                        .foregroundStyle(Brand.blue)
                        .symbolSize(80)
                }
            }
            if range != .total {
                ForEach(points) { p in
                    if let v = p.lastValue {
                        LineMark(x: .value("x", p.label), y: .value("Vorperiode", v))
                            .foregroundStyle(Brand.blue)
                            .lineStyle(StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
                            .interpolationMethod(.catmullRom)
                    }
                }
                // Duenne, gepunktete Vorjahres-Vergleichslinie (echter Verlauf bei
                // Woche/Monat, flache Referenzlinie beim damaligen Tages-Endwert bei Tag).
                ForEach(points) { p in
                    if let v = p.lastYearValue {
                        LineMark(x: .value("x", p.label), y: .value("Vorjahr", v))
                            .foregroundStyle(Brand.grayLine)
                            .lineStyle(StrokeStyle(lineWidth: 1, dash: [2, 3]))
                            .interpolationMethod(.catmullRom)
                    }
                }
            }
        }
        .chartXAxis {
            AxisMarks(values: .automatic(desiredCount: 6)) { _ in
                AxisGridLine().foregroundStyle(Color.white.opacity(0.15))
                AxisValueLabel().foregroundStyle(Color.white.opacity(0.6))
            }
        }
        .chartYAxis {
            AxisMarks { _ in
                AxisGridLine().foregroundStyle(Color.white.opacity(0.15))
                AxisValueLabel().foregroundStyle(Color.white.opacity(0.6))
            }
        }
        .chartOverlay { proxy in
            if range == .total {
                GeometryReader { geo in
                    Rectangle().fill(.clear).contentShape(Rectangle())
                        .gesture(
                            DragGesture(minimumDistance: 0)
                                .onChanged { value in
                                    let origin = geo[proxy.plotAreaFrame].origin
                                    let x = value.location.x - origin.x
                                    guard let label: String = proxy.value(atX: x) else { return }
                                    selectedHint = points.first(where: { $0.label == label })?.seasonalHint
                                }
                        )
                }
            }
        }
    }

    private func legendDot(color: Color, label: String) -> some View {
        HStack(spacing: 4) {
            Circle().fill(color).frame(width: 8, height: 8)
            Text(label).foregroundStyle(.secondary)
        }
    }
}

#Preview {
    HistoryView(data: .placeholder)
}
