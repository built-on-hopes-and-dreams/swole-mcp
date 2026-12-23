-- Supabase runs Postgres with extra_float_digits = 0, which writes a double precision with 15 digits:
-- 1.6500000000000001 (165 cm, and a third of weights in pounds) came back as 1.65, so the API's read-back saw
-- another number than it sent and refused the save. A unit of work now asks for every digit, in its own
-- transaction (the pooler shares connections); everything the API reads or logs is inside one.
create or replace function sync.begin(p_owner uuid, p_actor_kind text, p_actor_id text, p_actor_name text, p_scopes text,
                                      p_change_set uuid, p_client_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('extra_float_digits', '1', true);
  perform set_config('swole.uid', p_owner::text, true);
  perform set_config('swole.actor_kind', p_actor_kind, true);
  perform set_config('swole.actor_id', p_actor_id, true);
  perform set_config('swole.actor_name', p_actor_name, true);
  perform set_config('swole.scopes', coalesce(p_scopes, ''), true);
  perform set_config('swole.client_id', coalesce(p_client_id::text, ''), true);
  if p_change_set is not null then
    insert into sync.state (owner_id) values (p_owner) on conflict do nothing;
    perform 1 from sync.state where owner_id = p_owner for update;
    perform set_config('swole.change_set', p_change_set::text, true);
  end if;
end $$;
