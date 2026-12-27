import AVFoundation
import AudioToolbox
import Foundation

/// Plays the alarm: vibration, sound and speech, with escalation and discreet headphone mode.
final class Alarm: NSObject {
  private var player: AVAudioPlayer?
  private let synth = AVSpeechSynthesizer()
  private var busyUntil = Date.distantPast

  func isBusy() -> Bool {
    Date() < busyUntil || (player?.isPlaying ?? false) || synth.isSpeaking
  }

  struct Plan { var vibration: String?; var sound: Bool; var speak: Bool }

  func plan(_ cfg: AlarmConfig, level: Int, headphones: Bool) -> Plan {
    var p: Plan
    if !cfg.escalation || level <= 0 {
      p = Plan(vibration: cfg.wantsVibration ? cfg.vibration : nil, sound: cfg.wantsSound, speak: cfg.speech)
    } else if level == 1 {
      // The user's main choice: vibration, or sound when sound-only.
      p = Plan(vibration: cfg.wantsVibration ? cfg.vibration : nil, sound: !cfg.wantsVibration, speak: false)
    } else {
      p = Plan(vibration: cfg.wantsVibration ? cfg.vibration : nil, sound: cfg.wantsSound, speak: level >= 3 && cfg.speech)
    }
    if cfg.discreet && !headphones {
      p.sound = false
      p.speak = false
      if p.vibration == nil { p.vibration = cfg.vibration }
    }
    if p.vibration == nil && !p.sound && !p.speak { p.vibration = "tap" }
    return p
  }

  func trigger(_ cfg: AlarmConfig, level: Int) {
    let headphones = Alarm.headphonesConnected()
    let p = plan(cfg, level: level, headphones: headphones)
    busyUntil = Date().addingTimeInterval(2.5)
    DispatchQueue.main.async {
      if let v = p.vibration { self.vibrate(v) }
      if p.sound { self.playSound(cfg) }
      if p.speak {
        DispatchQueue.main.asyncAfter(deadline: .now() + (p.sound ? 1.2 : 0)) {
          self.speak(cfg.speechText, lang: cfg.speechLang)
        }
      }
    }
  }

  // iOS only exposes one fixed system vibration; patterns are built from repeats.
  private func vibrate(_ pattern: String) {
    let times: [Double]
    switch pattern {
    case "tap", "short": times = [0]
    case "long": times = [0, 0.45, 0.9]
    case "sos": times = [0, 0.5, 1.0, 1.8, 2.3, 2.8, 3.6, 4.1, 4.6]
    default: times = [0, 0.45, 1.4, 1.85] // heartbeat
    }
    for t in times {
      DispatchQueue.main.asyncAfter(deadline: .now() + t) {
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
      }
    }
    busyUntil = max(busyUntil, Date().addingTimeInterval((times.last ?? 0) + 1.0))
  }

  private func soundURL(_ sound: String) -> URL? {
    if sound.hasPrefix("file:") { return URL(string: sound) }
    if sound.hasPrefix("/") { return URL(fileURLWithPath: sound) }
    let bundles: [Bundle] = [
      Bundle.main.url(forResource: "NoiseDetectorSounds", withExtension: "bundle").flatMap(Bundle.init(url:)),
      Bundle(for: Alarm.self).url(forResource: "NoiseDetectorSounds", withExtension: "bundle").flatMap(Bundle.init(url:)),
      Bundle.main,
    ].compactMap { $0 }
    for b in bundles {
      if let u = b.url(forResource: "noise_\(sound)", withExtension: "wav") { return u }
    }
    for b in bundles {
      if let u = b.url(forResource: "noise_chime", withExtension: "wav") { return u }
    }
    return nil
  }

  private func playSound(_ cfg: AlarmConfig) {
    guard let url = soundURL(cfg.sound) else { return }
    do {
      let p = try AVAudioPlayer(contentsOf: url)
      p.volume = max(0, min(1, cfg.volume))
      p.prepareToPlay()
      p.play()
      player = p
      busyUntil = max(busyUntil, Date().addingTimeInterval(p.duration + 0.8))
    } catch {
      NSLog("NoiseAlarm: could not play sound: \(error)")
    }
  }

  private func speak(_ text: String, lang: String) {
    guard !text.trimmingCharacters(in: .whitespaces).isEmpty else { return }
    let u = AVSpeechUtterance(string: text)
    u.voice = AVSpeechSynthesisVoice(language: lang) ?? AVSpeechSynthesisVoice(language: "en-US")
    synth.speak(u)
    busyUntil = max(busyUntil, Date().addingTimeInterval(4))
  }

  static func headphonesConnected() -> Bool {
    let types: Set<AVAudioSession.Port> = [.headphones, .bluetoothA2DP, .bluetoothLE, .bluetoothHFP, .usbAudio]
    return AVAudioSession.sharedInstance().currentRoute.outputs.contains { types.contains($0.portType) }
  }
}
