import AVFoundation
import ExpoModulesCore

public class NoiseDetectorModule: Module {
  private let detector = AudioAnalyzer.shared
  private lazy var testAlarm = Alarm()

  public func definition() -> ModuleDefinition {
    Name("NoiseDetector")

    Events("onLevel", "onAlarm", "onState")

    OnStartObserving { [weak self] in
      guard let self else { return }
      let detector = self.detector
      detector.onLevel = { [weak self] db, top, score in
        self?.sendEvent("onLevel", ["db": db, "top": top as Any, "score": score])
      }
      detector.onAlarm = { [weak self] event in self?.sendEvent("onAlarm", event) }
      detector.onState = { [weak self] state in self?.sendEvent("onState", state) }
    }

    OnStopObserving {
      self.detector.onLevel = nil
      self.detector.onAlarm = nil
      self.detector.onState = nil
    }

    AsyncFunction("start") { (configJson: String) -> Bool in
      guard AVAudioSession.sharedInstance().recordPermission == .granted else {
        throw Exception(name: "ERR_MIC_PERMISSION", description: "Microphone permission not granted")
      }
      try self.detector.start(NoiseConfig.parse(configJson))
      return true
    }

    Function("stop") { self.detector.stop() }

    Function("updateConfig") { (configJson: String) in
      self.detector.update(NoiseConfig.parse(configJson))
    }

    Function("snooze") { (minutes: Int) in self.detector.snooze(minutes: minutes) }

    Function("resume") { self.detector.resume() }

    Function("getState") { self.detector.state() }

    Function("testAlarm") { (configJson: String, level: Int) in
      if !self.detector.running {
        let s = AVAudioSession.sharedInstance()
        try? s.setCategory(.playback, mode: .default, options: [.mixWithOthers])
        try? s.setActive(true)
      }
      self.testAlarm.trigger(NoiseConfig.parse(configJson).alarm, level: level)
    }

    Function("drainEvents") { self.detector.store.drainEvents() }

    Function("markFalseAlarm") { (eventId: String, label: String) in
      self.detector.markFalseAlarm(id: eventId, label: label)
    }

    Function("getLearning") { self.detector.store.learning() }

    Function("resetLearning") { self.detector.store.resetLearning() }

    Function("getTodayCounts") { self.detector.store.counts() }

    // Android-only features: no-ops on iOS.
    Function("setBootOptions") { (_: Bool, _: String, _: String) in }
    Function("canDrawOverlays") { false }
    Function("openOverlaySettings") {}

    Function("headphonesConnected") { Alarm.headphonesConnected() }

    AsyncFunction("calibrate") { (seconds: Int, promise: Promise) in
      self.calibrate(seconds: seconds, promise: promise)
    }
  }

  /// Records ambient sound and resolves the median level in dBFS.
  private func calibrate(seconds: Int, promise: Promise) {
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker])
      try session.setActive(true)
    } catch {
      promise.reject("ERR_CALIBRATE", error.localizedDescription)
      return
    }
    let engine = AVAudioEngine()
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    var levels: [Float] = []
    let lock = NSLock()
    input.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
      let db = AudioAnalyzer.dbfs(buffer)
      lock.lock(); levels.append(db); lock.unlock()
    }
    do {
      engine.prepare()
      try engine.start()
    } catch {
      input.removeTap(onBus: 0)
      promise.reject("ERR_CALIBRATE", error.localizedDescription)
      return
    }
    let duration = Double(min(30, max(2, seconds)))
    DispatchQueue.global().asyncAfter(deadline: .now() + duration) {
      input.removeTap(onBus: 0)
      engine.stop()
      lock.lock(); let sorted = levels.sorted(); lock.unlock()
      promise.resolve(sorted.isEmpty ? -60.0 : Double(sorted[sorted.count / 2]))
    }
  }
}
