-- Friends are told at once (ADR 0105). Until now the server sent no signal for anything social: an open app
-- asked every two minutes, so a friend request could take that long to show. These triggers send the `social`
-- hint (packages/shared/src/live.ts) on the person's own private topic, whatever function wrote the row. The hint
-- carries nothing: the app reads what changed. Everything here is added; nothing that exists is changed.

create function app.social_signal() returns trigger language plpgsql security definer set search_path = '' as $$
declare col text; uid text; k text;
begin
  foreach col in array tg_argv loop                             -- the columns that name whom to tell
    uid := to_jsonb(new) ->> col;
    k := 'swole.told_' || replace(uid, '-', '');
    if coalesce(current_setting(k, true), '') = '' then         -- once per person per transaction, however many rows
      perform set_config(k, '1', true);
      perform app.live_signal(uid::uuid, 'social', '{}'::jsonb);
    end if;
  end loop;
  return null;
end $$;
revoke execute on function app.social_signal() from public;

-- A request: both. Taken back or declined: only the one it was sent to, so a decline or a block says nothing to the one
-- who asked. The end of a friendship and what a block takes away signal nobody, since neither is announced.
create trigger friend_requests_signal after insert on app.friend_requests
  for each row execute function app.social_signal('from_id', 'to_id');
create trigger friend_requests_signal_over after update of status on app.friend_requests
  for each row when (old.status = 'pending' and new.status in ('declined', 'cancelled')) execute function app.social_signal('to_id');
create trigger friendships_signal after insert on app.friendships
  for each row execute function app.social_signal('user_a', 'user_b');
-- What friends did, and what was read on another phone; not the mark that its push went out.
create trigger notifications_signal after insert or update of created_at, read_at on app.notifications
  for each row execute function app.social_signal('recipient_id');
