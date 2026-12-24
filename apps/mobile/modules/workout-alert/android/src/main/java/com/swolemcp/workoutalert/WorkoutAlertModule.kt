package com.swolemcp.workoutalert

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.react.androidContext
import org.json.JSONObject

/**
 * What a running timer beeps and says, timed natively (ADR 0009, 0071). JS hands over the whole run at
 * once ([schedule]), so it plays with the screen off and the app's JS asleep.
 *
 * - Beeps: "beep · beep · beep · BEEEEP" + "brr · brr · brr · BRRRR", the long one on the moment itself.
 * - Sound: one pre-recorded clip (res/raw/workout_alert_end.wav: beeps at 0/1/2 s, long tone at
 *   3 s, 48 kHz mono PCM) preloaded into a MODE_STATIC AudioTrack, so play() starts from memory
 *   with no decode/prepare step. Started late (< 3 s left), the playback head is moved in by the
 *   missing time so the long tone still lands on 0:00.
 * - Words: the phone's own voice ([Voice]).
 * - Timing: a main-looper Handler posted at uptime deadlines, so a busy JS thread cannot delay it. Uptime
 *   stops while the phone sleeps, so a wake lock is held until the last of it has played.
 * - Mixing: beeps take no audio focus, so Spotify etc. keep playing underneath (USAGE_MEDIA:
 *   follows media volume, not the notification/ringer volume); words lower the music while they last.
 * - Vibration: alarm usage, which the Vibrator docs require for an app that is not in front.
 */
