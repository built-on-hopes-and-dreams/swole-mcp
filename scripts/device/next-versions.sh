#!/usr/bin/env bash
# The versions of Swole that come after this one, for the updates round (scripts/device/updates.mjs), into $1:
#   next   this app with one more entry in What's new
#   later  one more again, that speaks the next sync protocol, and `server.js`, the API that speaks it
# Changes the sources while it builds and puts them back.
set -euo pipefail
out="$1"
news=apps/mobile/src/features/updates/whatsNew.json
sync=packages/shared/src/sync.ts
trap 'git checkout -- "$news" "$sync"' EXIT
add() { node -e '
  const fs = require("node:fs"); const [file, item] = process.argv.slice(1); const all = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, JSON.stringify([{ id: all[0].id + 1, date: "2027-01-05", items: [item] }, ...all]));' "$news" "$1"; }
export_app() { (cd apps/mobile && npx expo export --platform android --output-dir "$out/$1" > "$out/$1.log" 2>&1) || { tail -40 "$out/$1.log"; exit 1; }; }
mkdir -p "$out"
add 'Rest timers can be paused'
export_app next
add 'Templates can be put in folders'
sed -i -E 's/^(export const SYNC_PROTOCOL = )([0-9]+);$/echo "\1$((\2+1));"/e' "$sync"
git diff --quiet -- "$sync" && { echo 'the protocol did not change' >&2; exit 1; }
export_app later
(cd apps/api && npm run build > /dev/null && cp dist/server.js "$out/server.js" && cp dist/server.js.map "$out/server.js.map")
git checkout -- "$sync"
(cd apps/api && npm run build > /dev/null)
