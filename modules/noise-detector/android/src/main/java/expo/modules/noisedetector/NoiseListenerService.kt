package expo.modules.noisedetector

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.media.MediaRecorder
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.mediapipe.tasks.audio.audioclassifier.AudioClassifier
import com.google.mediapipe.tasks.audio.core.RunningMode
import com.google.mediapipe.tasks.components.containers.AudioData
import com.google.mediapipe.tasks.core.BaseOptions
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.text.DateFormat
import java.util.Calendar
import java.util.Date
import kotlin.math.ceil
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Foreground service (type microphone) that listens continuously, classifies sound
 * with YAMNet (MediaPipe) and raises the alarm when an enabled sound is sustained.
 */
class NoiseListenerService : Service() {
  private data class Hit(val t: Long, val label: String?, val group: String?, val score: Float)

  private lateinit var store: NoiseStore
  private lateinit var alarm: Alarm
  private lateinit var audioManager: AudioManager
  private val main = Handler(Looper.getMainLooper())

  @Volatile private var config = NoiseConfig()
  @Volatile private var stopFlag = false
  private var worker: Thread? = null
  private var recorder: AudioRecord? = null
  private var classifier: AudioClassifier? = null
  private var audioData: AudioData? = null
  private var recCallback: AudioManager.AudioRecordingCallback? = null
  @Volatile private var micSilenced = false
  @Volatile private var foreground = false
  private var classifyFailures = 0
  private var lastCats = ""
  private var lastMelody = 0f

