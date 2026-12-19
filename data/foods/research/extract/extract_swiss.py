"""Extract Swiss Food Composition Database v7.1."""

from __future__ import annotations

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


def extract_swiss() -> Any:
    mapping = load_map("swiss-7.1")
    by_header = mapping["byHeader"]
    omega3_headers = mapping["omega3_headers"]
    omega6_headers = mapping["omega6_headers"]
    attr = attribution_for("swiss-7.1")
    path = RAW / "swiss-7.1/Swiss_food_composition_database.xlsx"
    wb = load_workbook(path, read_only=True, data_only=True)
    ws = wb["Generic Foods"]
    rows = ws.iter_rows(values_only=True)
    # Skip title rows; header is row 3 (1-indexed)
    next(rows)
    next(rows)
    header = list(next(rows))

    col_index = {str(h): i for i, h in enumerate(header) if h is not None}
    out: list[dict[str, Any]] = []
    for row in rows:
        if not row or row[0] is None:
            continue
        source_food_id = str(row[0]).strip()
        name = row[col_index.get("Name", 3)]
        category = row[col_index.get("Category", 5)]
        nutrients: dict[str, dict[str, float | str]] = {}
        for header_name, key in by_header.items():
            idx = col_index.get(header_name)
            if idx is None:
                continue
            put_nutrient(nutrients, key, parse_number(row[idx] if idx < len(row) else None))

        omega3 = 0.0
        omega3_hit = False
        for h in omega3_headers:
            idx = col_index.get(h)
            if idx is None:
                continue
            val = parse_number(row[idx] if idx < len(row) else None)
            if val is not None:
                omega3 += val
                omega3_hit = True
        if omega3_hit:
            put_nutrient(nutrients, "omega3_g", omega3)

        omega6 = 0.0
        omega6_hit = False
        for h in omega6_headers:
            idx = col_index.get(h)
            if idx is None:
                continue
            val = parse_number(row[idx] if idx < len(row) else None)
            if val is not None:
                omega6 += val
                omega6_hit = True
        if omega6_hit:
            put_nutrient(nutrients, "omega6_g", omega6)

        food: dict[str, Any] = {
            "id": food_id("swiss", source_food_id),
            "sourceId": "swiss-7.1",
            "sourceFoodId": source_food_id,
            "names": {"en": str(name) if name else source_food_id},
            "nutrientsPer100g": nutrients,
            "attribution": attr,
        }
        if category:
            food["category"] = {"name": str(category)}
        out.append(food)
    wb.close()
    return write_envelope("swiss-7.1", out)
