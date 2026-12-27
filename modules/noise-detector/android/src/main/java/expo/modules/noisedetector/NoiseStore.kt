package expo.modules.noisedetector

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Persistent native-side state: the alert event log (drained by JS into SQLite),
 * per-day counters for the daily summary, adaptive per-label threshold offsets,
 * and the last config / boot preferences.
 */
class NoiseStore(context: Context) {
  private val appContext = context.applicationContext
  private val prefs = appContext.getSharedPreferences("noise_detector", Context.MODE_PRIVATE)
  private val eventsFile = File(appContext.filesDir, "noise_events.jsonl")

  // ---- config / boot ----
  var lastConfig: String?
    get() = prefs.getString("config", null)
    set(v) = prefs.edit().putString("config", v).apply()

  var wasListening: Boolean
    get() = prefs.getBoolean("was_listening", false)
    set(v) = prefs.edit().putBoolean("was_listening", v).apply()

  var openOnBoot: Boolean
    get() = prefs.getBoolean("open_on_boot", false)
    set(v) = prefs.edit().putBoolean("open_on_boot", v).apply()

  var bootTitle: String
    get() = prefs.getString("boot_title", null) ?: "Noise Alarm"
    set(v) = prefs.edit().putString("boot_title", v).apply()

  var bootBody: String
    get() = prefs.getString("boot_body", null) ?: "Tap to resume listening"
    set(v) = prefs.edit().putString("boot_body", v).apply()

  var lastSummaryDay: String?
    get() = prefs.getString("last_summary_day", null)
    set(v) = prefs.edit().putString("last_summary_day", v).apply()

  // ---- events ----
  fun appendEvent(event: JSONObject) = synchronized(lock) {
    eventsFile.appendText(event.toString() + "\n")
  }

  /** Returns all pending events as JSON lines and clears the log. */
  fun drainEvents(): String = synchronized(lock) {
    if (!eventsFile.exists()) return ""
    val text = eventsFile.readText()
    eventsFile.writeText("")
    text
  }

  // ---- daily counters ----
  fun dayKey(date: Date = Date()): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(date)

  fun counts(day: String = dayKey()): MutableMap<String, Int> {
    val raw = prefs.getString("counts_$day", null) ?: return mutableMapOf()
    val o = JSONObject(raw)
    val out = mutableMapOf<String, Int>()
    o.keys().forEach { out[it] = o.optInt(it) }
    return out
  }

  fun addCount(label: String, delta: Int) = synchronized(lock) {
    val day = dayKey()
    val c = counts(day)
    c[label] = ((c[label] ?: 0) + delta).coerceAtLeast(0)
    prefs.edit().putString("counts_$day", JSONObject(c as Map<*, *>).toString()).apply()
  }

  // ---- adaptive learning ----
  fun learning(): Map<String, Float> {
    val raw = prefs.getString("learning", null) ?: return emptyMap()
    val o = JSONObject(raw)
    val out = mutableMapOf<String, Float>()
    o.keys().forEach { out[it] = o.optDouble(it).toFloat() }
    return out
  }

  fun bumpLearning(label: String, step: Float = 0.05f) = synchronized(lock) {
    val m = learning().toMutableMap()
    m[label] = ((m[label] ?: 0f) + step).coerceAtMost(0.5f)
    prefs.edit().putString("learning", JSONObject(m as Map<*, *>).toString()).apply()
  }

  fun resetLearning() = prefs.edit().remove("learning").apply()

  companion object {
    private val lock = Any()
  }
}
