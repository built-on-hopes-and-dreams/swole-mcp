package com.swolemcp.videoprep

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.InAppMp4Muxer
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Why a video could not be read or written; `code` is what JavaScript reads. */
internal class VideoPrepException(code: String, message: String, cause: Throwable? = null) : CodedException(code, message, cause)

class ShrinkOptions : Record {
  @Field val startMs: Long = 0
  @Field val endMs: Long = 0
  @Field val shortSide: Int = 720
  @Field val bitrate: Int = 2_500_000
}

/**
 * Makes a phone's video small enough to upload, with Media3 Transformer (Android's own editor on the hardware encoder):
 * cut to a stretch, no larger than `shortSide`, H.264 and AAC, which every phone plays (ADR 0088). It is always encoded
 * anew, and the file is written without the metadata the camera put in, where it was filmed among it.
 */
@OptIn(UnstableApi::class)
class VideoPrepModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  /** The one being made, and how to end it. Only touched on the main thread. */
  private var running: (() -> Unit)? = null
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("VideoPrep")

    AsyncFunction("info") { uri: String -> read(uri) { sizeOf(it) } }

    AsyncFunction("frame") { uri: String, atMs: Long, longSide: Int, quality: Double, to: String ->
      read(uri) { video ->
        val at = atMs * 1000
        val frame = video.getFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC) ?: throw VideoPrepException("ERR_VIDEO", "No picture in the video")
        val scale = min(1.0, longSide.toDouble() / max(frame.width, frame.height))
        val small = Bitmap.createScaledBitmap(frame, max(1, (frame.width * scale).roundToInt()), max(1, (frame.height * scale).roundToInt()), true)
        file(to).outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, (quality * 100).roundToInt(), it) }
        mapOf("width" to small.width, "height" to small.height)
      }
    }

    AsyncFunction("shrink") { uri: String, to: String, options: ShrinkOptions, promise: Promise ->
      main.post { shrink(uri, to, options, promise) }
    }

    AsyncFunction("stop") {
      main.post { running?.invoke() }
      Unit
    }

    OnDestroy {
      main.post { running?.invoke() }
    }
  }

  private fun shrink(uri: String, to: String, o: ShrinkOptions, promise: Promise) {
    try {
      if (running != null) throw VideoPrepException("ERR_STOPPED", "Another video is being made smaller")
      val size = read(uri) { sizeOf(it) }
      val clip = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(o.startMs).setEndPositionMs(o.endMs).build()
      val effects = if (min(size["width"] as Int, size["height"] as Int) > o.shortSide) listOf<Effect>(Presentation.createForShortSide(o.shortSide)) else listOf()
      val item = EditedMediaItem.Builder(MediaItem.Builder().setUri(Uri.parse(uri)).setClippingConfiguration(clip).build())
        .setEffects(Effects(listOf(), effects))
        .build()
      val transformer = Transformer.Builder(context)
        .setVideoMimeType(MimeTypes.VIDEO_H264)
        .setAudioMimeType(MimeTypes.AUDIO_AAC)
        .setEncoderFactory(
          DefaultEncoderFactory.Builder(context)
            .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(o.bitrate).build())
            .build()
        )
        .setMuxerFactory(InAppMp4Muxer.Factory { entries -> entries.clear() })
        .addListener(object : Transformer.Listener {
          override fun onCompleted(composition: Composition, result: ExportResult) {
            running = null
            try {
              promise.resolve(read(to) { sizeOf(it) })
            } catch (e: CodedException) {
              promise.reject(e)
            }
          }

          override fun onError(composition: Composition, result: ExportResult, e: ExportException) {
            running = null
            file(to).delete()
            promise.reject(VideoPrepException("ERR_VIDEO", "The video could not be made smaller: ${e.errorCodeName}", e))
          }
        })
        .build()
      running = {
        running = null
        try {
          transformer.cancel()
        } catch (_: RuntimeException) {
          // Its codec failed while it was let go: it has ended all the same.
        }
        file(to).delete()
        promise.reject(VideoPrepException("ERR_STOPPED", "Told to stop"))
      }
      // A newer phone films in HDR: brought down to the colours H.264 and every screen show, or it would stay HEVC.
      val composition = Composition.Builder(EditedMediaItemSequence.Builder(item).build())
        .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
        .build()
      transformer.start(composition, file(to).path)
    } catch (e: CodedException) {
      promise.reject(e)
    } catch (e: Exception) {
      running = null
      promise.reject(VideoPrepException("ERR_VIDEO", "The video could not be read", e))
    }
  }

  private fun file(uri: String) = File(requireNotNull(Uri.parse(uri).path) { "Not a file: $uri" })

  private fun <T> read(uri: String, block: (MediaMetadataRetriever) -> T): T {
    val video = MediaMetadataRetriever()
    try {
      video.setDataSource(context, Uri.parse(uri))
      return block(video)
    } catch (e: CodedException) {
      throw e
    } catch (e: Exception) {
      throw VideoPrepException("ERR_VIDEO", "The video could not be read", e)
    } finally {
      video.release()
    }
  }

  /** As it is seen: a phone films sideways and says by how much to turn it. */
  private fun sizeOf(video: MediaMetadataRetriever): Map<String, Any> {
    val number = { key: Int -> video.extractMetadata(key)?.toIntOrNull() ?: throw VideoPrepException("ERR_VIDEO", "Not a video") }
    val w = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)
    val h = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
    val turned = (video.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0) % 180 != 0
    return mapOf("width" to if (turned) h else w, "height" to if (turned) w else h, "durationMs" to number(MediaMetadataRetriever.METADATA_KEY_DURATION))
  }
}
