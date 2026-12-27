package expo.modules.noisedetector

/**
 * In-process bridge between the foreground service and the Expo module.
 * The module registers [listener] to forward events to JS while the JS runtime is alive.
 */
object NoiseBus {
  interface Listener {
    fun onLevel(db: Float, top: String?, score: Float)
    fun onAlarm(event: Map<String, Any?>)
    fun onState(state: Map<String, Any?>)
  }

  @Volatile var listener: Listener? = null

  @Volatile var running = false
  @Volatile var snoozedUntil = 0L
  @Volatile var pausedReason: String? = null
  @Volatile var saverActive = false
  /** Last fatal listener error (e.g. the classifier could not load), shown in the app. */
  @Volatile var error: String? = null

  fun state(): Map<String, Any?> = mapOf(
    "running" to running,
    "snoozedUntil" to snoozedUntil.toDouble(),
    "pausedReason" to pausedReason,
    "batterySaver" to saverActive,
    "error" to error,
  )

  fun emitState() {
    listener?.onState(state())
  }
}
