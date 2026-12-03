import ScheduleCore
import SwiftUI
import WidgetKit

private struct Entry: TimelineEntry {
    let date: Date
    var schedule: Schedule? = nil
    var following: Schedule? = nil
    var current: Schedule.Period? { schedule?.current(at: date) }
    var next: (Schedule.Period, tomorrow: Bool)? { schedule?.next(at: date, tomorrow: following) }
}

private struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Entry(date: .now))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        Task {
            let now = Date()
            let tomorrow = Schedule.kyiv.date(byAdding: .day, value: 1, to: now)!
            let midnight = Schedule.kyiv.startOfDay(for: tomorrow)
            async let currentResult = try? Schedule.fetch(for: now)
            async let nextResult = try? Schedule.fetch(for: tomorrow)
            let (current, following) = await (currentResult, nextResult)
            var entries = [Entry(date: now, schedule: current, following: following)]
            let boundaries = (current?.boundaries(on: now) ?? []).filter { $0 > now && $0 < midnight }
            entries += boundaries.map { Entry(date: $0, schedule: current, following: following) }
            entries.append(Entry(date: midnight, schedule: following))
            // iOS вирішує, коли фактично дозволити наступний запит.
            completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(15 * 60))))
        }
    }
}

private struct LightFlowWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: Entry

    var body: some View {
        Group {
            if family == .accessoryRectangular {
                VStack(alignment: .leading, spacing: 2) {
                    status.font(.headline)
                    if let next = entry.next {
                        Text("\(next.tomorrow ? "Завтра: " : "")\(next.0.state.nextLabel)")
                            .font(.caption2).lineLimit(1)
                        Text(next.0.range).font(.caption.weight(.semibold)).monospacedDigit()
                    } else {
                        Text("Наступний період невідомий").font(.caption2).lineLimit(1)
                    }
                }.frame(maxWidth: .infinity, alignment: .leading)
            } else {
                VStack(alignment: .leading, spacing: 9) {
                    Text("Підчерга 1.1").font(.caption).foregroundStyle(.secondary)
                    status.font(.headline)
                    if let current = entry.current {
                        Text(current.range).font(.subheadline).monospacedDigit()
                    }
                    if family == .systemLarge, let periods = entry.schedule?.periods {
                        GeometryReader { geometry in
                            HStack(spacing: 0) {
                                ForEach(periods) { period in
                                    Rectangle().fill(period.state == .off ? Color.orange : Color.teal)
                                        .frame(width: geometry.size.width * CGFloat(period.duration) / 1440)
                                }
                            }.clipShape(Capsule())
                        }.frame(height: 9).accessibilityHidden(true)
                        HStack { Text("00:00"); Spacer(); Text("24:00") }
                            .font(.caption2).foregroundStyle(.secondary).monospacedDigit()
                        if let next = entry.next {
                            Text("\(next.tomorrow ? "Завтра" : "Далі"): \(next.0.state.nextLabel.lowercased())")
                                .font(.caption)
                            Text(next.0.range).font(.caption.weight(.semibold)).monospacedDigit()
                        }
                    }
                }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            }
        }
        .containerBackground(for: .widget) { Color.clear }
    }

    private var status: some View {
        Label(entry.current?.state.label ?? "Немає графіка",
              systemImage: entry.current?.state.icon ?? "questionmark.circle")
            .lineLimit(1).minimumScaleFactor(0.75)
    }
}

@main struct LightFlowScheduleWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "LightFlowSchedule", provider: Provider()) { entry in
            LightFlowWidgetView(entry: entry)
        }
        .configurationDisplayName("LightFlow")
        .description("Графік світла для підчерги 1.1 Черкаської області.")
        .supportedFamilies([.systemSmall, .systemLarge, .accessoryRectangular])
    }
}
