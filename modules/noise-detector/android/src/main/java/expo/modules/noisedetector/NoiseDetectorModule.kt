package expo.modules.noisedetector

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.net.Uri
import android.provider.Settings
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.max

class NoiseDetectorModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is not available", null)

  private val store by lazy { NoiseStore(context) }
  private var testAlarm: Alarm? = null

  private fun serviceIntent(action: String) = Intent(context, NoiseListenerService::class.java).setAction(action)

  private fun hasMic() =
    ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

  override fun definition() = ModuleDefinition {
    Name("NoiseDetector")

    Events("onLevel", "onAlarm", "onState")

    OnStartObserving {
      NoiseBus.listener = object : NoiseBus.Listener {
        override fun onLevel(db: Float, top: String?, score: Float) {
          sendEvent("onLevel", mapOf("db" to db.toDouble(), "top" to top, "score" to score.toDouble()))
        }
        override fun onAlarm(event: Map<String, Any?>) = sendEvent("onAlarm", event)
        override fun onState(state: Map<String, Any?>) = sendEvent("onState", state)
      }
    }

    OnStopObserving {
      NoiseBus.listener = null
    }

    OnDestroy {
      NoiseBus.listener = null
      testAlarm?.release()
    }

    AsyncFunction("start") { configJson: String ->
      if (!hasMic()) throw CodedException("ERR_MIC_PERMISSION", "Microphone permission not granted", null)
      store.lastConfig = configJson
      ContextCompat.startForegroundService(
        context,
        serviceIntent(NoiseListenerService.ACTION_START).putExtra(NoiseListenerService.EXTRA_CONFIG, configJson),
      )
      true
    }

    Function("stop") {
      store.wasListening = false
      if (NoiseBus.running) context.startService(serviceIntent(NoiseListenerService.ACTION_STOP))
      else context.stopService(Intent(context, NoiseListenerService::class.java))
      NoiseBus.running = false
      NoiseBus.emitState()
    }

    Function("updateConfig") { configJson: String ->
      store.lastConfig = configJson
      if (NoiseBus.running) {
        context.startService(serviceIntent(NoiseListenerService.ACTION_UPDATE).putExtra(NoiseListenerService.EXTRA_CONFIG, configJson))
      }
    }

    Function("snooze") { minutes: Int ->
      NoiseBus.snoozedUntil = System.currentTimeMillis() + minutes * 60_000L
      if (NoiseBus.running) context.startService(serviceIntent(NoiseListenerService.ACTION_SNOOZE).putExtra(NoiseListenerService.EXTRA_MINUTES, minutes))
      NoiseBus.emitState()
    }

    Function("resume") {
      NoiseBus.snoozedUntil = 0L
      if (NoiseBus.running) context.startService(serviceIntent(NoiseListenerService.ACTION_RESUME))
      NoiseBus.emitState()
    }

    Function("getState") { NoiseBus.state() }

    Function("testAlarm") { configJson: String, level: Int ->
      val cfg = NoiseConfig.parse(configJson)
      val a = testAlarm ?: Alarm(context).also { testAlarm = it }
      a.trigger(cfg.alarm, level)
    }

    Function("drainEvents") { store.drainEvents() }

    Function("markFalseAlarm") { eventId: String, label: String ->
      NoiseListenerService.markFalseAlarm(context, store, eventId, label)
    }

    Function("getLearning") { store.learning().mapValues { it.value.toDouble() } }

    Function("resetLearning") { store.resetLearning() }

    Function("getTodayCounts") { store.counts() }

    Function("setBootOptions") { openOnBoot: Boolean, title: String, body: String ->
      store.openOnBoot = openOnBoot
      store.bootTitle = title
      store.bootBody = body
    }

    Function("canDrawOverlays") { Settings.canDrawOverlays(context) }

    Function("openOverlaySettings") {
      val i = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(i)
    }

    Function("headphonesConnected") { Alarm.headphonesConnected(context) }

    AsyncFunction("calibrate") { seconds: Int, promise: Promise ->
      if (!hasMic()) {
        promise.reject(CodedException("ERR_MIC_PERMISSION", "Microphone permission not granted", null))
        return@AsyncFunction
      }
      Thread { calibrate(seconds, promise) }.start()
    }
  }

  /** Records ambient sound and returns its typical level in dBFS (the 50th percentile of 100 ms blocks). */
  @SuppressLint("MissingPermission")
  private fun calibrate(seconds: Int, promise: Promise) {
    val sr = NoiseListenerService.SAMPLE_RATE
    val minBuf = AudioRecord.getMinBufferSize(sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_FLOAT)
    var rec: AudioRecord? = null
    try {
      rec = AudioRecord(MediaRecorder.AudioSource.MIC, sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_FLOAT, max(minBuf, sr * 4))
      if (rec.state != AudioRecord.STATE_INITIALIZED) throw IllegalStateException("Microphone unavailable")
      rec.startRecording()
      val chunk = FloatArray(sr / 10)
      val levels = mutableListOf<Float>()
      val end = System.currentTimeMillis() + seconds.coerceIn(2, 30) * 1000L
      while (System.currentTimeMillis() < end) {
        val n = rec.read(chunk, 0, chunk.size, AudioRecord.READ_BLOCKING)
        if (n > 0) levels.add(NoiseListenerService.dbfs(chunk, 0, n))
      }
      levels.sort()
      promise.resolve(if (levels.isEmpty()) -60.0 else levels[levels.size / 2].toDouble())
    } catch (e: Exception) {
      promise.reject(CodedException("ERR_CALIBRATE", e.message ?: "Calibration failed", e))
    } finally {
      try { rec?.stop() } catch (_: Exception) {}
      rec?.release()
    }
  }
}
