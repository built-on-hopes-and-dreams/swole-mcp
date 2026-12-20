# Nutrient reference values

One CSV per reference set feeds `app.nutrient_references` (lifestyle D-8) through `npm run db:lookups`.
Columns: `reference_set`, `nutrient_id` (a key of `NUTRIENTS`, so the amount is in that key's unit),
`sex_basis` (`female` or `male`), `age_from` (inclusive) and `age_to` (exclusive) in years, `kind`
(`rda`, `ai` or `ear`), `amount` per day, and `source` (document and table). Lines starting `#` are notes.
Every value is transcribed from the published document named in its `source`; none is typed from memory.

| File | Set | State |
|---|---|---|
| `icmr-nin-2020.csv` | ICMR-NIN 2020, *Nutrient Requirements for Indians* (default set) | Adults (18+, moderate activity), 14 micronutrients, from the official brief note (nin.res.in/rdabook/brief_note.pdf, Tables 3 and 4). Ages 1–17 from the Short Report's *Summary of RDA for Indians* (p. 14), read from a copy hosted at drklbcollege.ac.in (the NIN-hosted brief note leaves it out), read twice and compared. The two documents differ for adult women's zinc (13.0 in Table 4, kept; 13.2 in the summary) and adult iodine (150, kept; 140). Protein is a per-kg value (0.83 g/kg/d, Table 2a) and lives in the plan, not here. |
| `us-dri.csv` | US Dietary Reference Intakes (NASEM) | RDAs and AIs, ages 1 y and over, 25 nutrients, from the DRI summary tables printed as Appendix J of *Dietary Reference Intakes for Sodium and Potassium* (2019, nap.nationalacademies.org/read/25353/chapter/28). Infants, pregnancy and lactation not entered. The NCBI Bookshelf copy (NBK545442) answered with a bot check and was not used. |
| `eu-drv.csv` | EU Dietary Reference Values (EFSA) | **Partly entered**: adult calcium, iodine, copper and men's iron, as the 2017 summary report (EFSA Supporting Publications 2017:e15121, efsa.europa.eu/sites/default/files/2017_09_DRVs_summary_report.pdf) states them in its text. Its Tables 4–11 lie beyond what the fetch returned (the copy read ends inside section 4.6), so every other nutrient and all ages under 18 are **not entered**; women's iron depends on menopause, not age, and is not entered. |

A set or age band with no rows shows "not entered" in the app; nothing is estimated in its place.
