import AVFoundation
import Foundation
import SoundAnalysis
import UIKit
import UserNotifications

/// Listens with AVAudioEngine, classifies with Apple's built-in sound classifier and
/// raises the alarm when an enabled sound is sustained. Kept alive in the background by
/// the `audio` background mode.
final class AudioAnalyzer: NSObject, SNResultsObserving {
  static let shared = AudioAnalyzer()

  var onLevel: ((Float, String?, Double) -> Void)?
  var onAlarm: (([String: Any]) -> Void)?
  var onState: (([String: Any]) -> Void)?

  let store = NoiseStore()
  let alarm = Alarm()
  private let queue = DispatchQueue(label: "noise.analyzer")
  private var engine = AVAudioEngine()
  private var analyzer: SNAudioStreamAnalyzer?
  private var framePos: AVAudioFramePosition = 0
  private var timer: DispatchSourceTimer?
  private var observers: [NSObjectProtocol] = []

  private(set) var running = false
  private var config = NoiseConfig()
  private(set) var snoozedUntil: Date?
  private(set) var pausedReason: String?
  private(set) var saverActive = false
  private var interrupted = false

  private struct Hit { let t: Date; let label: String?; let group: String?; let score: Double }
  private var history: [Hit] = []
  private var lastAlarmAt: Date?
  private var lastLevel = 0
  private var nextAllowedAt = Date.distantPast
  private var lastTop: String?
  private var lastTopScore = 0.0
  private var lastLevelEmit = Date.distantPast
  private var headphones = false
  private var lastHeadphoneCheck = Date.distantPast

  // MARK: - Public API (thread safe)

  func state() -> [String: Any] {
    [
      "running": running,
      "snoozedUntil": (snoozedUntil?.timeIntervalSince1970 ?? 0) * 1000,
      "pausedReason": pausedReason as Any,
      "batterySaver": saverActive,
      "error": NSNull(),
    ]
  }

  func start(_ cfg: NoiseConfig) throws {
    try queue.sync {
      config = cfg
      if running { return }
      try configureSession()
      try startEngine()
      running = true
      history.removeAll()
      addObservers()
      startTimer()
    }
    DispatchQueue.main.async { UIDevice.current.isBatteryMonitoringEnabled = true }
    emitState()
  }

  func update(_ cfg: NoiseConfig) {
    queue.async { self.config = cfg }
  }

  func stop() {
    queue.sync {
      guard running else { return }
      running = false
      timer?.cancel(); timer = nil
      removeObservers()
      engine.inputNode.removeTap(onBus: 0)
      engine.stop()
      analyzer?.removeAllRequests()
      analyzer = nil
      pausedReason = nil
    }
    emitState()
  }

  func snooze(minutes: Int) {
    queue.async {
      self.snoozedUntil = Date().addingTimeInterval(Double(minutes) * 60)
      self.history.removeAll()
      self.emitState()
    }
  }

  func resume() {
    queue.async {
      self.snoozedUntil = nil
      self.emitState()
    }
  }

  func markFalseAlarm(id: String, label: String) {
    if !label.isEmpty {
      store.bumpLearning(label)
      store.addCount(label, -1)
    }
    store.appendEvent(["type": "false_alarm", "id": id, "ts": Date().timeIntervalSince1970 * 1000, "label": label])
  }

  // MARK: - Audio

