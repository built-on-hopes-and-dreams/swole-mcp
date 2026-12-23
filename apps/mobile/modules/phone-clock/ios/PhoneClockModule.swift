import ExpoModulesCore

/** The phone's 12- or 24-hour setting, which the app's times and time wheels follow. */
public class PhoneClockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PhoneClock")

    // "j" asks for the hour as this phone shows it; an "a" (AM/PM) in the answer means a 12-hour clock.
    Function("is24Hour") { () -> Bool in
      let pattern = DateFormatter.dateFormat(fromTemplate: "j", options: 0, locale: Locale.current) ?? "HH"
      return !pattern.contains("a")
    }
  }
}
