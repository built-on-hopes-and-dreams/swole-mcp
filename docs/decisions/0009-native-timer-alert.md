# 0009 — Timer alert is native (AudioTrack + Handler), not expo-audio

**Date:** 2026-12-13 · **Status:** accepted

## Context
A countdown ends with "beep · beep · beep · BEEEEP" plus matching vibration over the last 3 s. It must
land on 0:00 exactly, play on top of Spotify (no pause/duck), and not depend on the notification
volume. expo-audio (ExoPlayer) is a streaming media player: it has to prepare before it plays, so the
start time is late. JS timers drift whenever the JS thread is busy.

## Decision
- Local Expo module `apps/mobile/modules/workout-alert` (Kotlin, Expo modules v2 API). JS only calls
  `arm(endsAtMs)` / `cancel()`.
- Sound: one pre-recorded clip (`res/raw/workout_alert_end.wav`, 48 kHz mono PCM: beeps at 0/1/2 s,
  long tone at 3 s), preloaded into a `MODE_STATIC` `AudioTrack` (low-latency performance mode).
  Started from memory, with no decode or prepare step. Armed late, the playback head moves in by
  the missing time, so the long tone still lands on 0:00.
- Timing: main-looper `Handler.postAtTime` at `endsAt − 3 s`, independent of the JS thread.
- Mixing: no audio focus request, so other apps keep playing. `USAGE_MEDIA`: follows media volume.
- Vibration: `VibrationEffect.createWaveform`, with alarm usage (`VibrationAttributes.USAGE_ALARM`).
  The Vibrator docs require that usage when the app is not in front.
- `SoundPool` was rejected: it cannot start a clip part-way in.

## Consequences
- Needs a native rebuild when it changes. iOS has no Swift side yet (`WorkoutAlert` is null there, so
  there is no alert).
- Plays only while the process lives. An alert while the app is killed needs a notification
  (planned).
