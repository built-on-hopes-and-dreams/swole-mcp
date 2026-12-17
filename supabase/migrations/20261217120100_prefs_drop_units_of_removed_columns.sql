-- Owner's rule (ADR 0031): no fallbacks while in development. A unit saved for a column the
-- exercise no longer has was kept in the row and hidden on read; now removing a column removes its
-- unit in the same change. Clean the rows saved before that. changed_at is stamped by trigger, so
-- phones pull the cleaned rows.
update public.exercise_prefs p
set doc = jsonb_set(
      p.doc,
      '{units}',
      coalesce((select jsonb_object_agg(u.key, u.value) from jsonb_each(p.doc -> 'units') u where e.doc -> 'metrics' ? u.key), '{}'::jsonb)
    ),
    updated_at = now()
from public.exercises e
where e.id = p.exercise_id
  and (e.owner_id is null or e.owner_id = p.user_id)
  and jsonb_typeof(p.doc -> 'units') = 'object'
  and exists (select 1 from jsonb_object_keys(p.doc -> 'units') k where not (e.doc -> 'metrics' ? k));
