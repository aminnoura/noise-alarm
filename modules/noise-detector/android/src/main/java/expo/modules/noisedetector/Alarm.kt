package expo.modules.noisedetector

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.tts.TextToSpeech
import android.util.Log
import java.util.Locale

/**
 * Plays the alarm: vibration, sound and spoken reminder, with escalation levels
 * and the discreet headphone mode.
 */
class Alarm(context: Context) {
  private val ctx = context.applicationContext
  private val main = Handler(Looper.getMainLooper())
  private var player: MediaPlayer? = null
  private var tts: TextToSpeech? = null
  private var ttsReady = false
  private var pendingSpeech: Pair<String, String>? = null
  @Volatile private var busyUntil = 0L

  /** True while the alarm is audible, plus a short tail, so the detector ignores its own output. */
  fun isBusy(): Boolean =
    System.currentTimeMillis() < busyUntil || (player?.isPlaying == true) || (tts?.isSpeaking == true)

  data class Plan(val vibration: String?, val sound: Boolean, val speak: Boolean)

  fun plan(cfg: AlarmConfig, level: Int, headphones: Boolean): Plan {
    var vib: String?
    var sound: Boolean
    var speak: Boolean
    if (!cfg.escalation || level <= 0) {
      vib = if (cfg.wantsVibration) cfg.vibration else null
      sound = cfg.wantsSound
      speak = cfg.speech
    } else {
      // Level 1 is the user's main choice (vibration, or sound for sound-only);
      // level 2 adds everything the mode allows; level 3 also speaks.
      when (level) {
        1 -> { vib = if (cfg.wantsVibration) cfg.vibration else null; sound = !cfg.wantsVibration; speak = false }
        2 -> { vib = if (cfg.wantsVibration) cfg.vibration else null; sound = cfg.wantsSound; speak = false }
        else -> { vib = if (cfg.wantsVibration) cfg.vibration else null; sound = cfg.wantsSound; speak = cfg.speech }
      }
    }
    if (cfg.discreet && !headphones) {
      // Nobody else should hear it: vibration only.
      sound = false
      speak = false
      if (vib == null) vib = cfg.vibration
    }
    if (vib == null && !sound && !speak) vib = "tap"
    return Plan(vib, sound, speak)
  }

  fun trigger(cfg: AlarmConfig, level: Int) {
    val headphones = headphonesConnected(ctx)
    val p = plan(cfg, level, headphones)
    busyUntil = System.currentTimeMillis() + 2500
    main.post {
      p.vibration?.let { vibrate(it) }
      if (p.sound) playSound(cfg, headphones)
      if (p.speak) {
        // Speak after the sound has had a moment to start.
        main.postDelayed({ speak(cfg.speechText, cfg.speechLang) }, if (p.sound) 1200 else 0)
      }
    }
  }

  fun release() {
    main.post {
      player?.release(); player = null
      tts?.shutdown(); tts = null; ttsReady = false
    }
  }

  // ---- vibration ----
  private fun vibrate(pattern: String) {
    val timings = when (pattern) {
      "tap" -> longArrayOf(0, 250)
      "short" -> longArrayOf(0, 400)
      "long" -> longArrayOf(0, 1500)
      "sos" -> longArrayOf(0, 150, 100, 150, 100, 150, 300, 450, 100, 450, 100, 450, 300, 150, 100, 150, 100, 150)
      else -> longArrayOf(0, 150, 120, 150, 600, 150, 120, 150) // heartbeat
    }
    val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= 31) {
      (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
    } else {
      @Suppress("DEPRECATION")
      ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }
    val effect = VibrationEffect.createWaveform(timings, -1)
    // Alarm usage: full strength and allowed while the app is in the background
    // (the default is treated as a weak "touch" vibration).
    if (Build.VERSION.SDK_INT >= 33) {
      vibrator?.vibrate(effect, android.os.VibrationAttributes.createForUsage(android.os.VibrationAttributes.USAGE_ALARM))
    } else {
      @Suppress("DEPRECATION")
      vibrator?.vibrate(effect, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build())
    }
    busyUntil = maxOf(busyUntil, System.currentTimeMillis() + timings.sum() + 500)
  }

  // ---- sound ----
  private fun playSound(cfg: AlarmConfig, headphones: Boolean) {
    try {
      player?.release()
      val useAlarm = cfg.useAlarmStream && !(cfg.discreet && headphones)
      val mp = MediaPlayer()
      mp.setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(if (useAlarm) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
      )
      val s = cfg.sound
      if (s.startsWith("file:") || s.startsWith("/") || s.startsWith("content:")) {
        mp.setDataSource(ctx, Uri.parse(if (s.startsWith("/")) "file://$s" else s))
      } else {
        var resId = ctx.resources.getIdentifier("noise_$s", "raw", ctx.packageName)
        if (resId == 0) resId = ctx.resources.getIdentifier("noise_chime", "raw", ctx.packageName)
        val afd = ctx.resources.openRawResourceFd(resId)
        mp.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
        afd.close()
      }
      val v = cfg.volume.coerceIn(0f, 1f)
      mp.setVolume(v, v)
      mp.setOnCompletionListener {
        it.release()
        if (player === it) player = null
        busyUntil = maxOf(busyUntil, System.currentTimeMillis() + 800)
      }
      mp.prepare()
      mp.start()
      player = mp
    } catch (e: Exception) {
      Log.w(TAG, "Could not play alarm sound", e)
    }
  }

  // ---- speech ----
  private fun speak(text: String, lang: String) {
    if (text.isBlank()) return
    val engine = tts
    if (engine == null) {
      pendingSpeech = text to lang
      tts = TextToSpeech(ctx) { status ->
        ttsReady = status == TextToSpeech.SUCCESS
        pendingSpeech?.let { (t, l) -> if (ttsReady) doSpeak(t, l) }
        pendingSpeech = null
      }
      return
    }
    if (ttsReady) doSpeak(text, lang) else pendingSpeech = text to lang
  }

  private fun doSpeak(text: String, lang: String) {
    val engine = tts ?: return
    val locale = Locale.forLanguageTag(lang)
    val res = engine.setLanguage(locale)
    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
      Log.w(TAG, "TTS language $lang not available; using default voice")
    }
    engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "noise-alarm")
    busyUntil = maxOf(busyUntil, System.currentTimeMillis() + 4000)
  }

  companion object {
    private const val TAG = "NoiseAlarm"

    fun headphonesConnected(ctx: Context): Boolean {
      val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      val types = setOf(
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        AudioDeviceInfo.TYPE_USB_HEADSET,
      ) + (if (Build.VERSION.SDK_INT >= 31) setOf(AudioDeviceInfo.TYPE_BLE_HEADSET) else emptySet())
      return am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in types }
    }
  }
}
