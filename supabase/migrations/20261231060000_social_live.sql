-- Friends are told at once (ADR 0105). Until now the server sent no signal for anything social: an open app
-- asked every two minutes, so a friend request could take that long to show. These triggers send the `social`
-- hint (packages/shared/src/live.ts) on the person's own private topic for every way such a row changes, whatever
-- function changed it. The hint carries nothing: the app reads what changed. Nothing that exists is changed.

create function app.social_signal() returns trigger language plpgsql security definer set search_path = '' as $$
declare was jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; is_now jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end; uid uuid;
begin
  -- The trigger names the columns that say whose it is; each person once.
  for uid in select distinct v::uuid from unnest(tg_argv) as a(c), lateral (values (was ->> a.c), (is_now ->> a.c)) as x(v) where v is not null loop
    perform app.live_signal(uid, 'social', '{}'::jsonb);
  end loop;
  return null;
end $$;
revoke execute on function app.social_signal() from public;

-- A request: the one asked, and the one who asked. Not told of a decline: it is silent, and the request goes on showing as sent.
create trigger friend_requests_signal after insert or delete on app.friend_requests
  for each row execute function app.social_signal('from_id', 'to_id');
create trigger friend_requests_signal_update after update of status on app.friend_requests
  for each row when (old.status is distinct from new.status and new.status <> 'declined') execute function app.social_signal('from_id', 'to_id');
create trigger friend_requests_signal_declined after update of status on app.friend_requests
  for each row when (old.status is distinct from new.status and new.status = 'declined') execute function app.social_signal('to_id');
create trigger friendships_signal after insert or delete on app.friendships
  for each row execute function app.social_signal('user_a', 'user_b');
-- What friends did, and what was read on another phone; not the mark that its push went out.
create trigger notifications_signal after insert or delete or update of created_at, read_at on app.notifications
  for each row execute function app.social_signal('recipient_id');
