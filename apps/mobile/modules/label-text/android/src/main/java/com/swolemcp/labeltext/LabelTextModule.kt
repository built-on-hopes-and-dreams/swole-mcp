package com.swolemcp.labeltext

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads the text of a nutrition label photo on the phone (lifestyle D-4, 2.5 Label) with ML Kit's
 * bundled Latin text recognizer. Returns every line with its box, in image pixels; the JS side puts
 * the lines back into the label's rows (labelRows) and the shared parser reads them. Nothing leaves
 * the phone, and the photo is the caller's to delete.
 */
class LabelTextModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LabelText")

    /** The lines of text in the image at [uri] (a file:// URI from the camera). */
    AsyncFunction("recognize") { uri: String, promise: Promise ->
      val context = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "The app is not ready", null)
      val image = try {
        InputImage.fromFilePath(context, Uri.parse(uri))
      } catch (e: Exception) {
        promise.reject(CodedException("ERR_IMAGE", "Couldn't open the photo: ${e.message}", e))
        return@AsyncFunction
      }
      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      recognizer.process(image)
        .addOnSuccessListener { result ->
          val lines = ArrayList<Map<String, Any>>()
          for (block in result.textBlocks) for (line in block.lines) {
            val box = line.boundingBox ?: continue
            lines.add(mapOf("text" to line.text, "left" to box.left, "top" to box.top, "right" to box.right, "bottom" to box.bottom))
          }
          recognizer.close()
          promise.resolve(lines)
        }
        .addOnFailureListener { e ->
          recognizer.close()
          promise.reject(CodedException("ERR_RECOGNIZE", "Couldn't read the label: ${e.message}", e))
        }
    }
  }
}
