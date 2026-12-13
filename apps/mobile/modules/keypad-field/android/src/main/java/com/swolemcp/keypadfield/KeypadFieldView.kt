package com.swolemcp.keypadfield

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import com.facebook.react.common.assets.ReactFontManager
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/** The React Native view around one [KeypadEditText]: props in, text and focus events out. */
@SuppressLint("ViewConstructor")
class KeypadFieldView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onChangeText by EventDispatcher()
  private val onFocusChange by EventDispatcher()

  val edit = KeypadEditText(context).also {
    it.layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    addView(it)
  }

  var fillColor = Color.TRANSPARENT
  var accentColor = Color.BLACK
  var radius = 6f
  var borderWidth = 1.5f
  var fontFamily: String? = null
  var fontWeight = 400

  init {
    edit.setListener(object : KeypadEditText.Listener {
      override fun onText(text: String) {
        onChangeText(mapOf("text" to text))
      }

      override fun onFocus(focused: Boolean) {
        onFocusChange(mapOf("focused" to focused))
      }
    })
  }

  /** After a props update: border, fill and font, built once for all props that changed. */
  fun applyLook() {
    edit.setLook(fillColor, accentColor, radius, borderWidth)
    val family = fontFamily
    edit.typeface =
      if (family.isNullOrEmpty()) {
        Typeface.defaultFromStyle(if (fontWeight >= 600) Typeface.BOLD else Typeface.NORMAL)
      } else {
        ReactFontManager.getInstance().getTypeface(family, fontWeight, false, context.assets)
      }
  }
}
