#!/usr/bin/env python3
"""Run all food-composition extractors and write coverage report."""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

# Allow `python extract/run_all.py` from food-research/
sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import DICT_KEYS, REPORTS, SOURCES, VITAMIN_KEYS, MINERAL_KEYS, coverage_for_foods
from extract_afcd import extract_afcd
from extract_bls import extract_bls
from extract_ciqual import extract_ciqual
from extract_cnf import extract_cnf
from extract_cofid import extract_cofid
from extract_swiss import extract_swiss
from extract_usda import extract_foundation, extract_sr_legacy


EXTRACTORS = [
    ("usda-foundation", extract_foundation),
    ("usda-sr-legacy", extract_sr_legacy),
    ("cnf-2026", extract_cnf),
    ("bls-4.0", extract_bls),
    ("swiss-7.1", extract_swiss),
    ("ciqual-2025", extract_ciqual),
    ("afcd-r3", extract_afcd),
    ("cofid-2021", extract_cofid),
]


def main() -> None:
    report = {
        "schemaVersion": 1,
        "dictionaryKeyCount": len(DICT_KEYS),
        "vitaminKeys": VITAMIN_KEYS,
        "mineralKeys": MINERAL_KEYS,
        "sources": {},
        "macroOnlySources": [],
        "notes": [],
    }

    for source_id, fn in EXTRACTORS:
        print(f"[extract] {source_id} …", flush=True)
        t0 = time.time()
        path = fn()
        elapsed = time.time() - t0
        data = json.loads(path.read_text())
        cov = coverage_for_foods(data["foods"])
        report["sources"][source_id] = {
            **cov,
            "outputPath": str(path.relative_to(path.parents[1])),
            "license": SOURCES[source_id]["license"],
            "elapsedSeconds": round(elapsed, 2),
        }
        print(
            f"  foods={cov['foodCount']} absent={len(cov['keysAbsent'])} "
            f"vit%={cov['pctFoodsWithAnyVitamin']} min%={cov['pctFoodsWithAnyMineral']} "
            f"({elapsed:.1f}s)",
            flush=True,
        )
        if cov["pctFoodsWithAnyVitamin"] == 0 and cov["pctFoodsWithAnyMineral"] == 0:
            report["macroOnlySources"].append(source_id)
            report["notes"].append(
                f"{source_id}: no vitamin/mineral dictionary keys populated — unexpected for this source."
            )
        elif cov["keysAbsent"]:
            report["notes"].append(
                f"{source_id}: missing dictionary keys: {', '.join(cov['keysAbsent'])}"
            )

    REPORTS.mkdir(parents=True, exist_ok=True)
    out = REPORTS / "coverage.json"
    out.write_text(json.dumps(report, indent=2) + "\n")
    print(f"[report] {out}", flush=True)
    if report["macroOnlySources"]:
        print("WARNING: macro-only sources:", ", ".join(report["macroOnlySources"]), flush=True)


if __name__ == "__main__":
    main()
