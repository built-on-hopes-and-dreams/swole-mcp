package com.swolemcp.workoutalert

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

/**
 * Says a timer's words with the phone's own text-to-speech (ADR 0071). One for the whole process, on
 * the application context, so it outlives the screen and the JS that asked for it. Main thread only,
 * but [status].
 *
 * - Voice: English (the words are), and only one that is on the phone, so a gym with no signal
 *   changes nothing. With none, [status] says so and nothing is ever said.
 * - Music: asks for a short "may duck" focus around each line, so a player goes quieter and comes
 *   back by itself. Media usage, so it follows the media volume and the headphones, as the beeps do.
 */
internal object Voice {
  const val STARTING = "starting"
  const val READY = "ready"
  const val NONE = "none"

  @Volatile
  var status = STARTING
    private set

  private val handler = Handler(Looper.getMainLooper())
  private var tts: TextToSpeech? = null
  private var audio: AudioManager? = null
  private var line = 0

  private val attributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_MEDIA)
    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
    .build()
  private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
    .setAudioAttributes(attributes)
    .setOnAudioFocusChangeListener {}
    .build()

  /** Connects to the engine; the first line waits for nothing if this ran a second before it. */
  fun prepare(context: Context) {
    // An engine without a voice is asked again: one may have been installed since.
    if (tts != null && status != NONE) return
    release()
    status = STARTING
    audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    tts = TextToSpeech(context) { result -> handler.post { started(result) } }
  }

  private fun started(result: Int) {
    val engine = tts ?: return
    val voice = if (result == TextToSpeech.SUCCESS) offlineEnglish(engine) else null
    if (voice == null || engine.setVoice(voice) != TextToSpeech.SUCCESS) {
      status = NONE
      return
    }
    engine.setAudioAttributes(attributes)
    engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
      override fun onStart(id: String) {}
      override fun onDone(id: String) = ended(id)
      override fun onStop(id: String, interrupted: Boolean) = ended(id)
      override fun onError(id: String, code: Int) = ended(id)

      @Deprecated("The engine calls the one with a code")
      override fun onError(id: String) = ended(id)
    })
    status = READY
  }

  /** The user's own voice when it will do, else the best English one that is already on the phone. */
  private fun offlineEnglish(engine: TextToSpeech): android.speech.tts.Voice? {
    val usable = { v: android.speech.tts.Voice ->
      v.locale.language == Locale.ENGLISH.language && !v.isNetworkConnectionRequired &&
        !v.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
    }
    // Both are null when the engine has nothing to offer.
    val own = engine.defaultVoice
    if (own != null && usable(own)) return own
    val country = Locale.getDefault().country
    return engine.voices.orEmpty().filter(usable)
      .maxWithOrNull(compareBy({ it.locale.country == country }, { it.quality }, { -it.latency }, { it.name }))
  }

  /** Says [text] now, over whatever line is still being said. False when there is no voice to say it with. */
  fun say(text: String): Boolean {
    val engine = tts
    if (engine == null || status != READY) return false
    audio?.requestAudioFocus(focus)
    line++
    if (engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, line.toString()) == TextToSpeech.SUCCESS) return true
    // The engine went away (it was updated or stopped): the next prepare connects again.
    audio?.abandonAudioFocusRequest(focus)
    release()
    return false
  }

  /** Stops the line being said. */
  fun hush() {
    if (status == READY) tts?.stop()
    audio?.abandonAudioFocusRequest(focus)
  }

  /** Lets the music back up, unless a newer line has taken over. */
  private fun ended(id: String) {
    handler.post { if (id == line.toString()) audio?.abandonAudioFocusRequest(focus) }
  }

  private fun release() {
    tts?.shutdown()
    tts = null
    status = STARTING
  }
}
