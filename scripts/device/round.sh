#!/usr/bin/env bash
# One round of the phone check on the connected emulator (.github/workflows/device.yml): `screens`, `settings` or `away`.
out="$RUNNER_TEMP/device"
case "$1" in
  away)
    failed=0
    node scripts/device/away.mjs "$out/away" || failed=1
    node scripts/device/update.mjs "$out/update" || failed=1
    exit $failed
    ;;
  settings)
    failed=0
    node scripts/device/back.mjs "$out/back" || failed=1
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
