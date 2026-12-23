-- Catalogue search vectors and images (design doc "Exercise library", ADR 0027, ADR 0021).
--
-- search_vector: the meaning-search vector the server made for a catalogue row with the phone's
--   own MiniLM file ({model, textHash, scale, data}, @swole/shared catalogVectorSchema). Written
--   only by the generated seed supabase/seeds/exercises-v<N>.vectors-<sha8>.sql. GET /exercises?since=
--   sends it with each changed row, so a row changed after the app was built is found by meaning
--   at once; rows in the app's own snapshot use the vectors bundled with it.
-- exercise-images: public bucket the catalogue photos are mirrored into from their source
--   (scripts/catalog/images.ts, `npm run catalog:images`); a catalogue doc names its photo by `imagePath` in this bucket.

alter table public.exercises add column search_vector jsonb;
alter table public.exercises add constraint exercises_search_vector_catalogue
  check (search_vector is null or (owner_id is null and jsonb_typeof(search_vector) = 'object'));

create or replace function public.catalog_pull(since integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'version', coalesce((select max(rev) from public.exercises where owner_id is null), 0),
    'exercises', coalesce((
      select jsonb_agg(
        jsonb_build_object('doc', e.doc, 'deleted', e.deleted_at is not null, 'vector', e.search_vector)
        order by e.id)
      from public.exercises e
      where e.owner_id is null and e.rev > since
    ), '[]'::jsonb)
  );
$$;

revoke execute on function public.catalog_pull(integer) from public, anon;
grant execute on function public.catalog_pull(integer) to authenticated, service_role;

-- ── Storage: catalogue photos ─────────────────────────────────────────────────
-- Public read by URL, like avatars. No upload policy: only the mirror script writes, with the
-- deploy's own credentials (the storage API's service access), never a signed-in user.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exercise-images', 'exercise-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
