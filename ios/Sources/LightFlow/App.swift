import ScheduleCore
import SwiftUI
import WidgetKit

@main struct LightFlowApp: App {
    var body: some Scene {
        WindowGroup { ScheduleScreen() }
    }
}

private struct ScheduleScreen: View {
    @Environment(\.scenePhase) private var scene
    @State private var today: Schedule?
    @State private var tomorrow: Schedule?
    @State private var loading = true
    @State private var loadFailed = false

    var body: some View {
        NavigationStack {
            TimelineView(.everyMinute) { context in
                let now = context.date
                let validToday = today?.date == Schedule.day(now) ? today : nil
                let current = validToday?.current(at: now)
                List {
                    Section {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Черкаська область · Підчерга 1.1")
                                .font(.subheadline).foregroundStyle(.secondary)
                            Label(current?.state.label ?? "Немає графіка",
                                  systemImage: current?.state.icon ?? "questionmark.circle")
                                .font(.title2.bold())
                            if let current {
                                Text("За графіком · \(current.range)").foregroundStyle(.secondary)
                                if let next = validToday?.next(at: now, tomorrow: tomorrow) {
                                    Text("\(next.tomorrow ? "Завтра" : "Далі"): \(next.0.state.nextLabel.lowercased()) · \(next.0.range)")
                                        .font(.subheadline)
                                }
                            } else if loading {
                                ProgressView("Оновлюємо графік…")
                            } else {
                                Text(loadFailed ? "Не вдалося під’єднатися. Потягни вниз, щоб повторити." :
                                     "Перевірений графік на сьогодні поки недоступний.")
                                    .font(.subheadline).foregroundStyle(.secondary)
                            }
                        }.padding(.vertical, 8)
                    }
                    if let validToday { daySection("Сьогодні", schedule: validToday) }
                    if let tomorrow, let nextDay = Schedule.kyiv.date(byAdding: .day, value: 1, to: now),
                       tomorrow.date == Schedule.day(nextDay) {
                        daySection("Завтра", schedule: tomorrow)
                    }
                }
                .refreshable {
                    await refresh()
                    WidgetCenter.shared.reloadAllTimelines()
                }
            }
            .navigationTitle("LightFlow")
        }
        .task(id: scene) {
            guard scene == .active else { return }
            while !Task.isCancelled {
                await refresh()
                do { try await Task.sleep(for: .seconds(240)) } catch { return }
            }
        }
    }

    private func daySection(_ title: String, schedule: Schedule) -> some View {
        Section(title) {
            if let periods = schedule.periods {
                GeometryReader { geometry in
                    HStack(spacing: 0) {
                        ForEach(periods) { period in
                            Rectangle().fill(period.state == .off ? Color.orange : Color.teal)
                                .frame(width: geometry.size.width * CGFloat(period.duration) / 1440)
                        }
                    }.clipShape(Capsule())
                }.frame(height: 10).accessibilityHidden(true)
                ForEach(periods) { period in
                    HStack {
                        Label(period.state.label, systemImage: period.state.icon)
                        Spacer()
                        Text(period.range).monospacedDigit().foregroundStyle(.secondary)
                    }
                }
            }
            if let url = schedule.sourceUrl, url.scheme == "https" {
                Link("Джерело графіка", destination: url).font(.footnote)
            }
        }
    }

    @MainActor private func refresh() async {
        let now = Date()
        let nextDay = Schedule.kyiv.date(byAdding: .day, value: 1, to: now)!
        async let next = try? Schedule.fetch(for: nextDay)
        do {
            let result = try await Schedule.fetch(for: now)
            guard !Task.isCancelled else { return }
            today = result
            loadFailed = false
        } catch {
            guard !Task.isCancelled else { return }
            today = nil
            loadFailed = true
        }
        loading = false
        let nextResult = await next
        if !Task.isCancelled { tomorrow = nextResult }
    }
}