  // Trigger state (worker thread only)
  private val history = ArrayDeque<Hit>()
  private var lastAlarmAt = 0L
  private var lastLevel = 0
  private var nextAllowedAt = 0L
  private var lastTop: String? = null
  private var lastTopScore = 0f
  private var lastLevelEmit = 0L
  private var lastTick = 0L
  private var lastBatteryCheck = 0L
  private var headphones = false
  private var lastHeadphoneCheck = 0L

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    store = NoiseStore(this)
    alarm = Alarm(this)
    audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    createChannels(this)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_START, null -> {
        val json = intent?.getStringExtra(EXTRA_CONFIG) ?: store.lastConfig
        config = NoiseConfig.parse(json)
        store.lastConfig = json
        if (!startInForeground()) {
          store.wasListening = false
          stopSelf()
          return START_NOT_STICKY
        }
        store.wasListening = true
        startWorker()
      }
      ACTION_UPDATE -> {
        val json = intent.getStringExtra(EXTRA_CONFIG)
        if (json != null) {
          config = NoiseConfig.parse(json)
          store.lastConfig = json
        }
        if (!isListening()) stopSelfIfIdle() else updateListeningNotification()
      }
      ACTION_STOP -> {
        store.wasListening = false
        stopListening()
      }
      ACTION_SNOOZE -> {
        val minutes = intent.getIntExtra(EXTRA_MINUTES, 15)
        NoiseBus.snoozedUntil = System.currentTimeMillis() + minutes * 60_000L
        NotificationManagerCompat.from(this).cancel(NOTIF_ALERT)
        NoiseBus.emitState()
        if (!isListening()) stopSelfIfIdle() else updateListeningNotification()
      }
      ACTION_RESUME -> {
        NoiseBus.snoozedUntil = 0L
        NoiseBus.emitState()
        if (!isListening()) stopSelfIfIdle() else updateListeningNotification()
      }
      ACTION_FALSE_ALARM -> {
        markFalseAlarm(this, store, intent.getStringExtra(EXTRA_EVENT_ID), intent.getStringExtra(EXTRA_LABEL))
        if (!isListening()) stopSelfIfIdle()
      }
      ACTION_OK -> {
        NotificationManagerCompat.from(this).cancel(NOTIF_ALERT)
        if (!isListening()) stopSelfIfIdle()
      }
    }
    return START_STICKY
  }

  override fun onDestroy() {
    shutdownWorker()
    alarm.release()
    NoiseBus.running = false
    NoiseBus.emitState()
    super.onDestroy()
  }

  private fun isListening() = worker?.isAlive == true

  private fun stopSelfIfIdle() {
    if (!foreground) stopSelf()
  }

  // ---------------------------------------------------------------- foreground

  private fun startInForeground(): Boolean {
    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      Log.w(TAG, "RECORD_AUDIO not granted")
      return false
    }
    return try {
      val type = if (Build.VERSION.SDK_INT >= 30) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
      ServiceCompat.startForeground(this, NOTIF_LISTEN, buildListeningNotification(), type)
      foreground = true
      true
    } catch (e: Exception) {
      // Android 14+: a microphone service can't be started while the app is in the background.
      Log.w(TAG, "Could not start foreground service", e)
      false
    }
  }

  private fun stopListening() {
    shutdownWorker()
    NoiseBus.running = false
    NoiseBus.pausedReason = null
    NoiseBus.emitState()
    if (foreground) {
      ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
      foreground = false
    }
    stopSelf()
  }

  // ---------------------------------------------------------------- worker

  private fun startWorker() {
    if (isListening()) {
      updateListeningNotification()
      return
    }
    stopFlag = false
    history.clear()
    NoiseBus.running = true
    NoiseBus.emitState()
    worker = Thread({ runLoop() }, "NoiseListener").also { it.start() }
  }

  private fun shutdownWorker() {
    stopFlag = true
    val w = worker
    if (w != null && w != Thread.currentThread()) {
      try { w.join(2000) } catch (_: InterruptedException) {}
    }
    worker = null
  }

  private fun loadClassifier(): Boolean {
    if (classifier != null) return true
    var created: AudioClassifier? = null
    return try {
      val bytes = assets.open(MODEL_ASSET).use { it.readBytes() }
      val buf = ByteBuffer.allocateDirect(bytes.size).order(ByteOrder.nativeOrder())
      buf.put(bytes)
      buf.rewind()
      val opts = AudioClassifier.AudioClassifierOptions.builder()
        .setBaseOptions(BaseOptions.builder().setModelAssetBuffer(buf).build())
        .setRunningMode(RunningMode.AUDIO_CLIPS)
        .setMaxResults(25)
        .build()
      created = AudioClassifier.createFromOptions(this, opts)
      val data = AudioData.create(
        AudioData.AudioDataFormat.builder().setNumOfChannels(1).setSampleRate(SAMPLE_RATE.toFloat()).build(),
        WINDOW,
      )
      // Self-test on silence so a broken runtime fails here, not on the first loud sound.
      data.load(FloatArray(WINDOW))
      created.classify(data)
      classifier = created
      audioData = data
      true
    } catch (e: Throwable) {
      Log.e(TAG, "Could not load YAMNet", e)
      safeClose(created)
      NoiseBus.error = "Sound classifier failed to start: ${e.message ?: e.javaClass.simpleName}"
      false
    }
  }

  private fun safeClose(c: AudioClassifier?) {
    try {
      c?.close()
    } catch (e: Throwable) {
      Log.w(TAG, "Classifier close failed", e)
    }
  }

  /** Runs the classifier; returns null (and recreates it after repeated failures) instead of throwing. */
  private fun classifySafely(ring: FloatArray): List<com.google.mediapipe.tasks.components.containers.Category>? {
    if (classifier == null && !loadClassifier()) return null
    return try {
      val data = audioData!!
      data.load(ring)
      val cats = classifier!!.classify(data).classificationResults().firstOrNull()
        ?.classifications()?.firstOrNull()?.categories().orEmpty()
      classifyFailures = 0
      cats
    } catch (e: Throwable) {
      classifyFailures++
      Log.w(TAG, "Classification failed ($classifyFailures)", e)
      if (classifyFailures >= 5) {
        safeClose(classifier)
        classifier = null
        audioData = null
        classifyFailures = 0
      }
      null
    }
  }

  @SuppressLint("MissingPermission")
  private fun runLoop() {
    NoiseBus.error = null
    if (!loadClassifier()) {
      NoiseBus.emitState()
      main.post { stopListening() }
      return
    }
    val minBuf = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_FLOAT)
    val rec = try {
      AudioRecord(MediaRecorder.AudioSource.MIC, SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_FLOAT, max(minBuf, SAMPLE_RATE * 4 * 2))
    } catch (e: Exception) {
      Log.e(TAG, "AudioRecord failed", e); main.post { stopListening() }; return
    }
    if (rec.state != AudioRecord.STATE_INITIALIZED) {
      rec.release(); main.post { stopListening() }; return
    }
    recorder = rec
    registerRecordingCallback(rec)
    rec.startRecording()

    val ring = FloatArray(WINDOW)
    var filled = 0
    val chunk = FloatArray(SAMPLE_RATE / 10)
    var sinceHop = 0
    try {
      while (!stopFlag) {
        val n = rec.read(chunk, 0, chunk.size, AudioRecord.READ_BLOCKING)
        if (n <= 0) {
          Thread.sleep(100); continue
        }
        System.arraycopy(ring, n, ring, 0, WINDOW - n)
        System.arraycopy(chunk, 0, ring, WINDOW - n, n)
        filled = min(WINDOW, filled + n)
        sinceHop += n

        val now = System.currentTimeMillis()
        if (now - lastLevelEmit >= 250) {
          lastLevelEmit = now
          NoiseBus.listener?.onLevel(dbfs(chunk, 0, n), lastTop, lastTopScore)
        }
        val hop = if (NoiseBus.saverActive) HOP_SAVER else HOP
        if (filled >= WINDOW && sinceHop >= hop) {
          sinceHop = 0
          processWindow(ring, now)
        }
        if (now - lastTick >= 1000) {
          lastTick = now
          tick(now)
        }
      }
    } catch (e: Throwable) {
      Log.e(TAG, "Listener loop crashed", e)
      NoiseBus.error = "Listening stopped: ${e.message ?: e.javaClass.simpleName}"
      main.post { stopListening() }
    } finally {
      unregisterRecordingCallback()
      try { rec.stop() } catch (_: Throwable) {}
      try { rec.release() } catch (_: Throwable) {}
      recorder = null
      safeClose(classifier)
      classifier = null
      audioData = null
    }
  }

  private fun processWindow(ring: FloatArray, now: Long) {
    val db = dbfs(ring, WINDOW - HOP, HOP)
    val reason = pauseReason(now)
    // The short pause while our own alarm plays is internal; don't surface it as a state change.
    val visibleReason = if (reason == "alarm") NoiseBus.pausedReason else reason
    if (visibleReason != NoiseBus.pausedReason) {
      NoiseBus.pausedReason = visibleReason
      NoiseBus.emitState()
      main.post { updateListeningNotification() }
    }

    var hitLabel: String? = null
    var hitGroup: String? = null
    var hitScore = 0f
    if (reason == null && db >= config.gateDb && config.labels.isNotEmpty()) {
      val cats = classifySafely(ring).orEmpty()
      lastCats = cats.sortedByDescending { it.score() }.take(3)
        .joinToString(", ") { "${it.categoryName()} ${"%.2f".format(it.score())}" }
      val top = cats.maxByOrNull { it.score() }
      lastTop = top?.categoryName()
      lastTopScore = top?.score() ?: 0f
      // Score each group (mouth / hand) as the sum of its labels: real-world audio
      // spreads over related classes (e.g. Tap + Knock + Door for desk drumming).
      val learning = store.learning()
      val byName = cats.associateBy { it.categoryName() }
      var bestMargin = 0f
      for ((group, rules) in config.labels.groupBy { it.group }) {
        var sum = 0f
        var best: LabelRule? = null
        var bestScore = 0f
        for (r in rules) {
          val sc = byName[r.name]?.score() ?: continue
          sum += sc
          if (sc > bestScore) { bestScore = sc; best = r }
        }
        if (best == null) continue
        val score = min(1f, sum)
        val threshold = min(0.95f, best.threshold + (learning[best.name] ?: 0f))
        val margin = score - threshold
        if (margin >= 0f && (hitLabel == null || margin > bestMargin)) {
          bestMargin = margin
          hitLabel = best.name
          hitGroup = group
          hitScore = score
        }
      }
      // Singing/humming: YAMNet often calls a sung voice "Speech", so also look
      // for held notes while a voice (or music) is present.
      val melodyRules = config.labels.filter { it.name in MELODY_LABELS }
      if (melodyRules.isNotEmpty()) {
        lastMelody = Melody.heldNoteRatio(ring, WINDOW, HOP, config.gateDb - 6f)
        val voice = cats.any { it.categoryName() in Melody.VOICE_LABELS && it.score() >= 0.05f }
        val rule = melodyRules.maxByOrNull { r -> byName[r.name]?.score() ?: 0f }!!
        // Tuned on device: singing held notes 0.64-0.96 of the time, talking up to ~0.45.
        // When YAMNet is very sure it is plain speech, ask for even clearer held notes.
        val speech = byName["Speech"]?.score() ?: 0f
        val threshold = min(0.95f, rule.threshold + 0.3f + (if (speech >= 0.85f) 0.15f else 0f) + (learning[rule.name] ?: 0f))
        if (voice && lastMelody >= threshold && (hitLabel == null || hitGroup != "mouth")) {
          if (hitLabel == null) {
            hitLabel = rule.name
            hitGroup = rule.group
            hitScore = lastMelody
          }
        }
      }
    } else if (db < config.gateDb) {
      lastTop = null
      lastTopScore = 0f
    }

    Log.i(TAG, "win db=${"%.1f".format(db)} gate=${config.gateDb} pause=$reason " +
      (if (reason == null && db >= config.gateDb) "top=[$lastCats] melody=${"%.2f".format(lastMelody)} hit=$hitLabel" else "skipped") +
      " hits=${history.count { it.label != null }}/${history.size}")
    lastCats = ""
    lastMelody = 0f
    if (reason != null) {
      history.clear()
      return
    }
    history.addLast(Hit(now, hitLabel, hitGroup, hitScore))
    val windowMs = (config.sustainSec * 1000).toLong()
    while (history.isNotEmpty() && now - history.first().t > windowMs) history.removeFirst()
    evaluateTrigger(now)
  }

  private fun evaluateTrigger(now: Long) {
    if (now < nextAllowedAt) return
    val hopSec = (if (NoiseBus.saverActive) HOP_SAVER else HOP).toFloat() / SAMPLE_RATE
    val needed = max(2, ceil(SUSTAIN_FRACTION * config.sustainSec / hopSec).toInt())
    val hits = history.filter { it.label != null }
    if (hits.size < needed) return

    val label = hits.groupingBy { it.label!! }.eachCount().maxByOrNull { it.value }!!.key
    val labelHits = hits.filter { it.label == label }
    val score = labelHits.maxOf { it.score }
    val group = labelHits.first().group ?: "mouth"
    val durationSec = (now - hits.first().t) / 1000f + hopSec

    val a = config.alarm
    val escalate = a.escalation && lastAlarmAt > 0 &&
      now - lastAlarmAt <= (a.escalationDelaySec + config.sustainSec + 5) * 1000L
    val level = if (escalate) min(lastLevel + 1, 3) else 1
    lastAlarmAt = now
    lastLevel = level
    nextAllowedAt = now + if (a.escalation && level < 3) a.escalationDelaySec * 1000L else config.cooldownSec * 1000L
    history.clear()

    alarm.trigger(a, level)
    val id = "$now-${label.replace(' ', '_')}"
    store.addCount(label, 1)
    val event = JSONObject()
      .put("type", "alarm").put("id", id).put("ts", now).put("label", label).put("group", group)
      .put("score", score.toDouble()).put("durationSec", durationSec.toDouble()).put("level", level)
    store.appendEvent(event)
    postAlertNotification(id, label)
    NoiseBus.listener?.onAlarm(
      mapOf("id" to id, "ts" to now.toDouble(), "label" to label, "group" to group,
        "score" to score.toDouble(), "durationSec" to durationSec.toDouble(), "level" to level)
    )
  }

  private fun pauseReason(now: Long): String? {
    if (NoiseBus.snoozedUntil > now) return "snoozed"
    if (alarm.isBusy()) return "alarm"
    if (!config.autoPause) return null
    val mode = audioManager.mode
    if (mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION || mode == AudioManager.MODE_RINGTONE) return "call"
    if (micSilenced) return "mic"
    if (now - lastHeadphoneCheck > 5000) {
      lastHeadphoneCheck = now
      headphones = Alarm.headphonesConnected(this)
    }
    if (audioManager.isMusicActive && !headphones) return "media"
    return null
  }

  private fun tick(now: Long) {
    if (NoiseBus.snoozedUntil in 1..now) {
      NoiseBus.snoozedUntil = 0
      NoiseBus.emitState()
      main.post { updateListeningNotification() }
    }
    if (now - lastBatteryCheck > 60_000) {
      lastBatteryCheck = now
      val saver = config.batterySaver && batteryLow()
      if (saver != NoiseBus.saverActive) {
        NoiseBus.saverActive = saver
        NoiseBus.emitState()
      }
    }
    if (config.summaryAtMinute >= 0) {
      val cal = Calendar.getInstance()
      val minuteOfDay = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
      if (minuteOfDay >= config.summaryAtMinute && store.lastSummaryDay != store.dayKey()) postSummary()
    }
    if (config.stopAtMs in 1..now) {
      if (config.summaryEnabled && store.lastSummaryDay != store.dayKey()) postSummary()
      store.wasListening = false
      stopFlag = true
      main.post { stopListening() }
    }
  }

  private fun batteryLow(): Boolean {
    val i = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return false
    val level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
    val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
    val plugged = i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0
    if (level < 0 || scale <= 0 || plugged) return false
    return level.toFloat() / scale < config.batteryThreshold
  }

  private fun registerRecordingCallback(rec: AudioRecord) {
    if (Build.VERSION.SDK_INT < 29) return
    val cb = object : AudioManager.AudioRecordingCallback() {
      override fun onRecordingConfigChanged(configs: MutableList<AudioRecordingConfiguration>) {
        val sid = recorder?.audioSessionId ?: rec.audioSessionId
        micSilenced = configs.any { it.clientAudioSessionId == sid && it.isClientSilenced }
      }
    }
    audioManager.registerAudioRecordingCallback(cb, main)
    recCallback = cb
  }

  private fun unregisterRecordingCallback() {
    recCallback?.let { audioManager.unregisterAudioRecordingCallback(it) }
    recCallback = null
    micSilenced = false
  }

  // ---------------------------------------------------------------- notifications

  private fun servicePending(action: String, req: Int, extras: Intent.() -> Unit = {}): PendingIntent {
    val i = Intent(this, NoiseListenerService::class.java).setAction(action).apply(extras)
    return PendingIntent.getService(this, req, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun buildListeningNotification(): Notification {
    val c = config
    val now = System.currentTimeMillis()
    val body = when {
      NoiseBus.snoozedUntil > now -> c.str("snoozedBody", "Paused until {time}")
        .replace("{time}", DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(NoiseBus.snoozedUntil)))
      NoiseBus.pausedReason == "call" -> c.str("pausedCall", "Paused during a call")
      NoiseBus.pausedReason == "mic" -> c.str("pausedMic", "Paused: another app is using the microphone")
      NoiseBus.pausedReason == "media" -> c.str("pausedMedia", "Paused while media is playing")
      else -> c.str("listeningBody", "Watching for humming and desk drumming")
    }
    val b = NotificationCompat.Builder(this, CH_LISTEN)
      .setSmallIcon(R.drawable.ic_stat_noise)
      .setContentTitle(c.str("listeningTitle", "Noise Alarm is listening"))
      .setContentText(body)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setContentIntent(launchPending(this, null))
      .addAction(0, c.str("stop", "Stop"), servicePending(ACTION_STOP, 1))
    if (NoiseBus.snoozedUntil > now) {
      b.addAction(0, c.str("resume", "Resume"), servicePending(ACTION_RESUME, 2))
    } else {
      b.addAction(0, c.str("snooze", "Snooze 15 min"), servicePending(ACTION_SNOOZE, 3) { putExtra(EXTRA_MINUTES, 15) })
    }
    return b.build()
  }

  private fun updateListeningNotification() {
    if (!foreground) return
    if (!canNotify(this)) return
    try {
      NotificationManagerCompat.from(this).notify(NOTIF_LISTEN, buildListeningNotification())
    } catch (_: SecurityException) {}
  }

  private fun postAlertNotification(id: String, label: String) {
    if (!canNotify(this)) return
    val c = config
    val n = NotificationCompat.Builder(this, CH_ALERT)
      .setSmallIcon(R.drawable.ic_stat_noise)
      .setContentTitle(c.str("alarmTitle", "Shh! Please stop 🙂"))
      .setContentText(c.str("alarmBody", "You've been {sound} for a few seconds").replace("{sound}", c.soundName(label)))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setAutoCancel(true)
      .setContentIntent(launchPending(this, null))
      .addAction(0, c.str("ok", "OK, stopped"), servicePending(ACTION_OK, 10))
      .addAction(0, c.str("snooze", "Snooze 15 min"), servicePending(ACTION_SNOOZE, 11) { putExtra(EXTRA_MINUTES, 15) })
      .addAction(0, c.str("falseAlarm", "False alarm"), servicePending(ACTION_FALSE_ALARM, 12) {
        putExtra(EXTRA_EVENT_ID, id); putExtra(EXTRA_LABEL, label)
      })
      .build()
    try {
      NotificationManagerCompat.from(this).notify(NOTIF_ALERT, n)
    } catch (_: SecurityException) {}
  }

  private fun postSummary() {
    store.lastSummaryDay = store.dayKey()
    if (!canNotify(this)) return
    val c = config
    val today = store.counts()
    val cal = Calendar.getInstance().apply { add(Calendar.DAY_OF_YEAR, -1) }
    val yesterdayTotal = store.counts(store.dayKey(cal.time)).values.sum()
    val total = today.values.sum()
    val body = if (total == 0) {
      c.str("summaryNone", "No noise alerts today. Great job! 🎉")
    } else {
      val details = today.entries.filter { it.value > 0 }.sortedByDescending { it.value }
        .joinToString(", ") { "${it.value} ${c.soundName(it.key)}" }
      val diff = total - yesterdayTotal
      val delta = when {
        diff < 0 -> c.str("summaryFewer", "{n} fewer than yesterday").replace("{n}", (-diff).toString())
        diff > 0 -> c.str("summaryMore", "{n} more than yesterday").replace("{n}", diff.toString())
        else -> c.str("summarySame", "same as yesterday")
      }
      c.str("summaryBody", "Today: {total} alerts ({details})")
        .replace("{total}", total.toString()).replace("{details}", details) + " · " + delta
    }
    val n = NotificationCompat.Builder(this, CH_SUMMARY)
      .setSmallIcon(R.drawable.ic_stat_noise)
      .setContentTitle(c.str("summaryTitle", "Your noise summary"))
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setAutoCancel(true)
      .setContentIntent(launchPending(this, null))
      .build()
    try {
      NotificationManagerCompat.from(this).notify(NOTIF_SUMMARY, n)
    } catch (_: SecurityException) {}
  }

  companion object {
    private const val TAG = "NoiseListener"
    const val ACTION_START = "expo.modules.noisedetector.START"
    const val ACTION_UPDATE = "expo.modules.noisedetector.UPDATE"
    const val ACTION_STOP = "expo.modules.noisedetector.STOP"
    const val ACTION_SNOOZE = "expo.modules.noisedetector.SNOOZE"
    const val ACTION_RESUME = "expo.modules.noisedetector.RESUME"
    const val ACTION_FALSE_ALARM = "expo.modules.noisedetector.FALSE_ALARM"
    const val ACTION_OK = "expo.modules.noisedetector.OK"
    const val EXTRA_CONFIG = "config"
    const val EXTRA_MINUTES = "minutes"
    const val EXTRA_EVENT_ID = "eventId"
    const val EXTRA_LABEL = "label"

    const val CH_LISTEN = "noise_listening"
    const val CH_ALERT = "noise_alerts"
    const val CH_SUMMARY = "noise_summary"
    const val NOTIF_LISTEN = 7101
    const val NOTIF_ALERT = 7102
    const val NOTIF_SUMMARY = 7103
    const val NOTIF_BOOT = 7104

    const val SAMPLE_RATE = 16000
    const val WINDOW = 15600          // YAMNet input: 0.975 s
    const val HOP = 8000              // classify every 0.5 s
    const val HOP_SAVER = 24000       // battery saver: every 1.5 s
    /** Share of windows within the sustain period that must contain the sound. */
    const val SUSTAIN_FRACTION = 0.5f
    /** Labels that the held-note (melody) detector can report. */
    val MELODY_LABELS = setOf("Singing", "Humming", "Whistling")
    private const val MODEL_ASSET = "yamnet.tflite"

    fun dbfs(buf: FloatArray, offset: Int, len: Int): Float {
      if (len <= 0) return -100f
      var sum = 0.0
      for (i in offset until offset + len) sum += buf[i] * buf[i]
      val rms = sqrt(sum / len)
      return if (rms <= 1e-7) -100f else (20 * log10(rms)).toFloat().coerceAtLeast(-100f)
    }

    fun canNotify(ctx: Context): Boolean =
      Build.VERSION.SDK_INT < 33 ||
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun launchPending(ctx: Context, deepLink: String?): PendingIntent {
      val intent = if (deepLink != null) {
        Intent(Intent.ACTION_VIEW, android.net.Uri.parse(deepLink)).setPackage(ctx.packageName)
      } else {
        ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: Intent()
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      return PendingIntent.getActivity(ctx, deepLink?.hashCode() ?: 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    fun markFalseAlarm(ctx: Context, store: NoiseStore, eventId: String?, label: String?) {
      if (label != null) {
        store.bumpLearning(label)
        store.addCount(label, -1)
      }
      store.appendEvent(JSONObject().put("type", "false_alarm").put("id", eventId ?: "").put("ts", System.currentTimeMillis()).put("label", label ?: ""))
      NotificationManagerCompat.from(ctx).cancel(NOTIF_ALERT)
    }

    fun createChannels(ctx: Context) {
      if (Build.VERSION.SDK_INT < 26) return
      val nm = ctx.getSystemService(NotificationManager::class.java)
      nm.createNotificationChannel(NotificationChannel(CH_LISTEN, "Listening", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Shown while Noise Alarm listens"
        setShowBadge(false)
      })
      nm.createNotificationChannel(NotificationChannel(CH_ALERT, "Noise alerts", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Reminders to stop making noise"
        setSound(null, null) // the app plays its own alarm sound
        enableVibration(false) // and its own vibration pattern
      })
      nm.createNotificationChannel(NotificationChannel(CH_SUMMARY, "Daily summary", NotificationManager.IMPORTANCE_DEFAULT))
    }
  }
}
