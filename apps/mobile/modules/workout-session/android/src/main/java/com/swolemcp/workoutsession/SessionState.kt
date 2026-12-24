package com.swolemcp.workoutsession

/**
 * What the workout notification shows, set from JS. One workout at a time, so one object: the
 * module writes it, the service reads it (same process, main thread only).
 */
data class SessionState(
  val title: String,
  /** Shown under the title while not resting, e.g. "6 of 18 sets". */
  val text: String,
  /** Epoch ms the workout started: the elapsed chronometer counts from it. */
  val startedAtMs: Long,
  /** Epoch ms the rest ends; 0 = not resting. */
  val restEndsAtMs: Long,
  val restTotalMs: Long,
  /** Under the title while resting, e.g. "Rest · Bench press". */
  val restText: String,
  /** The alert when it ends: its title ("Rest over") and body ("Next: Bench press, set 3"). */
  val restDoneTitle: String,
  val restDoneText: String,
  /** Where a tap goes (swole://notification/active-workout). */
  val link: String,
  /** Accent color (ARGB), or null for the system's. */
  val color: Int?,
) {
  fun resting(now: Long) = restEndsAtMs > now
}
