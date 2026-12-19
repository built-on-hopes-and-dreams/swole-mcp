# Nutrient reference values

`icmr-nin-2020.csv` feeds `app.nutrient_references` (lifestyle D-8) through `npm run db:lookups`.
One row per nutrient, calculation basis and age band: `reference_set` (`icmr_nin_2020`), `nutrient_id`
(a key of `NUTRIENTS`, so the amount is in that key's unit), `sex_basis` (`female` or `male`),
`age_from` (inclusive) and `age_to` (exclusive), in years, and `amount` per day.

Source: ICMR-NIN, *Nutrient Requirements for Indians: Recommended Dietary Allowances and Estimated
Average Requirements*, 2020. The rows are still to be transcribed from the published tables (with the
table number of each in a review note); until then the file holds only its header and the lookup
table is empty.
