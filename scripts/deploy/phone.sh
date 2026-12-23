#!/usr/bin/env bash
# The whole first deploy (database, API, app build) from Google Cloud Shell on a phone, with the repo
# private and GitHub Actions unavailable. docs/ci-cd.md "First deploy from a phone" has the one line
# to paste. Safe to run again: what is done is skipped (phone.mjs).
set -euo pipefail
cd "$(dirname "$0")/../.."

# Inside tmux the run goes on when the phone's browser drops the connection; running this again joins it.
if [ -z "${TMUX:-}" ]; then exec tmux new-session -A -s swole "bash scripts/deploy/phone.sh; echo; read -rp 'Press Enter to close this window.'"; fi

major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
want=$(cat .nvmrc)
if [ "$(major)" != "$want" ]; then
  for d in "${NVM_DIR:-}" /usr/local/nvm "$HOME/.nvm"; do if [ -s "$d/nvm.sh" ]; then NVM_DIR=$d; break; fi; done
  if [ ! -s "${NVM_DIR:-}/nvm.sh" ]; then echo "This needs Node $want and nvm isn't on this machine. Nothing was changed."; exit 1; fi
  export NVM_DIR
  set +u
  # --no-use: sourcing it here would otherwise fail on a .nvmrc version that isn't installed yet.
  . "$NVM_DIR/nvm.sh" --no-use
  nvm install "$want"
  set -u
fi

docker info >/dev/null 2>&1 || { echo "Docker isn't running here, and the database backup needs it. Nothing was changed."; exit 1; }

# $HOME is 5 GB and kept between sessions; npm's cache goes to the machine's own disk, which isn't kept.
export npm_config_cache=/tmp/swole-npm-cache
done_file=node_modules/.phone-installed
commit=$(git rev-parse HEAD)
if [ "$(cat "$done_file" 2>/dev/null || true)" != "$commit" ]; then
  free_mb=$(df -Pm . | awk 'NR==2 {print $4}')
  if [ ! -d node_modules ] && [ "$free_mb" -lt 2000 ]; then echo "Only ${free_mb} MB is free in your home folder; the install needs 2000. Nothing was changed."; exit 1; fi
  npm ci --no-audit --no-fund
  echo "$commit" > "$done_file"
fi

exec node scripts/deploy/phone.mjs
