-- The SwoleGPT import open to everyone (ADR 0122): what it no longer needs doesn't stay. Everything here is added;
-- nothing that exists is changed, and no record of anyone's is touched.

-- An import that was undone: its two change sets, and the images of every row in them, have nothing left to undo. They
-- stay 90 days, as the app's own changes do, and not two years. Not shorter: what goes takes the log's horizon with it
-- (sync.purge_expired), and an older change of the person's own could no longer be undone.
create function app.swolegpt_undone(p_import uuid) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := sync.uid();
begin
  if uid is null or sync.actor_kind() <> 'system' then raise exception 'only the import may say that it was undone' using errcode = 'insufficient_privilege'; end if;
  update sync.change_sets c set keep_until = least(c.keep_until, now() + interval '90 days')
  from app.swolegpt_imports i, sync.change_sets done
  where i.owner_id = uid and i.id = p_import and i.state = 'undone'
    and done.owner_id = uid and done.id = i.change_set_id and done.undone_by_id is not null and done.actor_id = 'swolegpt'
    and c.owner_id = uid and c.id in (done.id, done.undone_by_id);
end $$;
revoke execute on function app.swolegpt_undone(uuid) from public;
grant execute on function app.swolegpt_undone(uuid) to swole_api;

-- Sign-ins and exports that someone left open a week ago (the worker asks, with the expired change sets).
create function app.forget_left_swolegpt() returns integer language sql security definer set search_path = '' as $$
  with gone as (delete from app.swolegpt_imports where state in ('signing_in','review') and began_at < now() - interval '7 days' returning 1)
  select count(*)::integer from gone $$;
revoke execute on function app.forget_left_swolegpt() from public;
grant execute on function app.forget_left_swolegpt() to swole_api;
