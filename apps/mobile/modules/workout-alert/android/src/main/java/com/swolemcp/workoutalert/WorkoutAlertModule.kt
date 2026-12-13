package com.swolemcp.workoutalert

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.react.androidContext

/**
 * End-of-countdown alert: "beep · beep · beep · BEEEEP" + "brr · brr · brr · BRRRR", timed natively.
 *
 * - Sound: one pre-recorded clip (res/raw/workout_alert_end.wav: beeps at 0/1/2 s, long tone at
 *   3 s, 48 kHz mono PCM) preloaded into a MODE_STATIC AudioTrack, so play() starts from memory
 *   with no decode/prepare step. Started late (< 3 s left), the playback head is moved in by the
 *   missing time so the long tone still lands on 0:00.
 * - Timing: a main-looper Handler posted at an uptime deadline, so a busy JS thread cannot delay it.
 * - Mixing: no audio focus is requested, so Spotify etc. keep playing underneath (USAGE_MEDIA:
 *   follows media volume, not the notification/ringer volume).
 * - Vibration: alarm usage, which the Vibrator docs require for an app that is not in front.
 */
@ExpoModule("WorkoutAlert")
class WorkoutAlertModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private var track: AudioTrack? = null
  private var frames = 0
  private val fireOnTime = Runnable { fire(0L) }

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

  /** Arm (or re-arm, e.g. after +/- seconds) the alert for a countdown ending at [endsAtMs] (epoch ms). */
  @JS
  fun arm(endsAtMs: Double) {
    capture()
    handler.post {
      silence()
      ensureTrack()
      val now = System.currentTimeMillis()
      val lead = endsAtMs.toLong() - LEAD_MS - now
      if (lead > 0) handler.postAtTime(fireOnTime, SystemClock.uptimeMillis() + lead)
      else if (endsAtMs.toLong() > now) fire(-lead)
    }
  }

  /** Disarm and stop any alert in progress. */
  @JS
  fun cancel() {
    handler.post { silence() }
  }

  private fun fire(offsetMs: Long) {
    val t = ensureTrack() ?: return
    t.stop() // static mode: head back to 0, and the track is stopped so the head can be moved
    t.playbackHeadPosition = (offsetMs * SAMPLE_RATE / 1000).toInt().coerceIn(0, frames)
    t.play()
    vibrate(offsetMs)
  }

  private fun silence() {
    handler.removeCallbacks(fireOnTime)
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
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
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
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      @Suppress("DEPRECATION")
      v.vibrate(
        VibrationEffect.createWaveform(timings.toLongArray(), -1),
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
      )
    } else {
      @Suppress("DEPRECATION")
      v.vibrate(timings.toLongArray(), -1)
    }
  }

  companion object {
    private const val LEAD_MS = 3000L
    private const val SAMPLE_RATE = 48000
    private val BUZZES = listOf(0L to 150L, 1000L to 150L, 2000L to 150L, 3000L to 900L)
  }
}
