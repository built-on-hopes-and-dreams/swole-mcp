"""Extract Canadian Nutrient File 2026."""

from __future__ import annotations

import csv
from collections import defaultdict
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


def extract_cnf() -> Path:
    mapping = load_map("cnf-2026")
    by_code = mapping["byNutrientCode"]
    omega3_codes = set(mapping["omega3_sum_codes"])
    omega6_codes = set(mapping["omega6_sum_codes"])
    base = RAW / "cnf-2026/extracted"
    attr = attribution_for("cnf-2026")

    groups: dict[str, str] = {}
    with (base / "CNF_Food_Group.csv").open(newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            groups[row["CNF_Food_Group_Code"]] = (
                row.get("CNF_Food_Group_Description_EN")
                or row.get("Food_Group_Name_EN")
                or ""
            )

    foods_meta: dict[str, dict[str, str]] = {}
    with (base / "Food_Name.csv").open(newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            foods_meta[row["Food_Code"]] = row

    amounts: dict[str, list[tuple[str, float]]] = defaultdict(list)
    with (base / "Nutrient_Amount.csv").open(newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            amount = parse_number(row.get("Nutrient_Amount"))
            if amount is None:
                continue
            amounts[row["Food_Code"]].append((row["Nutrient_Code"], amount))

    out: list[dict[str, Any]] = []
    for code, meta in foods_meta.items():
        nutrients: dict[str, dict[str, float | str]] = {}
        omega3 = 0.0
        omega3_hit = False
        omega6 = 0.0
        omega6_hit = False
        for ncode, amount in amounts.get(code, []):
            key = by_code.get(ncode)
            if key:
                prefer = not (ncode == "435")
                put_nutrient(nutrients, key, amount, prefer_existing=prefer and key in nutrients)
            if ncode in omega3_codes:
                omega3 += amount
                omega3_hit = True
            if ncode in omega6_codes:
                omega6 += amount
                omega6_hit = True
        if omega3_hit:
            put_nutrient(nutrients, "omega3_g", omega3)
        if omega6_hit:
            put_nutrient(nutrients, "omega6_g", omega6)

        names = {"en": meta.get("Food_Description_EN") or code}
        fr = meta.get("Food_Description_FR")
        if fr:
            names["fr"] = fr
        food: dict[str, Any] = {
            "id": food_id("cnf", code),
            "sourceId": "cnf-2026",
            "sourceFoodId": code,
            "names": names,
            "nutrientsPer100g": nutrients,
            "attribution": attr,
        }
        group_code = meta.get("CNF_Food_Group_Code")
        if group_code and groups.get(group_code):
            food["category"] = {"id": group_code, "name": groups[group_code]}
        out.append(food)

    return write_envelope("cnf-2026", out)
