# Food composition research

Deterministic pipeline to download national food-composition tables and emit
normalized per-source JSON for a future Lifestyle diet-logging feature.

## Layout

- `sources.json` — pinned URLs, versions, licenses, citations
- `nutrient-dictionary.json` — shared nutrient keys + units
- `download.sh` / `download.py` — fetch into `raw/` (gitignored)
- `extract/` — mappers + extractors
- `out/foods-{sourceId}.json` — normalized catalogs
- `reports/coverage.json` — which dictionary keys each source populates

## Re-run

```bash
cd scripts/food-research
uv venv .venv
uv pip install -p .venv/bin/python -r requirements.txt
./download.sh --pin-sha   # first run: download + write sha256 into sources.json
./download.sh             # later: verify checksums, skip if unchanged
.venv/bin/python extract/run_all.py
```

No app / API integration in this folder.
