import Foundation

private func load(_ date: String, segments: String, kind: String = "schedule") throws -> Schedule? {
    let data = Data("""
      {"date":"\(date)","queue":"1.1","region":"cherkasy","kind":"\(kind)","periods":[\(segments)]}
      """.utf8)
    return try Schedule.decode(data, expected: date)
}

let before = ISO8601DateFormatter().date(from: "2026-12-03T20:59:59Z")!
let boundary = ISO8601DateFormatter().date(from: "2026-12-03T21:00:00Z")!
let now = ISO8601DateFormatter().date(from: "2026-12-03T21:59:59Z")!
let midnight = ISO8601DateFormatter().date(from: "2026-12-03T22:00:00Z")!
let today = try load("2026-12-03", segments: """
    {"start":"00:00","end":"23:00","state":"scheduled_off"},
    {"start":"23:00","end":"24:00","state":"scheduled_on"}
    """)!
let tomorrow = try load("2026-12-04", segments: """
    {"start":"00:00","end":"02:00","state":"scheduled_on"},
    {"start":"02:00","end":"04:00","state":"scheduled_off"},
    {"start":"04:00","end":"24:00","state":"scheduled_on"}
    """)!
precondition(today.current(at: before)?.state == .off)
precondition(today.current(at: boundary)?.state == .on)
precondition(today.current(at: now)?.state == .on)
precondition(today.current(at: midnight) == nil)
precondition(tomorrow.current(at: midnight)?.state == .on)
precondition(today.next(at: now, tomorrow: tomorrow)?.0.start == "02:00")
precondition(today.next(at: now, tomorrow: tomorrow)?.tomorrow == true)
precondition(today.next(at: before, tomorrow: tomorrow)?.tomorrow == false)
let invalid = try load("2026-12-04", segments: """
    {"start":"00:00","end":"01:00","state":"scheduled_on"},
    {"start":"02:00","end":"24:00","state":"scheduled_off"}
    """)
let unknown = try load("2026-12-04", segments: "", kind: "unknown")
precondition(invalid == nil && unknown == nil)
print("LightFlow schedule checks passed")
