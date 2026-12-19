"""Extract BLS 4.0 Excel."""

from __future__ import annotations

import re
from pathlib import Path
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


def extract_bls() -> Path:
    mapping = load_map("bls-4.0")
    by_code = mapping["byComponentCode"]
    unit_scale = mapping.get("unitScale") or {}
    attr = attribution_for("bls-4.0")
    path = RAW / "bls-4.0/extracted/BLS_4_0_2025_DE/BLS_4_0_Daten_2025_DE.xlsx"
    wb = load_workbook(path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = ws.iter_rows(values_only=True)
    header = next(rows)

    # Map column index → (component_code, kind) where kind is value|meta
    value_cols: dict[int, str] = {}
    for idx, cell in enumerate(header):
        if cell is None or idx < 3:
            continue
        text = str(cell)
        m = re.match(r"^([A-Z0-9:]+)\s", text)
        if not m:
            continue
        code = m.group(1)
        if "Datenherkunft" in text or "Referenz" in text:
            continue
        if code in by_code:
            value_cols[idx] = code

    out: list[dict[str, Any]] = []
    for row in rows:
        if not row or row[0] is None:
            continue
        code = str(row[0]).strip()
        name_de = row[1]
        name_en = row[2]
        nutrients: dict[str, dict[str, float | str]] = {}
        for idx, comp in value_cols.items():
            amount = parse_number(row[idx] if idx < len(row) else None)
            if amount is None:
                continue
            amount = amount * float(unit_scale.get(comp, 1))
            put_nutrient(nutrients, by_code[comp], amount)
        names = {}
        if name_en:
            names["en"] = str(name_en)
        if name_de:
            names["de"] = str(name_de)
        if not names:
            names["en"] = code
        out.append(
            {
                "id": food_id("bls", code),
                "sourceId": "bls-4.0",
                "sourceFoodId": code,
                "names": names,
                "nutrientsPer100g": nutrients,
                "attribution": attr,
            }
        )
    wb.close()
    return write_envelope("bls-4.0", out)
