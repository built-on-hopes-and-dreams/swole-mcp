#!/usr/bin/env bash
# One round of the phone check on the connected emulator (.github/workflows/device.yml): `screens`, `settings`, `away`, `everyday` (updated from build 11), `everyday-12`, `updates`, `install` or `media`.
out="$RUNNER_TEMP/device"
case "$1" in
  away) node scripts/device/away.mjs "$out/away" ;;
  everyday | everyday-12 | everyday-12-plain)
    ( while true; do echo "@@HOST $(date -u +%T)"; top -b -n1 -w 160 | sed -n '1,4p;7,16p'; echo "@@PHONE"; timeout 20 adb shell top -b -n1 -H -q -m 14 -o PID,TID,%CPU,CMDLINE,CMD; sleep 12; done ) 2>&1 &
    export ONLY='an exercise,a timer,a template,a routine'
    # On the phone the update left: what an earlier version had, carried over, then a month of the server's.
    [ "$1" != everyday ] && export FROM=12
    node scripts/device/update.mjs "$out/update" || exit 1
    node scripts/device/everyday.mjs "$out/everyday"
    ;;
  updates) node scripts/device/updates.mjs "$out/updates" "$NEXT" ;;
  install) node scripts/device/install.mjs "$out/install" app-2.apk ;;
  media) node --conditions=@swole/source --import tsx scripts/device/media.mjs "$out/media" ;;
  settings)
    # A page that stopped answering would fail everything after it.
    node scripts/device/back.mjs "$out/back" || exit 1
    failed=0
    node scripts/device/advance.mjs "$out/advance" || failed=1
    node scripts/device/settings.mjs "$out/settings" || failed=1
    exit $failed
    ;;
  screens)
    # Each part runs even when one before it failed, so one run shows everything.
    failed=0
    node scripts/device/front.mjs "$out/front" || failed=1
    node scripts/device/training.mjs "$out/training" || failed=1
    node scripts/device/drive.mjs "$out" || failed=1
    exit $failed
    ;;
  *) echo "no round called $1" >&2; exit 1 ;;
esac
