-- Owner's rule (ADR 0031): no fallbacks while in development. A custom unit preference names a
-- unit for every quantity; resolveUnits no longer fills a missing one with metric. Fill the
-- missing quantities on stored profiles with the metric unit they were already shown in.
update public.profiles
set units = jsonb_set(units, '{custom}', '{"load": "kg", "body_mass": "kg", "stature": "cm", "body_length": "cm", "distance": "km", "pace": "min_per_km", "speed": "kmh", "duration": "clock", "energy": "kcal", "temperature": "c", "fluid_volume": "l"}'::jsonb || case when jsonb_typeof(units -> 'custom') = 'object' then units -> 'custom' else '{}'::jsonb end)
where units ->> 'system' = 'custom';
