# Nutrient reference values

One CSV per reference set feeds `app.nutrient_references` (lifestyle D-8) through `npm run db:lookups`.
Columns: `reference_set`, `nutrient_id` (a key of `NUTRIENTS`, so the amount is in that key's unit),
`sex_basis` (`female` or `male`), `age_from` (inclusive) and `age_to` (exclusive) in years, `kind`
(`rda`, `ai` or `ear`), `amount` per day, and `source` (document and table). Lines starting `#` are notes.
Every value is transcribed from the published document named in its `source`; none is typed from memory.

| File | Set | State |
|---|---|---|
| `icmr-nin-2020.csv` | ICMR-NIN 2020, *Nutrient Requirements for Indians* (default set) | Adults (18+), 14 micronutrients, from the official short report (nin.res.in/rdabook/brief_note.pdf, Tables 3 and 4). Under 18: **not entered** (the age-band table of the short report could not be read reliably). Protein is a per-kg value (0.83 g/kg/d, Table 2a) and lives in the plan, not here. |
| `us-dri.csv` | US Dietary Reference Intakes (NASEM summary tables) | **Not entered**: the tables could not be fetched from this build environment. |
| `eu-drv.csv` | EU Dietary Reference Values (EFSA DRV Finder) | **Not entered**, same reason. |

A set or age band with no rows shows "not entered" in the app; nothing is estimated in its place.
