"""Extract ANSES Ciqual 2025."""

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


def extract_ciqual() -> Any:
    mapping = load_map("ciqual-2025")
    rules = mapping["byNormalizedHeaderContains"]
    omega3_matches = mapping["omega3_matches"]
    omega6_matches = mapping["omega6_matches"]
    attr = attribution_for("ciqual-2025")
    path = RAW / "ciqual-2025/Table_Ciqual_2025_FR_2025_11_03.xlsx"
    wb = load_workbook(path, read_only=True, data_only=True)
    ws = wb["composition nutritionnelle"]
    rows = ws.iter_rows(values_only=True)
    header = [_norm(str(c)) if c is not None else "" for c in next(rows)]

    col_key: dict[int, str] = {}
    omega3_cols: list[int] = []
    omega6_cols: list[int] = []
    for idx, h in enumerate(header):
        if not h:
            continue
        for rule in rules:
            if rule["match"] not in h:
                continue
            require = rule.get("require")
            if require and require not in h:
                continue
            # Prefer first rule that matches (B12 listed before B1).
            if idx not in col_key:
                col_key[idx] = rule["key"]
            break
        for m in omega3_matches:
            if m in h:
                omega3_cols.append(idx)
        for m in omega6_matches:
            if m in h:
                omega6_cols.append(idx)

    out: list[dict[str, Any]] = []
    for row in rows:
        if not row or row[6] is None:
            continue
        source_food_id = str(row[6]).strip()
        name_fr = row[7]
        nutrients: dict[str, dict[str, float | str]] = {}
        for idx, key in col_key.items():
            put_nutrient(nutrients, key, parse_number(row[idx] if idx < len(row) else None))

        omega3 = 0.0
        omega3_hit = False
        for idx in omega3_cols:
            val = parse_number(row[idx] if idx < len(row) else None)
            if val is not None:
                omega3 += val
                omega3_hit = True
        if omega3_hit:
            put_nutrient(nutrients, "omega3_g", omega3)

        omega6 = 0.0
        omega6_hit = False
        for idx in omega6_cols:
            val = parse_number(row[idx] if idx < len(row) else None)
            if val is not None:
                omega6 += val
                omega6_hit = True
        if omega6_hit:
            put_nutrient(nutrients, "omega6_g", omega6)

        food: dict[str, Any] = {
            "id": food_id("ciqual", source_food_id),
            "sourceId": "ciqual-2025",
            "sourceFoodId": source_food_id,
            "names": {"fr": str(name_fr) if name_fr else source_food_id},
            "nutrientsPer100g": nutrients,
            "attribution": attr,
        }
        grp = row[3]
        if grp:
            food["category"] = {"name": str(grp)}
            if row[0] is not None:
                food["category"]["id"] = str(row[0])
        out.append(food)
    wb.close()
    return write_envelope("ciqual-2025", out)
