package expo.modules.noisedetector

import org.json.JSONObject

data class LabelRule(val name: String, val group: String, val threshold: Float)

data class AlarmConfig(
  val mode: String = "both",            // "sound" | "vibration" | "both"
  val sound: String = "chime",          // bundled sound name or file:// uri
  val volume: Float = 0.8f,
  val vibration: String = "heartbeat",  // short | long | heartbeat | sos
  val useAlarmStream: Boolean = false,
  val discreet: Boolean = false,
  val escalation: Boolean = true,
  val escalationDelaySec: Int = 10,
  val speech: Boolean = false,
  val speechText: String = "Please stop, you are making noise",
  val speechLang: String = "en-US",
) {
  val wantsSound get() = mode != "vibration"
  val wantsVibration get() = mode != "sound"
}

/**
 * Detector configuration. JS sends it as a JSON string, and the same JSON is
 * stored in SharedPreferences so the service can rebuild it after a restart.
 */
data class NoiseConfig(
  val labels: List<LabelRule> = emptyList(),
  val gateDb: Float = -45f,
  val sustainSec: Float = 3f,
  val cooldownSec: Int = 30,
  val alarm: AlarmConfig = AlarmConfig(),
  val batterySaver: Boolean = true,
  val batteryThreshold: Float = 0.2f,
  val autoPause: Boolean = true,
  val stopAtMs: Long = 0L,
  val summaryEnabled: Boolean = true,
  val summaryAtMinute: Int = -1,
  val strings: Map<String, String> = emptyMap(),
  val soundNames: Map<String, String> = emptyMap(),
  val raw: String = "{}",
) {
  fun str(key: String, fallback: String): String = strings[key]?.takeIf { it.isNotEmpty() } ?: fallback

  fun soundName(label: String): String = soundNames[label] ?: label.lowercase()

  companion object {
    fun parse(json: String?): NoiseConfig {
      if (json.isNullOrBlank()) return NoiseConfig()
      val o = JSONObject(json)
      val labels = mutableListOf<LabelRule>()
      o.optJSONArray("labels")?.let { arr ->
        for (i in 0 until arr.length()) {
          val l = arr.getJSONObject(i)
          labels.add(LabelRule(l.getString("name"), l.optString("group", "mouth"), l.optDouble("threshold", 0.35).toFloat()))
        }
      }
      val a = o.optJSONObject("alarm") ?: JSONObject()
      val alarm = AlarmConfig(
        mode = a.optString("mode", "both"),
        sound = a.optString("sound", "chime"),
        volume = a.optDouble("volume", 0.8).toFloat(),
        vibration = a.optString("vibration", "heartbeat"),
        useAlarmStream = a.optBoolean("useAlarmStream", false),
        discreet = a.optBoolean("discreet", false),
        escalation = a.optBoolean("escalation", true),
        escalationDelaySec = a.optInt("escalationDelaySec", 10),
        speech = a.optBoolean("speech", false),
        speechText = a.optString("speechText", "Please stop, you are making noise"),
        speechLang = a.optString("speechLang", "en-US"),
      )
      val strings = mutableMapOf<String, String>()
      val soundNames = mutableMapOf<String, String>()
      o.optJSONObject("strings")?.let { s ->
        s.keys().forEach { k ->
          if (k == "soundNames") {
            s.optJSONObject(k)?.let { sn -> sn.keys().forEach { n -> soundNames[n] = sn.optString(n) } }
          } else {
            strings[k] = s.optString(k)
          }
        }
      }
      return NoiseConfig(
        labels = labels,
        gateDb = o.optDouble("gateDb", -45.0).toFloat(),
        sustainSec = o.optDouble("sustainSec", 3.0).toFloat(),
        cooldownSec = o.optInt("cooldownSec", 30),
        alarm = alarm,
        batterySaver = o.optBoolean("batterySaver", true),
        batteryThreshold = o.optDouble("batteryThreshold", 0.2).toFloat(),
        autoPause = o.optBoolean("autoPause", true),
        stopAtMs = o.optLong("stopAtMs", 0L),
        summaryEnabled = o.optBoolean("summaryEnabled", true),
        summaryAtMinute = o.optInt("summaryAtMinute", -1),
        strings = strings,
        soundNames = soundNames,
        raw = json,
      )
    }
  }
}
