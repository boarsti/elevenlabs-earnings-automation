import SwiftUI

/// Tab 3 "Auszahlungen": vollstaendige Liste, spiegelt die "Alle Auszahlungen"-Tabelle
/// im HTML-Dashboard (inkl. KW, Ø/Tag, Δ Vorwoche, Δ Vorjahr (damals) und Status).
struct PayoutsView: View {
    let data: EarningsData

    /// Index nach ISO-Wochenschluessel ("2025-W34") fuer den exakten Vorjahresvergleich
    /// "dieselbe Kalenderwoche, ein Jahr zuvor".
    private var weekKeyIndex: [String: Int] {
        var idx = [String: Int]()
        for (i, w) in data.history.weekly.enumerated() {
            guard let d = parseIso(w.weekStart) else { continue }
            idx[isoWeekYearKey(d)] = i
        }
        return idx
    }

    private func deltaVsPrev(_ i: Int) -> Double? {
        guard i > 0 else { return nil }
        let prev = data.history.weekly[i - 1]
        guard prev.eur != 0 else { return nil }
        return ((data.history.weekly[i].eur - prev.eur) / prev.eur) * 100
    }

    /// Δ Vorjahr (damals): KEIN Vergleich zwischen den Jahren (waere bei wachsendem
    /// Geschaeft immer positiv, wenig aussagekraeftig). Stattdessen rein damals-intern:
    /// wie veraenderte sich die damalige Woche gegenueber IHRER eigenen Vorwoche.
    private func deltaLastYear(_ i: Int) -> Double? {
        guard let d = parseIso(data.history.weekly[i].weekStart) else { return nil }
        let key = isoWeekYearKey(d)
        let parts = key.split(separator: "-W")
        guard parts.count == 2, let year = Int(parts[0]) else { return nil }
        let lastYearKey = "\(year - 1)-W\(parts[1])"
        guard let lastYearIdx = weekKeyIndex[lastYearKey], lastYearIdx > 0 else { return nil }
        let lastYearWeek = data.history.weekly[lastYearIdx]
        let lastYearPrev = data.history.weekly[lastYearIdx - 1]
        guard lastYearPrev.eur != 0 else { return nil }
        return ((lastYearWeek.eur - lastYearPrev.eur) / lastYearPrev.eur) * 100
    }

    var body: some View {
        List {
            ForEach(Array(data.history.weekly.enumerated()).reversed(), id: \.element.id) { i, w in
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(formatReadoutDateTime(w.weekStart))
                            .font(.subheadline.weight(.medium))
                        if let d = parseIso(w.weekStart) {
                            Text("KW\(isoWeekNumber(d))")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        StatusBadge(status: w.status)
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 2) {
                        Text(fmtEur(w.eur)).font(.subheadline.weight(.semibold))
                        if let avg = w.avgPerDayEur {
                            Text("Ø \(fmtEur(avg))/Tag")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        DeltaPill(percent: deltaVsPrev(i))
                        if let dY = deltaLastYear(i) {
                            Text("Vorjahr (damals): \(dY >= 0 ? "▲" : "▼") \(String(format: "%.1f", abs(dY)))%")
                                .font(.caption2)
                                .foregroundStyle(trendColor(dY) ?? .secondary)
                        }
                    }
                }
                .listRowBackground(Brand.ink2)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Brand.ink.ignoresSafeArea())
        .navigationTitle("Alle Auszahlungen")
    }
}

#Preview {
    PayoutsView(data: .placeholder)
}
