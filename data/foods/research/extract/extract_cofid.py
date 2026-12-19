"""Extract UK CoFID 2021."""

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


def _sheet_rows(path, sheet_name: str):
    wb = load_workbook(path, read_only=True, data_only=True)
    ws = wb[sheet_name]
    rows = ws.iter_rows(values_only=True)
    header = list(next(rows))
    # skip code-name rows (row 2-3 often labels)
    # CoFID: row1 headers with units, row2 codes, row3 long names, data from row4
    next(rows, None)
    next(rows, None)
    data = list(rows)
    wb.close()
    return header, data


def extract_cofid() -> Any:
    mapping = load_map("cofid-2021")
    attr = attribution_for("cofid-2021")
    path = RAW / "cofid-2021/McCance_Widdowsons_Composition_of_Foods_Integrated_Dataset_2021.xlsx"

    foods: dict[str, dict[str, Any]] = {}

    def ensure(code: str, name: Any, group: Any) -> dict[str, Any]:
        if code not in foods:
            food: dict[str, Any] = {
                "id": food_id("cofid", code),
                "sourceId": "cofid-2021",
                "sourceFoodId": code,
                "names": {"en": str(name) if name else code},
                "nutrientsPer100g": {},
                "attribution": attr,
            }
            if group:
                food["category"] = {"id": str(group)}
            foods[code] = food
        return foods[code]

    sheets = [
        ("1.3 Proximates", mapping["proximates"], True),
        ("1.4 Inorganics", mapping["inorganics"], False),
        ("1.5 Vitamins", mapping["vitamins"], True),
    ]

    for sheet_name, col_map, has_code_col0 in sheets:
        header, data = _sheet_rows(path, sheet_name)
        # Inorganics sheet has blank first header for Food Code in some releases — use index 0 anyway
        header_index = {str(h): i for i, h in enumerate(header) if h is not None}
        for row in data:
            if not row:
                continue
            code_val = row[0]
            if code_val is None or str(code_val).strip() == "":
                continue
            code = str(code_val).strip()
            # skip leftover header-ish
            if code.lower().startswith("food"):
                continue
            name = row[1] if len(row) > 1 else code
            group = row[3] if len(row) > 3 else None
            food = ensure(code, name, group)
            for header_name, key in col_map.items():
                idx = header_index.get(header_name)
                if idx is None:
                    continue
                put_nutrient(
                    food["nutrientsPer100g"],
                    key,
                    parse_number(row[idx] if idx < len(row) else None),
                )

    return write_envelope("cofid-2021", list(foods.values()))
