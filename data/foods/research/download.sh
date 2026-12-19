#!/usr/bin/env bash
# Deterministic download of food-composition source archives into raw/.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
export FOOD_RESEARCH_ROOT="$ROOT"
python3 "$ROOT/download.py" "$@"
