package com.swolemcp.keypadfield

import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.View
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

/**
 * The app keypad's native side (ADR 0016): the field view, and the three things the JS pad does to
 * whichever field is focused. Each is posted to the main thread, so they run in the order the JS
 * called them, after any focus change (`focus` on a field ref) called before them.
 */
class KeypadFieldModule : Module() {
  private val main = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("KeypadField")

    /** A key from the pad: "0".."9", "extra", "back", "clear", "up", "down". */
    Function("press") { key: String ->
      main.post { KeypadEditText.pressFocused(key) }
    }

    /** End editing (Done, the back button, the pad closing). */
    Function("blurFocused") {
      main.post { KeypadEditText.blurFocused() }
    }

    /** A tap ended at (x, y): React Native page coordinates (dp from the app's root view). */
    Function("tapAt") { x: Double, y: Double ->
      main.post {
        val root = appContext.currentActivity?.findViewById<View>(android.R.id.content) ?: return@post
        val at = IntArray(2)
        root.getLocationOnScreen(at)
        val density = root.resources.displayMetrics.density
        KeypadEditText.tapAt(at[0] + (x * density).roundToInt(), at[1] + (y * density).roundToInt())
      }
    }

    View(KeypadFieldView::class) {
      Events("onChangeText", "onFocusChange")

      Prop("value") { view: KeypadFieldView, value: String? -> view.edit.setValue(value) }
      Prop("placeholder") { view: KeypadFieldView, value: String? -> view.edit.hint = value }
      Prop("label") { view: KeypadFieldView, value: String? -> view.edit.contentDescription = value }
      Prop("extra") { view: KeypadFieldView, value: String? -> view.edit.setExtra(value) }
      Prop("step") { view: KeypadFieldView, value: Double -> view.edit.setStep(value) }
      Prop("locked") { view: KeypadFieldView, value: Boolean -> view.edit.setLocked(value) }
      Prop("disabled") { view: KeypadFieldView, value: Boolean -> view.edit.setDisabled(value) }
      Prop("textColor") { view: KeypadFieldView, value: Int -> view.edit.setTextColor(value) }
      Prop("placeholderColor") { view: KeypadFieldView, value: Int -> view.edit.setHintTextColor(value) }
      Prop("fontSize") { view: KeypadFieldView, value: Float -> view.edit.setTextSize(TypedValue.COMPLEX_UNIT_SP, value) }
      Prop("fillColor") { view: KeypadFieldView, value: Int -> view.fillColor = value }
      Prop("accentColor") { view: KeypadFieldView, value: Int -> view.accentColor = value }
      Prop("radius") { view: KeypadFieldView, value: Float -> view.radius = value }
      Prop("borderWidth") { view: KeypadFieldView, value: Float -> view.borderWidth = value }
      Prop("fontFamily") { view: KeypadFieldView, value: String? -> view.fontFamily = value }
      Prop("fontWeight") { view: KeypadFieldView, value: Int -> view.fontWeight = value }

      OnViewDidUpdateProps { view: KeypadFieldView -> view.applyLook() }

      AsyncFunction("focus") { view: KeypadFieldView -> view.edit.focusField() }
      AsyncFunction("blur") { view: KeypadFieldView -> view.edit.blurField() }
    }
  }
}
