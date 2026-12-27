import Foundation

struct LabelRule {
  let name: String
  let group: String
  let threshold: Double
}

struct AlarmConfig {
  var mode = "both"            // sound | vibration | both
  var sound = "chime"          // bundled name or file:// uri
  var volume: Float = 0.8
  var vibration = "heartbeat"  // short | long | heartbeat | sos
  var useAlarmStream = false   // Android only
  var discreet = false
  var escalation = true
  var escalationDelaySec = 10.0
  var speech = false
  var speechText = "Please stop, you are making noise"
  var speechLang = "en-US"

  var wantsSound: Bool { mode != "vibration" }
  var wantsVibration: Bool { mode != "sound" }
}

/// Detector configuration, sent from JS as a JSON string.
struct NoiseConfig {
  var labels: [LabelRule] = []
  var gateDb: Float = -45
  var sustainSec: Double = 3
  var cooldownSec: Double = 30
  var alarm = AlarmConfig()
  var batterySaver = true
  var batteryThreshold: Float = 0.2
  var autoPause = true
  var stopAtMs: Double = 0
  var summaryEnabled = true
  var summaryAtMinute = -1
  var strings: [String: String] = [:]
  var soundNames: [String: String] = [:]

  func str(_ key: String, _ fallback: String) -> String {
    if let s = strings[key], !s.isEmpty { return s }
    return fallback
  }

  func soundName(_ label: String) -> String {
    soundNames[label] ?? label.replacingOccurrences(of: "_", with: " ")
  }

  static func parse(_ json: String) -> NoiseConfig {
    var c = NoiseConfig()
    guard let data = json.data(using: .utf8),
          let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return c }
    if let arr = o["labels"] as? [[String: Any]] {
      c.labels = arr.compactMap { l in
        guard let name = l["name"] as? String else { return nil }
        return LabelRule(name: name, group: l["group"] as? String ?? "mouth", threshold: (l["threshold"] as? NSNumber)?.doubleValue ?? 0.35)
      }
    }
    c.gateDb = (o["gateDb"] as? NSNumber)?.floatValue ?? c.gateDb
    c.sustainSec = (o["sustainSec"] as? NSNumber)?.doubleValue ?? c.sustainSec
    c.cooldownSec = (o["cooldownSec"] as? NSNumber)?.doubleValue ?? c.cooldownSec
    c.batterySaver = o["batterySaver"] as? Bool ?? c.batterySaver
    c.batteryThreshold = (o["batteryThreshold"] as? NSNumber)?.floatValue ?? c.batteryThreshold
    c.autoPause = o["autoPause"] as? Bool ?? c.autoPause
    c.stopAtMs = (o["stopAtMs"] as? NSNumber)?.doubleValue ?? 0
    c.summaryEnabled = o["summaryEnabled"] as? Bool ?? c.summaryEnabled
    c.summaryAtMinute = (o["summaryAtMinute"] as? NSNumber)?.intValue ?? -1
    if let a = o["alarm"] as? [String: Any] {
      c.alarm.mode = a["mode"] as? String ?? c.alarm.mode
      c.alarm.sound = a["sound"] as? String ?? c.alarm.sound
      c.alarm.volume = (a["volume"] as? NSNumber)?.floatValue ?? c.alarm.volume
      c.alarm.vibration = a["vibration"] as? String ?? c.alarm.vibration
      c.alarm.useAlarmStream = a["useAlarmStream"] as? Bool ?? false
      c.alarm.discreet = a["discreet"] as? Bool ?? false
      c.alarm.escalation = a["escalation"] as? Bool ?? true
      c.alarm.escalationDelaySec = (a["escalationDelaySec"] as? NSNumber)?.doubleValue ?? 10
      c.alarm.speech = a["speech"] as? Bool ?? false
      c.alarm.speechText = a["speechText"] as? String ?? c.alarm.speechText
      c.alarm.speechLang = a["speechLang"] as? String ?? c.alarm.speechLang
    }
    if let s = o["strings"] as? [String: Any] {
      for (k, v) in s {
        if k == "soundNames", let sn = v as? [String: String] {
          c.soundNames = sn
        } else if let str = v as? String {
          c.strings[k] = str
        }
      }
    }
    return c
  }
}
