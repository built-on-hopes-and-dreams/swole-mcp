-- Agents (OAuth clients, docs/decisions/0026-mcp-first-commands.md) may read the profile while
-- connected but never change it, and may not touch the avatar files. The phone's own session is unaffected.
-- Kept apart from 20261214155654_mcp_commands.sql because it needs Supabase Storage.

create policy "profiles: disconnected agents read nothing" on public.profiles
  as restrictive for select to authenticated using ((select public.may_read_own_data()));
create policy "profiles: agents change only through the API" on public.profiles
  as restrictive for update to authenticated
  using ((select public.is_first_party())) with check ((select public.is_first_party()));

create policy "avatars: agents read only through the API" on storage.objects
  as restrictive for select to authenticated
  using (bucket_id <> 'avatars' or (select public.is_first_party()));
create policy "avatars: agents upload only through the API" on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'avatars' or (select public.is_first_party()));
create policy "avatars: agents change only through the API" on storage.objects
  as restrictive for update to authenticated
  using (bucket_id <> 'avatars' or (select public.is_first_party()))
  with check (bucket_id <> 'avatars' or (select public.is_first_party()));
create policy "avatars: agents delete only through the API" on storage.objects
  as restrictive for delete to authenticated
  using (bucket_id <> 'avatars' or (select public.is_first_party()));
