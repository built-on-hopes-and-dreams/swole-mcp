#!/usr/bin/env bash
# One round of the phone check on the connected emulator (.github/workflows/device.yml): `screens`, `training`, `settings`, `away`, `everyday` (updated from build 11), `everyday-12`, `updates`, `install`, `media`, or `sizes-` and one of the settings in sizes.mjs.
out="$RUNNER_TEMP/device"
# A screen of the same dp with half the pixels each way, for what has a workout running or finishes one. A sheet blurs the running workout behind it, and that
# is drawn anew each second. In software, on the slower of GitHub's machines, one such drawing at full size takes longer than the second:
# the phone never catches up, and reading its screen once took up to three minutes instead of one second.
# The same goes for a sheet that stands over the keyboard while the workout's clock ticks.
small() {
  adb shell wm size 540x1200
  adb shell wm density 210
}
full() {
  adb shell wm size reset
  adb shell wm density reset
}
case "$1" in
  import) node scripts/device/import-look.mjs "$out/import" ;;
  away) node scripts/device/away.mjs "$out/away" ;;
  everyday | everyday-12)
    small
    # On the phone the update left: what an earlier version had, carried over, then a month of the server's.
    [ "$1" = everyday-12 ] && export FROM=12
    node scripts/device/update.mjs "$out/update" || exit 1
    node scripts/device/everyday.mjs "$out/everyday"
    ;;
  updates)
    small
    node scripts/device/updates.mjs "$out/updates" "$NEXT"
    ;;
  install) node scripts/device/install.mjs "$out/install" app-2.apk ;;
  sizes-*) node --conditions=@swole/source --import tsx scripts/device/long-day.mjs && node scripts/device/sizes.mjs "$out/sizes" "${1#sizes-}" ;;
  media) node --conditions=@swole/source --import tsx scripts/device/media.mjs "$out/media" ;;
  settings)
    # A page that stopped answering would fail everything after it.
    node scripts/device/back.mjs "$out/back" || exit 1
    failed=0
    small
    node scripts/device/advance.mjs "$out/advance" || failed=1
    full
    node --conditions=@swole/source --import tsx scripts/device/requests.mjs "$out/requests" || failed=1
    node scripts/device/prs.mjs "$out/prs" || failed=1
    node scripts/device/routine-page.mjs "$out/routine-page" || failed=1
    node --conditions=@swole/source --import tsx scripts/device/post.mjs "$out/post" || failed=1
    node --conditions=@swole/source --import tsx scripts/device/invite.mjs "$out/invite" || failed=1
    # Last: it leaves the phone signed in as a newcomer.
    node scripts/device/settings.mjs "$out/settings" || failed=1
    exit $failed
    ;;
  training)
    small
    node scripts/device/training.mjs "$out/training"
    ;;
  screens)
    # Each part runs even when one before it failed, so one run shows everything.
    failed=0
    node scripts/device/front.mjs "$out/front" || failed=1
    node scripts/device/drive.mjs "$out" || failed=1
    node scripts/device/calendar.mjs "$out/calendar" || failed=1
    node scripts/device/tab-pill.mjs "$out/tab-pill" || failed=1
    node --conditions=@swole/source --import tsx scripts/device/long-day.mjs && node scripts/device/tabs.mjs "$out/tabs" || failed=1
    # After the long day: food is logged only once the lifter has agreed to the notice, which that day does.
    node scripts/device/log-food.mjs "$out/log-food" || failed=1
    exit $failed
    ;;
  *) echo "no round called $1" >&2; exit 1 ;;
esac
