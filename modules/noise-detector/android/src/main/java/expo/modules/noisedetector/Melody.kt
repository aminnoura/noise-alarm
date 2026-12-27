package expo.modules.noisedetector

import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.sqrt

/**
 * Singing/humming detector based on held notes.
 *
 * YAMNet often labels a sung voice as "Speech". The clearest difference is pitch:
 * singing and humming hold a note (pitch stays within about a semitone for 200 ms+),
 * while speech glides continuously. This tracks pitch every 20 ms with normalized
 * autocorrelation and returns the share of frames that belong to held notes.
 */
object Melody {
  private const val SR = 16000
  private const val FRAME = 640          // 40 ms analysis frame
  private const val STEP = 320           // 20 ms between frames
  private const val MIN_LAG = 16         // 1000 Hz
  private const val MAX_LAG = 200        // 80 Hz
  private const val VOICED_CORR = 0.6f
  private const val NOTE_RANGE_ST = 1.2  // max pitch range within one held note (semitones)
  private const val MIN_NOTE_FRAMES = 10 // 200 ms

  /** Pitch in Hz of one frame, or 0 when unvoiced/too quiet. */
  fun pitch(x: FloatArray, start: Int, minDb: Float): Float {
    var energy = 0.0
    for (i in start until start + FRAME) energy += x[i] * x[i]
    val rms = sqrt(energy / FRAME)
    if (rms <= 1e-7 || 20 * log10(rms) < minDb) return 0f

    val n = FRAME - MAX_LAG
    var e0 = 0.0
    for (i in 0 until n) e0 += x[start + i] * x[start + i]
    val corr = FloatArray(MAX_LAG + 1)
    var best = 0f
    for (lag in MIN_LAG..MAX_LAG) {
      var num = 0.0
      var e1 = 0.0
      for (i in 0 until n) {
        val a = x[start + i]
        val b = x[start + i + lag]
        num += a * b
        e1 += b * b
      }
      val c = if (e0 > 0 && e1 > 0) (num / sqrt(e0 * e1)).toFloat() else 0f
      corr[lag] = c
      if (c > best) best = c
    }
    if (best < VOICED_CORR) return 0f
    // First local peak close to the maximum: avoids octave-down errors.
    var lag = MIN_LAG
    for (l in MIN_LAG + 1 until MAX_LAG) {
      if (corr[l] >= 0.9f * best && corr[l] >= corr[l - 1] && corr[l] >= corr[l + 1]) { lag = l; break }
    }
    // Parabolic interpolation for sub-sample precision.
    val y0 = corr[lag - 1]; val y1 = corr[lag]; val y2 = if (lag < MAX_LAG) corr[lag + 1] else y1
    val denom = y0 - 2 * y1 + y2
    val shift = if (abs(denom) > 1e-6f) 0.5f * (y0 - y2) / denom else 0f
    return SR / (lag + shift.coerceIn(-1f, 1f))
  }

  /**
   * Share (0..1) of the last [len] samples spent on held notes.
   * [x] must contain at least FRAME samples before the end of the analyzed region.
   */
  fun heldNoteRatio(x: FloatArray, end: Int, len: Int, minDb: Float): Float {
    val first = maxOf(0, end - len - FRAME + STEP)
    val pitches = ArrayList<Float>()
    var s = first
    while (s + FRAME <= end) {
      pitches.add(pitch(x, s, minDb))
      s += STEP
    }
    if (pitches.isEmpty()) return 0f
    val semis = pitches.map { if (it > 0) (12 * ln(it / 440.0) / ln(2.0)) else Double.NaN }
    var held = 0
    var i = 0
    while (i < semis.size) {
      if (semis[i].isNaN()) { i++; continue }
      var lo = semis[i]; var hi = semis[i]
      var j = i + 1
      while (j < semis.size && !semis[j].isNaN()) {
        val nlo = minOf(lo, semis[j]); val nhi = maxOf(hi, semis[j])
        if (nhi - nlo > NOTE_RANGE_ST) break
        lo = nlo; hi = nhi; j++
      }
      if (j - i >= MIN_NOTE_FRAMES) held += j - i
      i = maxOf(j, i + 1)
    }
    return held.toFloat() / pitches.size
  }

  /** YAMNet classes that mean "a voice or music is present" (guards against fans/hum). */
  val VOICE_LABELS = setOf(
    "Speech", "Singing", "Humming", "Whistling", "Whistle", "Music", "A capella", "Chant", "Mantra",
    "Yodeling", "Male singing", "Female singing", "Child singing", "Vocal music", "Choir", "Rapping",
    "Child speech, kid speaking", "Male speech, man speaking", "Female speech, woman speaking", "Narration, monologue",
  )
}