  private func configureSession() throws {
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker, .allowBluetoothA2DP])
    // Without this, iOS mutes vibration while the microphone is recording.
    try session.setAllowHapticsAndSystemSoundsDuringRecording(true)
    try session.setActive(true)
  }

  private func makeRequest() throws -> SNClassifySoundRequest {
    let req = try SNClassifySoundRequest(classifierIdentifier: .version1)
    req.overlapFactor = saverActive ? 0.0 : 0.5
    return req
  }

  private var hopSec: Double { saverActive ? 1.0 : 0.5 }

  private func startEngine() throws {
    engine.inputNode.removeTap(onBus: 0)
    engine.stop()
    engine = AVAudioEngine()
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      throw NSError(domain: "NoiseDetector", code: 1, userInfo: [NSLocalizedDescriptionKey: "Microphone unavailable"])
    }
    let a = SNAudioStreamAnalyzer(format: format)
    try a.add(try makeRequest(), withObserver: self)
    analyzer = a
    framePos = 0
    input.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, _ in
      self?.queue.async { self?.handle(buffer) }
    }
    engine.prepare()
    try engine.start()
  }

  private func restartEngine() {
    guard running else { return }
    do {
      try configureSession()
      try startEngine()
      interrupted = false
    } catch {
      NSLog("NoiseDetector: restart failed: \(error)")
    }
  }

  private func handle(_ buffer: AVAudioPCMBuffer) {
    guard running else { return }
    let db = AudioAnalyzer.dbfs(buffer)
    let now = Date()
    if now.timeIntervalSince(lastLevelEmit) >= 0.25 {
      lastLevelEmit = now
      onLevel?(db, lastTop, lastTopScore)
    }

    let reason = pauseReason(now)
    let visible = reason == "alarm" ? pausedReason : reason
    if visible != pausedReason {
      pausedReason = visible
      emitState()
    }
    if reason != nil {
      history.removeAll()
      return
    }
    // Loudness gate: quiet audio is never sent to the classifier.
    if db >= config.gateDb && !config.labels.isEmpty {
      analyzer?.analyze(buffer, atAudioFramePosition: framePos)
    } else {
      lastTop = nil
      lastTopScore = 0
    }
    framePos += AVAudioFramePosition(buffer.frameLength)
  }

  // MARK: - SNResultsObserving

  func request(_ request: SNRequest, didProduce result: SNResult) {
    guard let r = result as? SNClassificationResult else { return }
    queue.async { self.process(r) }
  }

  func request(_ request: SNRequest, didFailWithError error: Error) {
    NSLog("NoiseDetector: analysis failed: \(error)")
  }

  private func process(_ r: SNClassificationResult) {
    guard running else { return }
    let now = Date()
    if let top = r.classifications.first {
      lastTop = top.identifier
      lastTopScore = top.confidence
    }
    // Score each group as the sum of its labels (real audio spreads over related classes).
    let learning = store.learning()
    var hit: (String, String, Double)?
    var bestMargin = -1.0
    var groups: [String: [LabelRule]] = [:]
    for rule in config.labels { groups[rule.group, default: []].append(rule) }
    for (group, rules) in groups {
      var sum = 0.0
      var best: LabelRule?
      var bestScore = 0.0
      for rule in rules {
        guard let c = r.classification(forIdentifier: rule.name) else { continue }
        sum += c.confidence
        if c.confidence > bestScore { bestScore = c.confidence; best = rule }
      }
      guard let b = best else { continue }
      let score = min(1, sum)
      let threshold = min(0.95, b.threshold + (learning[b.name] ?? 0))
      let margin = score - threshold
      if margin >= 0 && margin > bestMargin {
        bestMargin = margin
        hit = (b.name, group, score)
      }
    }
    history.append(Hit(t: now, label: hit?.0, group: hit?.1, score: hit?.2 ?? 0))
    history.removeAll { now.timeIntervalSince($0.t) > config.sustainSec }
    evaluate(now)
  }

  private func evaluate(_ now: Date) {
    guard now >= nextAllowedAt else { return }
    let needed = max(2, Int(ceil(0.5 * config.sustainSec / hopSec)))
    let hits = history.filter { $0.label != nil }
    guard hits.count >= needed else { return }

    var tally: [String: Int] = [:]
    for h in hits { tally[h.label!, default: 0] += 1 }
    let label = tally.max { $0.value < $1.value }!.key
    let labelHits = hits.filter { $0.label == label }
    let score = labelHits.map(\.score).max() ?? 0
    let group = labelHits.first?.group ?? "mouth"
    let durationSec = now.timeIntervalSince(hits.first!.t) + hopSec

    let a = config.alarm
    var level = 1
    if a.escalation, let last = lastAlarmAt,
       now.timeIntervalSince(last) <= a.escalationDelaySec + config.sustainSec + 5 {
      level = min(lastLevel + 1, 3)
    }
    lastAlarmAt = now
    lastLevel = level
    nextAllowedAt = now.addingTimeInterval(a.escalation && level < 3 ? a.escalationDelaySec : config.cooldownSec)
    history.removeAll()

    alarm.trigger(a, level: level)
    let ts = (now.timeIntervalSince1970 * 1000).rounded()
    let id = "\(Int64(ts))-\(label)"
    store.addCount(label, 1)
    let event: [String: Any] = [
      "type": "alarm", "id": id, "ts": ts, "label": label, "group": group,
      "score": score, "durationSec": durationSec, "level": level,
    ]
    store.appendEvent(event)
    postAlertNotification(id: id, label: label)
    onAlarm?(event)
  }

  private func pauseReason(_ now: Date) -> String? {
    if let s = snoozedUntil, s > now { return "snoozed" }
    if alarm.isBusy() { return "alarm" }
    guard config.autoPause else { return nil }
    if interrupted { return "call" }
    if now.timeIntervalSince(lastHeadphoneCheck) > 5 {
      lastHeadphoneCheck = now
      headphones = Alarm.headphonesConnected()
    }
    if AVAudioSession.sharedInstance().isOtherAudioPlaying && !headphones { return "media" }
    return nil
  }

  // MARK: - Timer: snooze expiry, battery saver, schedule end, daily summary

  private func startTimer() {
    let t = DispatchSource.makeTimerSource(queue: queue)
    t.schedule(deadline: .now() + 1, repeating: 1)
    var ticks = 0
    t.setEventHandler { [weak self] in
      guard let self, self.running else { return }
      ticks += 1
      let now = Date()
      if let s = self.snoozedUntil, s <= now {
        self.snoozedUntil = nil
        self.emitState()
      }
      if ticks % 60 == 1 { self.checkBattery() }
      if self.config.summaryAtMinute >= 0 {
        let comps = Calendar.current.dateComponents([.hour, .minute], from: now)
        let minute = (comps.hour ?? 0) * 60 + (comps.minute ?? 0)
        if minute >= self.config.summaryAtMinute && self.store.lastSummaryDay != self.store.dayKey() {
          self.postSummary()
        }
      }
      if self.config.stopAtMs > 0 && now.timeIntervalSince1970 * 1000 >= self.config.stopAtMs {
        if self.config.summaryEnabled && self.store.lastSummaryDay != self.store.dayKey() { self.postSummary() }
        DispatchQueue.global().async { self.stop() }
      }
    }
    t.resume()
    timer = t
  }

  private func checkBattery() {
    DispatchQueue.main.async {
      let d = UIDevice.current
      let low = d.batteryLevel >= 0 && d.batteryLevel < self.config.batteryThreshold && d.batteryState == .unplugged
      self.queue.async {
        let saver = self.config.batterySaver && low
        guard saver != self.saverActive else { return }
        self.saverActive = saver
        if let a = self.analyzer, let req = try? self.makeRequest() {
          a.removeAllRequests()
          try? a.add(req, withObserver: self)
        }
        self.emitState()
      }
    }
  }

  // MARK: - Interruptions and route changes

  private func addObservers() {
    let nc = NotificationCenter.default
    observers.append(nc.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] n in
      guard let self,
            let raw = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
      self.queue.async {
        if type == .began {
          self.interrupted = true
          self.pausedReason = "call"
          self.emitState()
        } else {
          // Give the call audio a moment to release the session.
          self.queue.asyncAfter(deadline: .now() + 1) {
            self.restartEngine()
            self.pausedReason = nil
            self.emitState()
          }
        }
      }
    })
    observers.append(nc.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: nil) { [weak self] _ in
      guard let self else { return }
      self.queue.asyncAfter(deadline: .now() + 0.5) { self.restartEngine() }
    })
    observers.append(nc.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: nil) { [weak self] _ in
      guard let self else { return }
      self.queue.async { self.restartEngine() }
    })
  }

  private func removeObservers() {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    observers.removeAll()
  }

  // MARK: - Notifications

  private func postAlertNotification(id: String, label: String) {
    let c = UNMutableNotificationContent()
    c.title = config.str("alarmTitle", "Shh! Please stop 🙂")
    c.body = config.str("alarmBody", "You've been {sound} for a few seconds").replacingOccurrences(of: "{sound}", with: config.soundName(label))
    c.categoryIdentifier = "noise-alarm"
    c.userInfo = ["eventId": id, "label": label]
    if #available(iOS 15.0, *) { c.interruptionLevel = .timeSensitive }
    let req = UNNotificationRequest(identifier: "noise-alarm|\(id)|\(label)", content: c, trigger: nil)
    UNUserNotificationCenter.current().add(req)
  }

  private func postSummary() {
    store.lastSummaryDay = store.dayKey()
    let today = store.counts()
    let yesterday = store.counts(store.dayKey(Date().addingTimeInterval(-86400))).values.reduce(0, +)
    let total = today.values.reduce(0, +)
    let body: String
    if total == 0 {
      body = config.str("summaryNone", "No noise alerts today. Great job! 🎉")
    } else {
      let details = today.filter { $0.value > 0 }.sorted { $0.value > $1.value }
        .map { "\($0.value) \(config.soundName($0.key))" }.joined(separator: ", ")
      let diff = total - yesterday
      let delta = diff < 0
        ? config.str("summaryFewer", "{n} fewer than yesterday").replacingOccurrences(of: "{n}", with: "\(-diff)")
        : diff > 0
          ? config.str("summaryMore", "{n} more than yesterday").replacingOccurrences(of: "{n}", with: "\(diff)")
          : config.str("summarySame", "same as yesterday")
      body = config.str("summaryBody", "Today: {total} alerts ({details})")
        .replacingOccurrences(of: "{total}", with: "\(total)")
        .replacingOccurrences(of: "{details}", with: details) + " · " + delta
    }
    let c = UNMutableNotificationContent()
    c.title = config.str("summaryTitle", "Your noise summary")
    c.body = body
    UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "noise-summary", content: c, trigger: nil))
  }

  private func emitState() {
    onState?(state())
  }

  static func dbfs(_ buffer: AVAudioPCMBuffer) -> Float {
    guard let data = buffer.floatChannelData, buffer.frameLength > 0 else { return -100 }
    let n = Int(buffer.frameLength)
    let ch = data[0]
    var sum: Float = 0
    for i in 0..<n { sum += ch[i] * ch[i] }
    let rms = sqrt(sum / Float(n))
    return rms <= 1e-7 ? -100 : max(-100, 20 * log10(rms))
  }
}
