import Foundation

/// Native-side persistence: event log (drained by JS), daily counters, adaptive thresholds.
final class NoiseStore {
  private let defaults = UserDefaults.standard
  private let lock = NSLock()
  private let prefix = "noiseDetector."

  private var eventsURL: URL {
    FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("noise_events.jsonl")
  }

  var lastSummaryDay: String? {
    get { defaults.string(forKey: prefix + "lastSummaryDay") }
    set { defaults.set(newValue, forKey: prefix + "lastSummaryDay") }
  }

  func appendEvent(_ event: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: event),
          var line = String(data: data, encoding: .utf8) else { return }
    line += "\n"
    lock.lock(); defer { lock.unlock() }
    if let handle = try? FileHandle(forWritingTo: eventsURL) {
      handle.seekToEndOfFile()
      handle.write(line.data(using: .utf8)!)
      handle.closeFile()
    } else {
      try? line.write(to: eventsURL, atomically: true, encoding: .utf8)
    }
  }

  func drainEvents() -> String {
    lock.lock(); defer { lock.unlock() }
    let text = (try? String(contentsOf: eventsURL, encoding: .utf8)) ?? ""
    try? "".write(to: eventsURL, atomically: true, encoding: .utf8)
    return text
  }

  func dayKey(_ date: Date = Date()) -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    return f.string(from: date)
  }

  func counts(_ day: String? = nil) -> [String: Int] {
    defaults.dictionary(forKey: prefix + "counts." + (day ?? dayKey())) as? [String: Int] ?? [:]
  }

  func addCount(_ label: String, _ delta: Int) {
    lock.lock(); defer { lock.unlock() }
    let day = dayKey()
    var c = counts(day)
    c[label] = max(0, (c[label] ?? 0) + delta)
    defaults.set(c, forKey: prefix + "counts." + day)
  }

  func learning() -> [String: Double] {
    defaults.dictionary(forKey: prefix + "learning") as? [String: Double] ?? [:]
  }

  func bumpLearning(_ label: String, step: Double = 0.05) {
    lock.lock(); defer { lock.unlock() }
    var m = learning()
    m[label] = min(0.5, (m[label] ?? 0) + step)
    defaults.set(m, forKey: prefix + "learning")
  }

  func resetLearning() {
    defaults.removeObject(forKey: prefix + "learning")
  }
}
