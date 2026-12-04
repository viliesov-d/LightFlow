import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public struct Schedule: Decodable, Sendable {
    public struct Period: Decodable, Sendable, Identifiable {
        public let start: String
        public let end: String
        public let state: State
        public var id: String { start }
        public var duration: Int { Schedule.minute(end) - Schedule.minute(start) }
        public var range: String { "\(start)–\(end)" }
    }

    public enum State: String, Decodable, Sendable {
        case on = "scheduled_on"
        case off = "scheduled_off"

        public var label: String { self == .on ? "Є світло" : "Немає світла" }
        public var nextLabel: String { self == .on ? "Буде світло" : "Відключення" }
        public var icon: String { self == .on ? "lightbulb.fill" : "lightbulb.slash" }
    }

    public let date: String
    public let periods: [Period]?
    public let sourceUrl: URL?
    public let checkedAt: String?
    let kind: String
    let queue: String
    let region: String

    // Графік завжди прив'язаний до київського часу, незалежно від налаштувань телефона.
    public static var kyiv: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Kyiv")!
        return calendar
    }

    public static func day(_ time: Date) -> String {
        let c = kyiv.dateComponents([.year, .month, .day], from: time)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    static func minute(_ value: String) -> Int {
        let parts = value.split(separator: ":")
        guard parts.count == 2, let hours = Int(parts[0]), let minutes = Int(parts[1]),
              (0...24).contains(hours), (0...59).contains(minutes),
              hours != 24 || minutes == 0 else { return -1 }
        return hours * 60 + minutes
    }

    public func current(at time: Date) -> Period? {
        guard date == Self.day(time) else { return nil }
        let c = Self.kyiv.dateComponents([.hour, .minute], from: time)
        let minutes = c.hour! * 60 + c.minute!
        return periods?.first { Self.minute($0.start) <= minutes && minutes < Self.minute($0.end) }
    }

    public func next(at time: Date, tomorrow: Schedule?) -> (Period, tomorrow: Bool)? {
        guard let current = current(at: time) else { return nil }
        if let next = periods?.first(where: { Self.minute($0.start) >= Self.minute(current.end) && $0.state != current.state }) {
            return (next, false)
        }
        if let expected = Self.kyiv.date(byAdding: .day, value: 1, to: time),
           tomorrow?.date == Self.day(expected),
           let next = tomorrow?.periods?.first(where: { $0.state != current.state }) {
            return (next, true)
        }
        return nil
    }

    private func boundaries(on day: Date) -> [Date] {
        guard date == Self.day(day) else { return [] }
        return (periods ?? []).compactMap {
            let minute = Self.minute($0.start)
            let start = Self.kyiv.startOfDay(for: day)
            return Self.kyiv.date(bySettingHour: minute / 60, minute: minute % 60, second: 0, of: start)
        }
    }

    public static func timeline(from now: Date, today: Schedule?, tomorrow: Schedule?)
        -> [(date: Date, schedule: Schedule?, following: Schedule?)] {
        let midnight = kyiv.startOfDay(for: kyiv.date(byAdding: .day, value: 1, to: now)!)
        var dates = [now, midnight]
        dates += (today?.boundaries(on: now) ?? []).filter { $0 > now && $0 < midnight }
        if let tomorrow, tomorrow.date == day(midnight) {
            dates += tomorrow.boundaries(on: midnight).filter { $0 > midnight }
            // Після останнього відомого дня не показуємо старий статус.
            dates.append(kyiv.date(byAdding: .day, value: 1, to: midnight)!)
        }
        return dates.sorted().map { date in
            if date < midnight { return (date, today, tomorrow) }
            return (date, tomorrow?.date == day(date) ? tomorrow : nil, nil)
        }
    }

    private static let session = URLSession(configuration: .ephemeral)

    public static func fetch(for day: Date) async throws -> Schedule? {
        let date = Self.day(day)
        let url = URL(string: "https://lightflow-api.lightflow-viliesov.workers.dev/api/v1/schedule?date=\(date)")!
        let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
        let (data, response) = try await session.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try decode(data, expected: date)
    }

    static func decode(_ data: Data, expected: String) throws -> Schedule? {
        let schedule = try JSONDecoder().decode(Self.self, from: data)
        guard schedule.kind == "schedule", schedule.queue == "1.1", schedule.region == "cherkasy",
              schedule.date == expected, let periods = schedule.periods, !periods.isEmpty else { return nil }
        var minute = 0
        for period in periods {
            let end = Self.minute(period.end)
            guard Self.minute(period.start) == minute, end > minute else { return nil }
            minute = end
        }
        return minute == 1440 ? schedule : nil
    }
}
