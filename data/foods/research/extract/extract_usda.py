"""Extract USDA Foundation and SR Legacy JSON into normalized foods."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from common import (
    RAW,
    attribution_for,
    food_id,
    load_map,
    parse_number,
    put_nutrient,
    write_envelope,
)


def _extract_usda(source_id: str, source_slug: str, json_path: Path, foods_key: str) -> list[dict[str, Any]]:
    mapping = load_map("usda")
    by_num = mapping["byNutrientNumber"]
    omega3_nums = set(mapping["omega3_sum_numbers"])
    omega6_nums = set(mapping["omega6_sum_numbers"])
    atwater_nums = set(mapping["energy_kcal_fallback_numbers"])
    data = json.loads(json_path.read_text())
    raw_foods = data[foods_key]
    attr = attribution_for(source_id)
    out: list[dict[str, Any]] = []

    for item in raw_foods:
        if item is None or item.get("fdcId") is None:
            continue
        fdc_id = str(item["fdcId"])
        nutrients: dict[str, dict[str, float | str]] = {}
        omega3 = 0.0
        omega3_hit = False
        omega6 = 0.0
        omega6_hit = False
        # Foundation Foods mostly publish energy only as Atwater factors
        # (958 specific, 957 general) instead of 208.
        atwater: dict[str, float] = {}

        for fn in item.get("foodNutrients") or []:
            nutrient = fn.get("nutrient") or {}
            number = str(nutrient.get("number") or "").strip()
            amount = parse_number(fn.get("amount"))
            if amount is None or not number:
                continue
            key = by_num.get(number)
            if key:
                # Prefer first mapping; for folate 435 before 417 via prefer_existing False on DFE only
                prefer = not (number == "435")
                put_nutrient(nutrients, key, amount, prefer_existing=prefer and key in nutrients)
            if number in atwater_nums:
                atwater[number] = amount
            if number in omega3_nums:
                omega3 += amount
                omega3_hit = True
            if number in omega6_nums:
                omega6 += amount
                omega6_hit = True

        if "energy_kcal" not in nutrients:
            for number in mapping["energy_kcal_fallback_numbers"]:
                if number in atwater:
                    put_nutrient(nutrients, "energy_kcal", atwater[number], prefer_existing=True)
                    break

        if omega3_hit:
            put_nutrient(nutrients, "omega3_g", omega3, prefer_existing=True)
        if omega6_hit:
            put_nutrient(nutrients, "omega6_g", omega6, prefer_existing=True)

        category = item.get("foodCategory") or {}
        cat_name = category.get("description") if isinstance(category, dict) else None
        food: dict[str, Any] = {
            "id": food_id(source_slug, fdc_id),
            "sourceId": source_id,
            "sourceFoodId": fdc_id,
            "names": {"en": item.get("description") or fdc_id},
            "nutrientsPer100g": nutrients,
            "attribution": attr,
        }
        if cat_name:
            food["category"] = {"name": cat_name}
        portions = item.get("foodPortions") or []
        measures = []
        for p in portions:
            grams = parse_number(p.get("gramWeight"))
            label = p.get("portionDescription") or p.get("modifier") or p.get("measureUnit", {}).get("name")
            if grams is not None and label:
                measures.append({"label": str(label), "grams": grams})
        if measures:
            food["measures"] = measures
        out.append(food)
    return out


def extract_foundation() -> Path:
    foods = _extract_usda(
        "usda-foundation",
        "usda-fdn",
        RAW / "usda-foundation/extracted/FoodData_Central_foundation_food_json_2026-04-30.json",
        "FoundationFoods",
    )
    return write_envelope("usda-foundation", foods)


def extract_sr_legacy() -> Path:
    foods = _extract_usda(
        "usda-sr-legacy",
        "usda-sr",
        RAW / "usda-sr-legacy/extracted/FoodData_Central_sr_legacy_food_json_2018-04.json",
        "SRLegacyFoods",
    )
    return write_envelope("usda-sr-legacy", foods)
