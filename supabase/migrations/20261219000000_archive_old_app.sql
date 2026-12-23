-- The old app's schema, set aside: everything it kept in `public` moves to `old_app`, rows and all, so
-- the relational schema (20261220000000_baseline.sql) starts on clean ground and nothing is lost.
-- Nothing reads `old_app`: no role but the owner may use it, the Data API doesn't list it, and its
-- triggers are off (no live signals, no sync stamps). Its foreign keys to auth.users stay on, so
-- deleting an account still deletes that account's old rows. Dropping `old_app` is a later migration,
-- once its owner says so. On a new database this moves empty tables: every database builds the same way.
--
-- Removed, because the baseline makes its own under the same name or for the same job:
--   * the sign-up trigger on auth.users, with its function handle_new_user() (dropping the trigger by
--     itself needs to own auth.users, which migrations don't);
--   * the storage policies on avatars and the realtime policy on live topics.

drop function public.handle_new_user() cascade;

drop policy "avatars: read own folder" on storage.objects;
drop policy "avatars: upload to own folder" on storage.objects;
drop policy "avatars: update own folder" on storage.objects;
drop policy "avatars: delete own folder" on storage.objects;
drop policy "avatars: agents read only through the API" on storage.objects;
drop policy "avatars: agents upload only through the API" on storage.objects;
drop policy "avatars: agents change only through the API" on storage.objects;
drop policy "avatars: agents delete only through the API" on storage.objects;
drop policy "live: own user topic only" on realtime.messages;

create schema old_app;
comment on schema old_app is 'The app before the relational schema (Dec 2026), kept as it was. Nothing reads it.';

do $$
declare
  r record;
  n bigint;
  before jsonb := '{}';
begin
  -- Every table, with its indexes, constraints, policies and own sequences. Here and below: not what an
  -- extension owns, nor what Supabase itself may have put in public under a role of its own.
  for r in select c.oid, c.relname from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
             and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
             and pg_has_role(c.relowner, 'usage') loop
    execute format('lock table public.%I in access exclusive mode', r.relname);
    execute format('select count(*) from public.%I', r.relname) into n;
    before := before || jsonb_build_object(r.relname, n);
    execute format('alter table public.%I disable trigger user', r.relname);
    execute format('alter table public.%I set schema old_app', r.relname);
  end loop;
  for r in select c.oid::regclass as obj, c.relkind from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm', 'S')
             and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
             and pg_has_role(c.relowner, 'usage') loop
    execute format('alter %s %s set schema old_app', case r.relkind when 'v' then 'view' when 'm' then 'materialized view' else 'sequence' end, r.obj);
  end loop;
  for r in select p.oid::regprocedure as fn from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
             and pg_has_role(p.proowner, 'usage') loop
    execute format('alter routine %s set schema old_app', r.fn);
  end loop;
  for r in select t.oid::regtype as ty, t.typtype from pg_type t
           where t.typnamespace = 'public'::regnamespace and t.typtype in ('e', 'd', 'c')
             and (t.typrelid = 0 or exists (select 1 from pg_class c where c.oid = t.typrelid and c.relkind = 'c'))
             and not exists (select 1 from pg_depend d where d.objid = t.oid and d.deptype = 'e')
             and pg_has_role(t.typowner, 'usage') loop
    execute format('alter %s %s set schema old_app', case r.typtype when 'd' then 'domain' else 'type' end, r.ty);
  end loop;

  -- Every row is still there, or none of this happens.
  for r in select key, value::bigint as rows from jsonb_each_text(before) loop
    execute format('select count(*) from old_app.%I', r.key) into n;
    if n <> r.rows then raise exception 'old_app.% has % rows, not %', r.key, n, r.rows; end if;
  end loop;
end $$;

revoke all on schema old_app from public, anon, authenticated, service_role;
revoke all on all tables in schema old_app from public, anon, authenticated, service_role;
revoke all on all sequences in schema old_app from public, anon, authenticated, service_role;
revoke all on all routines in schema old_app from public, anon, authenticated, service_role;
