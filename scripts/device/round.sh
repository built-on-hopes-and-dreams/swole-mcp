#!/usr/bin/env bash
# One round of the phone check on the connected emulator (.github/workflows/device.yml): `screens`, `training`, `settings`, `away`, `everyday` (updated from build 11), `everyday-12`, `updates`, `install` or `media`.
out="$RUNNER_TEMP/device"
case "$1" in
  import) node scripts/device/import-look.mjs "$out/import" ;;
  away) node scripts/device/away.mjs "$out/away" ;;
  everyday | everyday-12)
    # On the phone the update left: what an earlier version had, carried over, then a month of the server's.
    [ "$1" = everyday-12 ] && export FROM=12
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
  # Alone: the emulator reads a screen where a timer runs so slowly that it takes most of an hour.
  training) node scripts/device/training.mjs "$out/training" ;;
  screens)
    # Each part runs even when one before it failed, so one run shows everything.
    failed=0
    node scripts/device/front.mjs "$out/front" || failed=1
    node scripts/device/drive.mjs "$out" || failed=1
    exit $failed
    ;;
  *) echo "no round called $1" >&2; exit 1 ;;
esac
