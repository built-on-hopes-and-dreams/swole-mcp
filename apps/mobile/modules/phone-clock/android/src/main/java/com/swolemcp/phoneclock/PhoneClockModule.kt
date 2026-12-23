package com.swolemcp.phoneclock

import android.text.format.DateFormat
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The phone's 12- or 24-hour setting (Settings, Date and time), which the app's times and time wheels follow. */
class PhoneClockModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PhoneClock")

    Function("is24Hour") {
      val context = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "The app is not ready", null)
      DateFormat.is24HourFormat(context)
    }
  }
}