@ExpoModule("WorkoutAlert")
class WorkoutAlertModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private var track: AudioTrack? = null
  private var frames = 0
  private val pending = mutableListOf<Runnable>()
  private var wakeLock: PowerManager.WakeLock? = null

  /**
   * Application context, captured while the module is open (on a JS call). The Handler can fire
   * after the module is torn down (app left with Back, JS reload); asking the closed module for
   * its context then throws, so the timer side only ever uses this.
   */
  private var appContext: Context? = null

  private fun capture() {
    if (appContext == null) appContext = androidContext.applicationContext
  }

  /** Load the clip now, so the first alert has nothing left to set up. */
  @JS
  fun prepare() {
    capture()
    handler.post { ensureTrack() }
  }

  /**
   * Plays a run, in place of whatever was scheduled. [plan] is JSON: `beeps`, the moments the long tone
   * lands on, and `cues`, what to say when (`at`, `say`), all in epoch ms.
   */
  @JS
  fun schedule(plan: String) {
    capture()
    val json = JSONObject(plan)
    val beeps = json.getJSONArray("beeps").let { a -> List(a.length()) { a.getLong(it) } }
    val cues = json.getJSONArray("cues").let { a -> List(a.length()) { a.getJSONObject(it).let { c -> c.getLong("at") to c.getString("say") } } }
    handler.post {
      silence()
      val now = System.currentTimeMillis()
      if (beeps.isNotEmpty()) ensureTrack()
      for (at in beeps) {
        val lead = at - LEAD_MS - now
        if (lead > 0) later(lead) { fire(0L) } else if (at > now) fire(-lead)
      }
      val spoken = cues.filter { it.first >= now }
      if (spoken.isNotEmpty()) appContext?.let(Voice::prepare)
      for ((at, text) in spoken) later(at - now) {
        // How late, never the words: they are the user's own.
        Log.i(TAG, "cue said=${Voice.say(text)} late=${System.currentTimeMillis() - at}ms")
      }
      val last = maxOf(beeps.maxOrNull() ?: 0L, spoken.maxOfOrNull { it.first } ?: 0L)
      if (last > now) stayAwake(last - now + TAIL_MS)
    }
  }

  /** Disarm and stop any alert in progress. */
  @JS
  fun cancel() {
    handler.post { silence() }
  }

  /** Whether there is a voice to say words with: "ready", "none" (no English voice on the phone), or "starting" while it is asked. */
  @JS
  fun voice(): String {
    capture()
    val asked = Voice.status
    handler.post { appContext?.let(Voice::prepare) }
    return asked
  }

  /** Says a line now (to hear how a timer will sound). */
  @JS
  fun say(text: String) {
    capture()
    handler.post { Voice.say(text) }
  }

  private fun later(ms: Long, run: () -> Unit) {
    val r = Runnable(run)
    pending += r
    handler.postAtTime(r, SystemClock.uptimeMillis() + ms)
  }

  /** Released by itself after [ms], also if nothing here ever runs again. */
  private fun stayAwake(ms: Long) {
    val c = appContext ?: return
    val lock = wakeLock ?: (c.getSystemService(Context.POWER_SERVICE) as PowerManager)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "swole:timer")
      .apply { setReferenceCounted(false) }
      .also { wakeLock = it }
    lock.acquire(ms)
  }

  private fun fire(offsetMs: Long) {
    val t = ensureTrack() ?: return
    t.stop() // static mode: head back to 0, and the track is stopped so the head can be moved
    t.playbackHeadPosition = (offsetMs * SAMPLE_RATE / 1000).toInt().coerceIn(0, frames)
    t.play()
    vibrate(offsetMs)
  }

  private fun silence() {
    pending.forEach(handler::removeCallbacks)
    pending.clear()
    wakeLock?.let { if (it.isHeld) it.release() }
    Voice.hush()
    track?.let { if (it.playState == AudioTrack.PLAYSTATE_PLAYING) it.pause() }
    vibrator()?.cancel()
  }

  private fun ensureTrack(): AudioTrack? {
    track?.let { return it }
    val pcm = readPcm(appContext ?: return null) ?: return null
    val builder = AudioTrack.Builder()
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
      )
      .setAudioFormat(
        AudioFormat.Builder()
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .setSampleRate(SAMPLE_RATE)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
          .build()
      )
      .setTransferMode(AudioTrack.MODE_STATIC)
      .setBufferSizeInBytes(pcm.size)
    builder.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
    val t = builder.build()
    t.write(pcm, 0, pcm.size)
    frames = pcm.size / 2
    track = t
    return t
  }

  /** The `data` chunk of the bundled 16-bit mono WAV. */
  private fun readPcm(context: Context): ByteArray? {
    val bytes = context.resources.openRawResource(R.raw.workout_alert_end).use { it.readBytes() }
    var i = 12 // after "RIFF" <size> "WAVE"
    while (i + 8 <= bytes.size) {
      val id = String(bytes, i, 4, Charsets.US_ASCII)
      val size = (bytes[i + 4].toInt() and 0xff) or ((bytes[i + 5].toInt() and 0xff) shl 8) or
        ((bytes[i + 6].toInt() and 0xff) shl 16) or ((bytes[i + 7].toInt() and 0xff) shl 24)
      if (id == "data") return bytes.copyOfRange(i + 8, minOf(bytes.size, i + 8 + size))
      i += 8 + size + (size and 1)
    }
    return null
  }

  private fun vibrator(): Vibrator? {
    val c = appContext ?: return null
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      (c.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
    } else {
      @Suppress("DEPRECATION")
      c.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
    }
  }

  /** Buzzes at 0, 1, 2 s (short) and 3 s (long), skipping those before [offsetMs]. */
  private fun vibrate(offsetMs: Long) {
    val timings = mutableListOf<Long>()
    var t = offsetMs
    for ((at, ms) in BUZZES) {
      if (at < offsetMs) continue
      timings += at - t // off
      timings += ms // on
      t = at + ms
    }
    if (timings.isEmpty()) return
    val v = vibrator() ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      v.vibrate(
        VibrationEffect.createWaveform(timings.toLongArray(), -1),
        VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM)
      )
    } else {
      // Android 8 to 12 (minSdk 26): this vibrate(effect, VibrationAttributes) overload is API 33+. A platform branch.
      @Suppress("DEPRECATION")
      v.vibrate(
        VibrationEffect.createWaveform(timings.toLongArray(), -1),
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
      )
    }
  }

  companion object {
    private const val TAG = "WorkoutAlert"
    private const val LEAD_MS = 3000L
    /** Awake this long after the last moment: the long tone, or the last line. */
    private const val TAIL_MS = 6000L
    private const val SAMPLE_RATE = 48000
    private val BUZZES = listOf(0L to 150L, 1000L to 150L, 2000L to 150L, 3000L to 900L)
  }
}
