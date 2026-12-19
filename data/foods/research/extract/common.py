"""Shared helpers for food-composition extractors."""

from __future__ import annotations

import json
import math
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "raw"
OUT = ROOT / "out"
REPORTS = ROOT / "reports"
MAPS = Path(__file__).resolve().parent / "maps"

SOURCES = json.loads((ROOT / "sources.json").read_text())["sources"]
DICTIONARY = json.loads((ROOT / "nutrient-dictionary.json").read_text())["nutrients"]
DICT_KEYS = list(DICTIONARY.keys())
VITAMIN_KEYS = [k for k, v in DICTIONARY.items() if v["group"] == "vitamin"]
MINERAL_KEYS = [k for k, v in DICTIONARY.items() if v["group"] == "mineral"]


def attribution_for(source_id: str) -> dict[str, str]:
    meta = SOURCES[source_id]
    return {
        "sourceId": meta["sourceId"],
        "publisher": meta["publisher"],
        "citation": meta["citation"],
        "license": meta["license"],
        "licenseUrl": meta["licenseUrl"],
        "version": meta["version"],
        "homepage": meta["homepage"],
    }


def food_id(source_slug: str, source_food_id: str) -> str:
    return f"{source_slug}:{source_food_id}"


def parse_number(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
            return None
        return float(value)
    text = str(value).strip()
    if not text or text in {"-", "—", "–", "NA", "N/A", "n.d.", "nd", "Tr", "tr", "trace", "TRACE", "<", "nil", "Nil", "NULL"}:
        return None
    # CoFID / EU use letters for missing: N, Tr, etc.
    if re.fullmatch(r"[A-Za-z]+", text):
        return None
    text = text.replace(",", ".").replace("\u00a0", "").replace(" ", "")
    # inequalities like <0.1 → treat as unknown (do not invent)
    if text.startswith("<") or text.startswith(">"):
        return None
    try:
        num = float(text)
    except ValueError:
        return None
    if math.isnan(num) or math.isinf(num):
        return None
    return num


def scale(value: float | None, factor: float) -> float | None:
    if value is None:
        return None
    return value * factor


def put_nutrient(
    bag: dict[str, dict[str, float | str]],
    key: str,
    value: float | None,
    *,
    prefer_existing: bool = True,
) -> None:
    if value is None:
        return
    if key not in DICTIONARY:
        raise KeyError(f"unknown nutrient key {key}")
    if prefer_existing and key in bag:
        return
    unit = DICTIONARY[key]["unit"]
    bag[key] = {"value": float(value), "unit": unit}


def load_map(source_id: str) -> dict[str, Any]:
    return json.loads((MAPS / f"{source_id}.json").read_text())


def write_envelope(source_id: str, foods: list[dict[str, Any]]) -> Path:
    OUT.mkdir(parents=True, exist_ok=True)
    foods_sorted = sorted(foods, key=lambda f: f["id"])
    envelope = {
        "schemaVersion": 1,
        "sourceId": source_id,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "foodCount": len(foods_sorted),
        "foods": foods_sorted,
    }
    path = OUT / f"foods-{source_id}.json"
    path.write_text(json.dumps(envelope, ensure_ascii=False, separators=(",", ":")) + "\n")
    return path


def coverage_for_foods(foods: list[dict[str, Any]]) -> dict[str, Any]:
    present: dict[str, int] = {k: 0 for k in DICT_KEYS}
    with_vit = 0
    with_min = 0
    for food in foods:
        nuts = food.get("nutrientsPer100g") or {}
        for key in nuts:
            if key in present:
                present[key] += 1
        if any(k in nuts for k in VITAMIN_KEYS):
            with_vit += 1
        if any(k in nuts for k in MINERAL_KEYS):
            with_min += 1
    n = len(foods) or 1
    keys_present = sorted(k for k, c in present.items() if c > 0)
    keys_absent = sorted(k for k, c in present.items() if c == 0)
    return {
        "foodCount": len(foods),
        "keysPresent": keys_present,
        "keysAbsent": keys_absent,
        "keyFoodCounts": present,
        "pctFoodsWithAnyVitamin": round(100.0 * with_vit / n, 2),
        "pctFoodsWithAnyMineral": round(100.0 * with_min / n, 2),
    }
