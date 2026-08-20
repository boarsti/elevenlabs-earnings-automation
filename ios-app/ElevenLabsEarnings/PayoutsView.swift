import SwiftUI

/// Tab 3 "Auszahlungen": vollstaendige Liste, spiegelt die "Alle Auszahlungen"-Tabelle
/// im HTML-Dashboard (inkl. KW, Ø/Tag, Δ Vorwoche, Δ Vorjahr (damals) und Status).
/// Enthaelt seit 20.08.2026 zusaetzlich einen "News"-Tab fuer die Branchennews - bewusst
/// als Umschalter im selben Screen statt eigener Seite/eigenem Tab (Nutzer-Entscheidung:
/// "dann bleiben wir auf der Seite und wechseln nicht", identisch zur Loesung im
/// HTML-Dashboard).
struct PayoutsView: View {
    let data: EarningsData
    @State private var tab: PayoutsTab = .payouts

    private enum PayoutsTab: String, CaseIterable, Identifiable {
        case payouts = "Auszahlungen"
        case news = "News"
        var id: String { rawValue }
    }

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
        VStack(spacing: 0) {
            Picker("Ansicht", selection: $tab) {
                ForEach(PayoutsTab.allCases) { t in Text(t.rawValue).tag(t) }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal)
            .padding(.top, 8)
            .padding(.bottom, 4)

            switch tab {
            case .payouts: payoutsList
            case .news: newsList
            }
        }
        .background(Brand.ink.ignoresSafeArea())
        .navigationTitle(tab == .payouts ? "Alle Auszahlungen" : "Branchennews")
    }

    private var payoutsList: some View {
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
    }

    /// Branchennews (Audio/KI/Voice) - dieselben Eintraege, die im "Gesamt"-Chart als
    /// violette Punkte erscheinen (computeNewsHints() im HTML-Dashboard), hier als
    /// vollstaendige, antippbare Liste (oeffnet den Original-Artikel).
    private var newsList: some View {
        Group {
            let items = data.industryNews ?? []
            if items.isEmpty {
                List {
                    Text("Noch keine Branchennews vorhanden.")
                        .foregroundStyle(.secondary)
                        .listRowBackground(Brand.ink2)
                }
                .scrollContentBackground(.hidden)
            } else {
                List(items) { item in
                    if let url = URL(string: item.link) {
                        Link(destination: url) {
                            newsRow(item)
                        }
                        .listRowBackground(Brand.ink2)
                    } else {
                        newsRow(item).listRowBackground(Brand.ink2)
                    }
                }
                .scrollContentBackground(.hidden)
            }
        }
    }

    private func newsRow(_ item: EarningsData.IndustryNewsItem) -> some View {
        HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                Text(formatNewsDate(item.date))
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                Text(item.title)
                    .font(.subheadline)
                    .foregroundStyle(.primary)
                    .multilineTextAlignment(.leading)
            }
            Spacer(minLength: 8)
            Text(item.source)
                .font(.caption2.weight(.medium))
                .foregroundStyle(Brand.blue)
                .padding(.horizontal, 8)
                .padding(.vertical, 3)
                .background(Brand.blue.opacity(0.15), in: Capsule())
                .fixedSize()
        }
        .padding(.vertical, 2)
    }
}

private func formatNewsDate(_ iso: String) -> String {
    guard let d = parseIso(iso) else { return iso }
    let f = DateFormatter()
    f.locale = Locale(identifier: "de_DE")
    f.dateFormat = "dd.MM.yyyy"
    return f.string(from: d)
}

#Preview {
    PayoutsView(data: .placeholder)
}
