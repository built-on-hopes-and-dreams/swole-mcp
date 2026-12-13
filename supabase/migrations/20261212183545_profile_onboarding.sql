-- Profile onboarding (docs/features/profile.md, ADR 0007).
-- Invariants live here, not only in the API, so every write path (API, direct client, SQL) obeys them.
-- Measurements are SI: metres, kilograms. Units are a display concern (packages/shared/src/units.ts).

-- The provider's picture (Google) is a fallback; an uploaded picture lives in Storage at avatar_path.
alter table public.profiles rename column avatar_url to provider_avatar_url;

alter table public.profiles
  add column username     text,
  add column avatar_path  text,
  add column birth_date   date,
  add column sex          text,
  add column stature_m    double precision,
  add column body_mass_kg double precision,
  add column units        jsonb,
  add column onboarded_at timestamptz,
  -- mirrors USERNAME_PATTERN in @swole/shared: lowercase only, so plain unique = case-insensitive
  add constraint profiles_username_format check (username ~ '^[a-z][a-z0-9_]{2,19}$'),
  add constraint profiles_display_name_length check (char_length(display_name) between 1 and 40),
  add constraint profiles_sex check (sex in ('female', 'male', 'unspecified')),
  add constraint profiles_stature_range check (stature_m between 0.5 and 2.75),
  add constraint profiles_body_mass_range check (body_mass_kg between 20 and 400),
  add constraint profiles_birth_date_floor check (birth_date >= date '1900-01-01'),
  add constraint profiles_units_shape check (
    jsonb_typeof(units) = 'object' and units ->> 'system' in ('metric', 'imperial', 'custom')
  ),
  -- a user can only point at a file in their own folder of the avatars bucket
  add constraint profiles_avatar_path_owner check (split_part(avatar_path, '/', 1) = id::text),
  add constraint profiles_onboarded_complete check (
    onboarded_at is null or (
      username is not null and display_name is not null and units is not null
      and birth_date is not null and sex is not null and stature_m is not null and body_mass_kg is not null
    )
  );

create unique index profiles_username_key on public.profiles (username);

-- Display names from the provider may be longer than the new limit: trim before the check bites.
update public.profiles set display_name = nullif(left(btrim(display_name), 40), '') where display_name is not null;

-- Rules a check constraint can't express (they compare old vs new, or depend on today's date).
create function public.profiles_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'profile id is immutable' using errcode = 'check_violation';
  end if;
  if old.username is not null and new.username is distinct from old.username then
    raise exception 'username_locked' using errcode = 'check_violation',
      hint = 'A username cannot be changed once chosen.';
  end if;
  if old.onboarded_at is not null and new.onboarded_at is distinct from old.onboarded_at then
    raise exception 'onboarded_at is immutable' using errcode = 'check_violation';
  end if;
  if new.birth_date is distinct from old.birth_date and new.birth_date > (current_date - interval '13 years') then
    raise exception 'too_young' using errcode = 'check_violation', hint = 'Users must be 13 or older.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_guard
  before update on public.profiles
  for each row execute procedure public.profiles_guard();

-- Signup trigger: keep the provider name/picture, nothing else is known yet.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, provider_avatar_url)
  values (
    new.id,
    -- empty/blank names become null (the length check would otherwise reject the signup itself)
    nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), 40), ''),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture')
  );
  return new;
end;
$$;

-- Live "is this username free?" while typing. Profiles RLS hides other rows, so this is a narrow
-- definer function that only answers yes/no. The unique index is still the real guard.
create function public.username_available(candidate text)
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select not exists (select 1 from public.profiles where username = lower(trim(candidate)));
$$;

revoke execute on function public.username_available(text) from public, anon;
grant execute on function public.username_available(text) to authenticated;

-- ── Storage: profile pictures ──────────────────────────────────────────────────
-- Public bucket: pictures are served by public URL (no policy check on read). Each upload goes to a
-- new random path (<uid>/<uuid>.jpg) so CDN/browser caches never serve a stale picture.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Writes only inside the caller's own folder. SELECT is needed for remove()/upsert
-- (https://supabase.com/docs/guides/storage/security/access-control).
create policy "avatars: read own folder" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));

create policy "avatars: upload to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));

create policy "avatars: update own folder" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'))
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));

create policy "avatars: delete own folder" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));
