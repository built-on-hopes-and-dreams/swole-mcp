"""Extract Australian Food Composition Database Release 3."""

from __future__ import annotations

import re
from typing import Any

from openpyxl import load_workbook

from common import (
    RAW,
    attribution_for,
    food_id,
    load_map,
    parse_number,
    put_nutrient,
    write_envelope,
)


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\n", " ")).strip()


def extract_afcd() -> Any:
    mapping = load_map("afcd-r3")
    by_header = mapping["byNormalizedHeader"]
    unit_scale = mapping.get("unitScale") or {}
    attr = attribution_for("afcd-r3")
    path = RAW / "afcd-r3/AFCD_Release_3_Nutrient_profiles.xlsx"
    wb = load_workbook(path, read_only=True, data_only=True)
    ws = wb["All solids & liquids per 100 g"]
    rows = ws.iter_rows(values_only=True)
    # header at excel row 3
    next(rows)
    next(rows)
    header = [_norm(str(c)) if c is not None else "" for c in next(rows)]
    col_key: dict[int, str] = {}
    for idx, h in enumerate(header):
        key = by_header.get(h)
        if key:
            col_key[idx] = key

    out: list[dict[str, Any]] = []
    for row in rows:
        if not row or row[0] is None:
            continue
        source_food_id = str(row[0]).strip()
        name = row[3]
        nutrients: dict[str, dict[str, float | str]] = {}
        for idx, key in col_key.items():
            amount = parse_number(row[idx] if idx < len(row) else None)
            if amount is None:
                continue
            amount = amount * float(unit_scale.get(key, 1))
            put_nutrient(nutrients, key, amount)
        if mapping.get("deriveEnergyKcalFromKj") and "energy_kj" in nutrients and "energy_kcal" not in nutrients:
            put_nutrient(nutrients, "energy_kcal", nutrients["energy_kj"]["value"] / 4.184)

        food: dict[str, Any] = {
            "id": food_id("afcd", source_food_id),
            "sourceId": "afcd-r3",
            "sourceFoodId": source_food_id,
            "names": {"en": str(name) if name else source_food_id},
            "nutrientsPer100g": nutrients,
            "attribution": attr,
        }
        if row[1] is not None:
            food["category"] = {"id": str(row[1])}
        out.append(food)
    wb.close()
    return write_envelope("afcd-r3", out)
