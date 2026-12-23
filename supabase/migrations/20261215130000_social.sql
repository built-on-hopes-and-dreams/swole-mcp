-- Friends, privacy and sharing (ADR 0029).
--
-- Own data keeps its read-own RLS: nobody else ever reads public.workouts. Other people's data is
-- read only through the functions below, which take the viewer's id and apply one rule
-- (social_allows). They run as security definer and only the API's service role may call them;
-- the API names the viewer from a verified first-party token, and refuses agents' tokens.
-- Shares are the one synced entity here (written by the owner through sync_push).

-- ── settings ─────────────────────────────────────────────────────────────────

-- Defaults: packages/shared/src/social.ts DEFAULT_PRIVACY (a test checks they match).
create function public.social_default_settings()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{"account":"private","discoverable":true,"allowCopy":true,"hideWeightsByDefault":false,"leaderboard":false,
    "audiences":{"bio":"everyone","workouts":"friends","records":"friends","achievements":"friends","stats":"only_me","body":"only_me","friends_list":"friends"},
    "notify":{"friend_request":true,"friend_accept":true,"cheer":true,"comment":true,"friend_record":false,"tag":true,"tag_accept":true}}'::jsonb
$$;

-- The limits in packages/shared SOCIAL_LIMITS, for SQL (social-sql.test.ts checks they match).
create function public.social_limit(k text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select (jsonb_build_object(
    'requestsPerDay', 30, 'pendingRequests', 100, 'requestExpiryDays', 30, 'searchResults', 20, 'searchMinChars', 2,
    'captionMax', 280, 'commentMax', 500, 'bioMax', 160, 'feedPage', 30, 'pushGroupMinutes', 60, 'companionsMax', 10,
    'reportNoteMax', 500, 'adultAge', 18, 'notificationsPage', 100) ->> k)::integer
$$;

-- The viewer id that previews your own profile as a friend sees it (S7). Never a real user: ids
-- come from auth.users (random v4), and only the API passes it, for the caller's own profile.
create function public.social_preview_friend()
returns uuid
language sql
immutable
set search_path = ''
as $$ select '00000000-0000-0000-0000-00000000f001'::uuid $$;

-- The viewer id that previews your own profile as a stranger sees it (S7). Never a real user.
create function public.social_preview_public()
returns uuid
language sql
immutable
set search_path = ''
as $$ select '00000000-0000-0000-0000-000000000000'::uuid $$;

create table public.social_settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  -- Validated by the API (privacySettingsSchema) before it is stored.
  settings   jsonb not null,
  bio        text not null default '',
  updated_at timestamptz not null default now(),
  constraint social_settings_shape check (jsonb_typeof(settings) = 'object'),
  constraint social_settings_bio check (char_length(bio) <= public.social_limit('bioMax'))
);
alter table public.social_settings enable row level security;
create policy "social_settings: read own" on public.social_settings
  for select to authenticated using (user_id = (select auth.uid()));
create policy "social_settings: disconnected agents read nothing" on public.social_settings
  as restrictive for select to authenticated using ((select public.may_read_own_data()));
grant select on table public.social_settings to authenticated;
grant select, insert, update, delete on table public.social_settings to service_role;

-- Settings with defaults filled in (a missing row or key reads as the default).
create function public.social_settings_of(uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select d || coalesce(s.settings, '{}'::jsonb)
         || jsonb_build_object('audiences', (d -> 'audiences') || coalesce(s.settings -> 'audiences', '{}'::jsonb),
                               'notify', (d -> 'notify') || coalesce(s.settings -> 'notify', '{}'::jsonb))
  from (select public.social_default_settings() as d) x
  left join public.social_settings s on s.user_id = uid
$$;

-- Under 18 (or no birth date yet): always private, exact-username search only (S5).
create function public.social_is_minor(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.birth_date > (current_date - make_interval(years => public.social_limit('adultAge'))) from public.profiles p where p.id = uid), true)
$$;

-- ── relationships ────────────────────────────────────────────────────────────

create table public.friend_requests (
  id          uuid primary key default gen_random_uuid(),
  from_id     uuid not null references auth.users (id) on delete cascade,
  to_id       uuid not null references auth.users (id) on delete cascade,
  status      text not null default 'pending',
  created_at  timestamptz not null default now(),
  answered_at timestamptz,
  constraint friend_requests_status check (status in ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  constraint friend_requests_not_self check (from_id <> to_id)
);
create unique index friend_requests_open on public.friend_requests (from_id, to_id) where status in ('pending', 'declined');
create index friend_requests_to on public.friend_requests (to_id, status);

-- One row per pair, a < b.
create table public.friendships (
  user_a     uuid not null references auth.users (id) on delete cascade,
  user_b     uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  muted_by_a boolean not null default false,
  muted_by_b boolean not null default false,
  primary key (user_a, user_b),
  constraint friendships_order check (user_a < user_b)
);
create index friendships_b on public.friendships (user_b);

create table public.blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint blocks_not_self check (blocker_id <> blocked_id)
);
create index blocks_blocked on public.blocks (blocked_id);

-- Tagged as trained together (S11).
create table public.workout_tags (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users (id) on delete cascade,
  workout_id  uuid not null,
  user_id     uuid not null references auth.users (id) on delete cascade,
  status      text not null default 'pending',
  created_at  timestamptz not null default now(),
  answered_at timestamptz,
  unique (owner_id, workout_id, user_id),
  constraint workout_tags_status check (status in ('pending', 'accepted', 'declined'))
);
create index workout_tags_user on public.workout_tags (user_id, status);

-- ── shares (synced entity) ───────────────────────────────────────────────────

create table public.shares (
  user_id    uuid not null references auth.users (id) on delete cascade,
  id         uuid not null,
  doc        jsonb not null,
  workout_id uuid generated always as ((doc ->> 'workoutId')::uuid) stored,
  updated_at timestamptz not null,
  changed_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (user_id, id),
  constraint shares_doc_shape check (jsonb_typeof(doc) = 'object' and doc ->> 'id' = id::text)
);
create index shares_user_changed on public.shares (user_id, changed_at);
create index shares_workout on public.shares (user_id, workout_id);

alter table public.shares enable row level security;
create policy "shares: read own" on public.shares for select to authenticated using (user_id = (select auth.uid()));
create policy "shares: add own" on public.shares for insert to authenticated with check (user_id = (select auth.uid()));
create policy "shares: change own" on public.shares for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Agents never post for the user (ADR 0029): no writes from their tokens at all.
create policy "shares: agents never write" on public.shares
  as restrictive for insert to authenticated with check ((select public.is_first_party()));
create policy "shares: agents never change" on public.shares
  as restrictive for update to authenticated using ((select public.is_first_party()));
create policy "shares: disconnected agents read nothing" on public.shares
  as restrictive for select to authenticated using ((select public.may_read_own_data()));
grant select, insert, update on table public.shares to authenticated;
grant select, insert, update, delete on table public.shares to service_role;

create trigger shares_changed before insert or update on public.shares
  for each row execute procedure public.stamp_changed_at();

-- ── reactions, comments, reports, notifications ─────────────────────────────

-- An item is a share or a workout: (kind, owner, id).
create table public.cheers (
  item_kind  text not null,
  owner_id   uuid not null references auth.users (id) on delete cascade,
  item_id    uuid not null,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (item_kind, owner_id, item_id, user_id),
  constraint cheers_kind check (item_kind in ('share', 'workout'))
);

create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  item_kind  text not null,
  owner_id   uuid not null references auth.users (id) on delete cascade,
  item_id    uuid not null,
  user_id    uuid not null references auth.users (id) on delete cascade,
  body       text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint comments_kind check (item_kind in ('share', 'workout')),
  constraint comments_body check (char_length(btrim(body)) between 1 and public.social_limit('commentMax'))
);
create index comments_item on public.comments (item_kind, owner_id, item_id, created_at);

create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  -- Deleting an account removes the reports it filed (design: privacy model).
  reporter_id uuid not null references auth.users (id) on delete cascade,
  target_id   uuid not null references auth.users (id) on delete cascade,
  item_kind   text,
  item_owner  uuid,
  item_id     uuid,
  comment_id  uuid references public.comments (id) on delete set null,
  reason      text not null,
  note        text not null default '',
  status      text not null default 'open',
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint reports_reason check (reason in ('spam', 'harassment', 'inappropriate', 'impersonation', 'other')),
  constraint reports_status check (status in ('open', 'actioned', 'dismissed')),
  constraint reports_note check (char_length(note) <= public.social_limit('reportNoteMax'))
);
create index reports_status on public.reports (status, created_at desc);

create table public.social_notifications (
  id           uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users (id) on delete cascade,
  kind         text not null,
  actor_id     uuid not null references auth.users (id) on delete cascade,
  item_key     text not null default '',
  tag_id       uuid references public.workout_tags (id) on delete cascade,
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  -- When a push last went out for it, and whether the latest event still owes one.
  pushed_at    timestamptz,
  push_due     boolean not null default true,
  constraint social_notifications_kind check (kind in ('friend_request', 'friend_accept', 'cheer', 'comment', 'friend_record', 'tag', 'tag_accept')),
  -- One per (recipient, kind, actor, item): a repeat event refreshes it instead of stacking.
  unique (recipient_id, kind, actor_id, item_key)
);
create index social_notifications_recipient on public.social_notifications (recipient_id, created_at desc);

create table public.push_tokens (
  token      text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  platform   text not null,
  updated_at timestamptz not null default now(),
  constraint push_tokens_platform check (platform in ('android', 'ios'))
);
create index push_tokens_user on public.push_tokens (user_id);

-- Only the API (service role) touches these. RLS is on with no policy for client roles, so the
-- select grant below (every table carries one, migrations.test.ts) shows a client token nothing.
alter table public.friend_requests enable row level security;
alter table public.friendships enable row level security;
alter table public.blocks enable row level security;
alter table public.workout_tags enable row level security;
alter table public.cheers enable row level security;
alter table public.comments enable row level security;
alter table public.reports enable row level security;
alter table public.social_notifications enable row level security;
alter table public.push_tokens enable row level security;
grant select, insert, update, delete on table public.friend_requests to service_role;
grant select on table public.friend_requests to authenticated;
grant select, insert, update, delete on table public.friendships to service_role;
grant select on table public.friendships to authenticated;
grant select, insert, update, delete on table public.blocks to service_role;
grant select on table public.blocks to authenticated;
grant select, insert, update, delete on table public.workout_tags to service_role;
grant select on table public.workout_tags to authenticated;
grant select, insert, update, delete on table public.cheers to service_role;
grant select on table public.cheers to authenticated;
grant select, insert, update, delete on table public.comments to service_role;
grant select on table public.comments to authenticated;
grant select, insert, update, delete on table public.reports to service_role;
grant select on table public.reports to authenticated;
grant select, insert, update, delete on table public.social_notifications to service_role;
grant select on table public.social_notifications to authenticated;
grant select, insert, update, delete on table public.push_tokens to service_role;
grant select on table public.push_tokens to authenticated;

-- ── the one access rule ──────────────────────────────────────────────────────

create function public.social_are_friends(x uuid, y uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.friendships f where f.user_a = least(x, y) and f.user_b = greatest(x, y))
$$;

create function public.social_blocked(x uuid, y uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.blocks b
                 where (b.blocker_id = x and b.blocked_id = y) or (b.blocker_id = y and b.blocked_id = x))
$$;

-- Who reads `owner`'s data while `viewer` looks at `subject`'s profile: the viewer, except that
-- the S7 stand-in friend is a friend of the previewed profile only and a stranger to everyone else.
create function public.social_reader(viewer uuid, owner uuid, subject uuid)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when viewer = public.social_preview_friend() and owner is distinct from subject
    then public.social_preview_public() else viewer end
$$;

-- A workout set to Only me by hand. It stays out of everything others see: its PRs, stats and the
-- leaderboard. A workout that is Only me through the account's default keeps counting there,
-- because those have their own audiences (records, stats, leaderboard).
create function public.social_kept_private(doc jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$ select coalesce(doc ->> 'audience', 'default') = 'only_me' $$;

-- self, friend, other, or blocked (either way).
create function public.social_tier(viewer uuid, owner uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when viewer = owner then 'self'
    when viewer = public.social_preview_friend() then 'friend'
    when public.social_blocked(viewer, owner) then 'blocked'
    when public.social_are_friends(viewer, owner) then 'friend'
    else 'other' end
$$;

-- Everyone counts as Friends while the account is private or a minor's (effectiveAudience).
create function public.social_allows(viewer uuid, owner uuid, audience text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tier text := public.social_tier(viewer, owner);
  s jsonb;
begin
  if tier = 'self' then return true; end if;
  if tier = 'blocked' or audience is null or audience = 'only_me' then return false; end if;
  if audience = 'everyone' then
    s := public.social_settings_of(owner);
    if s ->> 'account' = 'public' and not public.social_is_minor(owner) then return true; end if;
  end if;
  return tier = 'friend';
end;
$$;

-- A workout's own audience after its override.
create function public.social_workout_audience(doc jsonb, settings jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when coalesce(doc ->> 'audience', 'default') = 'default' then settings -> 'audiences' ->> 'workouts' else doc ->> 'audience' end
$$;

-- ── cards ────────────────────────────────────────────────────────────────────

-- How `viewer` relates to `uid`, and the incoming request's id.
create function public.social_relationship(viewer uuid, uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when viewer = uid then jsonb_build_object('relationship', 'self', 'requestId', null)
    when public.social_are_friends(viewer, uid) then jsonb_build_object('relationship', 'friends', 'requestId', null)
    when exists (select 1 from public.friend_requests r where r.from_id = uid and r.to_id = viewer and r.status = 'pending'
                   and r.created_at > now() - make_interval(days => public.social_limit('requestExpiryDays')))
      then jsonb_build_object('relationship', 'incoming', 'requestId',
             (select r.id from public.friend_requests r where r.from_id = uid and r.to_id = viewer and r.status = 'pending' order by r.created_at desc limit 1))
    -- A decline is never announced: the sender keeps seeing Requested until the request expires.
    when exists (select 1 from public.friend_requests r where r.from_id = viewer and r.to_id = uid and r.status in ('pending', 'declined')
                   and r.created_at > now() - make_interval(days => public.social_limit('requestExpiryDays')))
      then jsonb_build_object('relationship', 'requested', 'requestId',
             (select r.id from public.friend_requests r where r.from_id = viewer and r.to_id = uid and r.status in ('pending', 'declined') order by r.created_at desc limit 1))
    else jsonb_build_object('relationship', 'none', 'requestId', null) end
$$;

create function public.social_card(viewer uuid, uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'displayName', p.display_name,
           'avatarPath', p.avatar_path, 'providerAvatarUrl', p.provider_avatar_url) || public.social_relationship(viewer, p.id)
  from public.profiles p where p.id = uid and p.username is not null
$$;

-- ── search and profiles ──────────────────────────────────────────────────────

create function public.social_search(viewer uuid, q text, max_rows integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with term as (
    select lower(btrim(q)) as t,
           replace(replace(replace(lower(btrim(q)), '\', '\\'), '%', '\%'), '_', '\_') as pat
  )
  select coalesce(jsonb_agg(public.social_card(viewer, x.id) order by x.exact desc, x.username), '[]'::jsonb)
  from (
    select p.id, p.username, p.username = (select t from term) as exact
    from public.profiles p
    where p.username is not null and p.onboarded_at is not null and p.id <> viewer
      and not public.social_blocked(viewer, p.id)
      -- Switched off (S6): not found at all; a QR code or invite link still opens the profile.
      and (public.social_settings_of(p.id) ->> 'discoverable')::boolean
      and (
        p.username = (select t from term)
        or (
          not public.social_is_minor(p.id)
          and (p.username like (select pat from term) || '%'
               or lower(p.display_name) like '%' || (select pat from term) || '%')
        )
      )
    order by (p.username = (select t from term)) desc, p.username
    limit least(greatest(max_rows, 1), public.social_limit('searchResults'))
  ) x
$$;

-- The header of a profile and what this viewer may open. Null when not found or blocked.
create function public.social_profile(viewer uuid, uname text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.profiles;
  s jsonb;
  tier text;
  minor boolean;
  acct text;
  open boolean;
  can_body boolean;
  muted boolean;
begin
  select * into p from public.profiles where username = lower(uname) and onboarded_at is not null;
  if not found then return null; end if;
  tier := public.social_tier(viewer, p.id);
  if tier = 'blocked' then return null; end if;
  s := public.social_settings_of(p.id);
  minor := public.social_is_minor(p.id);
  acct := case when minor then 'private' else s ->> 'account' end;
  open := tier in ('self', 'friend') or acct = 'public';
  can_body := public.social_allows(viewer, p.id, s -> 'audiences' ->> 'body');
  select case when f.user_a = viewer then f.muted_by_a else f.muted_by_b end into muted
    from public.friendships f where f.user_a = least(viewer, p.id) and f.user_b = greatest(viewer, p.id);
  return jsonb_build_object(
    'user', public.social_card(viewer, p.id),
    'account', acct,
    'friendsCount', (select count(*) from public.friendships f where f.user_a = p.id or f.user_b = p.id),
    'bio', case when open and public.social_allows(viewer, p.id, s -> 'audiences' ->> 'bio')
                then nullif((select ss.bio from public.social_settings ss where ss.user_id = p.id), '') end,
    'open', open,
    'can', jsonb_build_object(
      'workouts', open and public.social_allows(viewer, p.id, s -> 'audiences' ->> 'workouts'),
      'records', open and public.social_allows(viewer, p.id, s -> 'audiences' ->> 'records'),
      'achievements', open and public.social_allows(viewer, p.id, s -> 'audiences' ->> 'achievements'),
      'stats', open and public.social_allows(viewer, p.id, s -> 'audiences' ->> 'stats'),
      'body', open and can_body,
      'friendsList', open and public.social_allows(viewer, p.id, s -> 'audiences' ->> 'friends_list'),
      'copy', tier = 'friend' and (s ->> 'allowCopy')::boolean),
    'body', case when open and can_body then jsonb_build_object('bodyMassKg', p.body_mass_kg, 'statureM', p.stature_m, 'sex', p.sex) end,
    'muted', coalesce(muted, false),
    'ownerId', p.id
  );
end;
$$;

-- ── requests and friends ─────────────────────────────────────────────────────

-- Send a request. If they already asked me, this accepts theirs. Returns
-- {result, notification}: result is sent | accepted | already_friends | already_requested |
-- not_found | rate_limited | too_many_pending.
create function public.social_request(viewer uuid, uname text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid;
  theirs uuid;
  n uuid;
begin
  select p.id into target from public.profiles p where p.username = lower(uname) and p.onboarded_at is not null;
  if target is null or target = viewer or public.social_blocked(viewer, target) then
    return jsonb_build_object('result', 'not_found');
  end if;
  if public.social_are_friends(viewer, target) then return jsonb_build_object('result', 'already_friends'); end if;
  select r.id into theirs from public.friend_requests r
    where r.from_id = target and r.to_id = viewer and r.status = 'pending' and r.created_at > now() - make_interval(days => public.social_limit('requestExpiryDays'))
    order by r.created_at desc limit 1;
  if theirs is not null then
    return public.social_answer_request(viewer, theirs, true);
  end if;
  -- Expired ones free the pair for a new request.
  update public.friend_requests set status = 'expired', answered_at = now()
    where from_id = viewer and to_id = target and status in ('pending', 'declined') and created_at <= now() - make_interval(days => public.social_limit('requestExpiryDays'));
  if exists (select 1 from public.friend_requests r where r.from_id = viewer and r.to_id = target and r.status in ('pending', 'declined')) then
    return jsonb_build_object('result', 'already_requested');
  end if;
  if (select count(*) from public.friend_requests r where r.from_id = viewer and r.created_at > now() - interval '1 day') >= public.social_limit('requestsPerDay') then
    return jsonb_build_object('result', 'rate_limited');
  end if;
  if (select count(*) from public.friend_requests r where r.from_id = viewer and r.status = 'pending' and r.created_at > now() - make_interval(days => public.social_limit('requestExpiryDays'))) >= public.social_limit('pendingRequests') then
    return jsonb_build_object('result', 'too_many_pending');
  end if;
  insert into public.friend_requests (from_id, to_id) values (viewer, target);
  n := public.social_notify(target, 'friend_request', viewer, '', null);
  return jsonb_build_object('result', 'sent', 'notification', n);
end;
$$;

-- Accept or decline a request sent to the viewer. A decline is silent.
create function public.social_answer_request(viewer uuid, request_id uuid, accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.friend_requests;
  n uuid;
begin
  select * into r from public.friend_requests where id = request_id and to_id = viewer and status = 'pending' for update;
  if not found or public.social_blocked(viewer, r.from_id) then return jsonb_build_object('result', 'not_found'); end if;
  update public.friend_requests set status = case when accept then 'accepted' else 'declined' end, answered_at = now() where id = r.id;
  -- Answered either way, so it no longer waits in the notifications (or the Network tab's count).
  delete from public.social_notifications where recipient_id = viewer and kind = 'friend_request' and actor_id = r.from_id;
  if not accept then return jsonb_build_object('result', 'declined'); end if;
  insert into public.friendships (user_a, user_b) values (least(viewer, r.from_id), greatest(viewer, r.from_id)) on conflict do nothing;
  -- Their open request the other way (if any) is settled too.
  update public.friend_requests set status = 'accepted', answered_at = now()
    where from_id = viewer and to_id = r.from_id and status in ('pending', 'declined');
  n := public.social_notify(r.from_id, 'friend_accept', viewer, '', null);
  return jsonb_build_object('result', 'accepted', 'notification', n);
end;
$$;

create function public.social_cancel_request(viewer uuid, request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.friend_requests;
begin
  update public.friend_requests set status = 'cancelled', answered_at = now()
    where id = request_id and from_id = viewer and status in ('pending', 'declined')
    returning * into r;
  if not found then return false; end if;
  delete from public.social_notifications where recipient_id = r.to_id and kind = 'friend_request' and actor_id = viewer;
  return true;
end;
$$;

-- Silent and mutual. Tags between the two are dropped too.
create function public.social_remove_friend(viewer uuid, other uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.friendships where user_a = least(viewer, other) and user_b = greatest(viewer, other);
  if not found then return false; end if;
  update public.friend_requests set status = 'cancelled', answered_at = now()
    where ((from_id = viewer and to_id = other) or (from_id = other and to_id = viewer)) and status in ('pending', 'declined');
  return true;
end;
$$;

create function public.social_mute(viewer uuid, other uuid, muted boolean)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with u as (
    update public.friendships f
      set muted_by_a = case when f.user_a = viewer then muted else f.muted_by_a end,
          muted_by_b = case when f.user_b = viewer then muted else f.muted_by_b end
    where f.user_a = least(viewer, other) and f.user_b = greatest(viewer, other)
    returning 1)
  select exists (select 1 from u)
$$;

-- Block: ends the friendship, requests and tags both ways; the other person is not told.
create function public.social_block(viewer uuid, other uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if viewer = other or not exists (select 1 from auth.users u where u.id = other) then return false; end if;
  insert into public.blocks (blocker_id, blocked_id) values (viewer, other) on conflict do nothing;
  delete from public.friendships where user_a = least(viewer, other) and user_b = greatest(viewer, other);
  update public.friend_requests set status = 'cancelled', answered_at = now()
    where ((from_id = viewer and to_id = other) or (from_id = other and to_id = viewer)) and status in ('pending', 'declined');
  delete from public.workout_tags where (owner_id = viewer and user_id = other) or (owner_id = other and user_id = viewer);
  delete from public.social_notifications where (recipient_id = viewer and actor_id = other) or (recipient_id = other and actor_id = viewer);
  return true;
end;
$$;

create function public.social_unblock(viewer uuid, other uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with d as (delete from public.blocks where blocker_id = viewer and blocked_id = other returning 1)
  select exists (select 1 from d)
$$;

create function public.social_lists(viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'incoming', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'from', public.social_card(viewer, r.from_id), 'at', r.created_at) order by r.created_at desc)
                 from public.friend_requests r
                 where r.to_id = viewer and r.status = 'pending' and r.created_at > now() - make_interval(days => public.social_limit('requestExpiryDays'))
                   and not public.social_blocked(viewer, r.from_id)), '[]'::jsonb),
    'sent', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'to', public.social_card(viewer, r.to_id), 'at', r.created_at) order by r.created_at desc)
                 from public.friend_requests r
                 where r.from_id = viewer and r.status in ('pending', 'declined') and r.created_at > now() - make_interval(days => public.social_limit('requestExpiryDays'))), '[]'::jsonb),
    'friends', coalesce((select jsonb_agg(public.social_card(viewer, x.other) || jsonb_build_object('muted', x.muted))
                 from (select case when f.user_a = viewer then f.user_b else f.user_a end as other,
                              case when f.user_a = viewer then f.muted_by_a else f.muted_by_b end as muted
                       from public.friendships f where f.user_a = viewer or f.user_b = viewer) x), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'displayName', p.display_name,
                   'avatarPath', p.avatar_path, 'providerAvatarUrl', p.provider_avatar_url, 'at', b.created_at) order by b.created_at desc)
                 from public.blocks b join public.profiles p on p.id = b.blocked_id where b.blocker_id = viewer), '[]'::jsonb)
  )
$$;

-- A user's friends, if the viewer may see that list.
create function public.social_friends_of(viewer uuid, owner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.social_allows(viewer, owner, public.social_settings_of(owner) -> 'audiences' ->> 'friends_list') then
    coalesce((select jsonb_agg(public.social_card(viewer, x.other) || jsonb_build_object('muted', false))
      from (select case when f.user_a = owner then f.user_b else f.user_a end as other
            from public.friendships f where f.user_a = owner or f.user_b = owner) x
      where not public.social_blocked(viewer, x.other)), '[]'::jsonb) end
$$;

-- ── what others see: workouts, shares, feed ──────────────────────────────────

-- Workouts and shares this viewer may see, newest first, as raw rows the API turns into viewer
-- copies (packages/shared social.ts viewerCopy). `owners` null = the feed (self + unmuted
-- friends); else one profile's activity, plus workouts it was tagged in and accepted.
create function public.social_items(viewer uuid, profile_owner uuid, before_at timestamptz, before_key text, max_rows integer,
                                     only_kind text default null, only_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with people as (
    select viewer as uid
    where profile_owner is null
    union
    select case when f.user_a = viewer then f.user_b else f.user_a end
    from public.friendships f
    where profile_owner is null and (f.user_a = viewer or f.user_b = viewer)
      and not (case when f.user_a = viewer then f.muted_by_a else f.muted_by_b end)
    union
    select profile_owner where profile_owner is not null
  ),
  share_items as (
    select 'share' as kind, s.user_id as owner_id, s.id as item_id, (s.doc ->> 'createdAt')::timestamptz as at, s.doc as share, w.doc as workout,
           viewer as reader
    from public.shares s
    join people pe on pe.uid = s.user_id
    join public.workouts w on w.user_id = s.user_id and w.id = s.workout_id and w.deleted_at is null
    where s.deleted_at is null
      and (only_id is null or (only_kind = 'share' and s.id = only_id))
      and public.social_allows(viewer, s.user_id, s.doc ->> 'audience')
  ),
  workout_items as (
    select 'workout' as kind, w.user_id as owner_id, w.id as item_id, w.started_at as at, null::jsonb as share, w.doc as workout,
           viewer as reader
    from public.workouts w
    join people pe on pe.uid = w.user_id
    where w.deleted_at is null and w.doc ->> 'endedAt' is not null
      and (only_id is null or (only_kind = 'workout' and w.id = only_id))
      and public.social_allows(viewer, w.user_id, public.social_workout_audience(w.doc, public.social_settings_of(w.user_id)))
      -- A whole-workout share already shows it.
      and not exists (select 1 from share_items si where si.owner_id = w.user_id and si.share ->> 'workoutId' = w.id::text and si.share ->> 'kind' = 'workout')
    union all
    -- On a profile: workouts others tagged this person in, once accepted. Read by the stand-in
    -- reader (social_reader), so a preview only counts as a friend of the profile it previews.
    select 'workout', w.user_id, w.id, w.started_at, null::jsonb, w.doc, public.social_reader(viewer, w.user_id, profile_owner)
    from public.workout_tags t
    join public.workouts w on w.user_id = t.owner_id and w.id = t.workout_id and w.deleted_at is null
    where profile_owner is not null and t.user_id = profile_owner and t.status = 'accepted' and only_id is null
      and public.social_allows(public.social_reader(viewer, w.user_id, profile_owner), w.user_id,
                               public.social_workout_audience(w.doc, public.social_settings_of(w.user_id)))
  ),
  everything as (
    select * from share_items union all select * from workout_items
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', e.kind, 'ownerId', e.owner_id, 'id', e.item_id, 'at', e.at, 'share', e.share, 'workout', e.workout,
      'key', e.kind || '.' || e.owner_id || '.' || e.item_id,
      'showBody', public.social_allows(e.reader, e.owner_id, public.social_settings_of(e.owner_id) -> 'audiences' ->> 'body'),
      'showRecords', public.social_allows(e.reader, e.owner_id, public.social_settings_of(e.owner_id) -> 'audiences' ->> 'records')
                     and not public.social_kept_private(e.workout),
      'hideWeights', e.owner_id <> viewer and (public.social_settings_of(e.owner_id) ->> 'hideWeightsByDefault')::boolean,
      'cheers', (select count(*) from public.cheers c where c.item_kind = e.kind and c.owner_id = e.owner_id and c.item_id = e.item_id
                   and not public.social_blocked(viewer, c.user_id)),
      'cheered', exists (select 1 from public.cheers c where c.item_kind = e.kind and c.owner_id = e.owner_id and c.item_id = e.item_id and c.user_id = viewer),
      'comments', (select count(*) from public.comments c where c.item_kind = e.kind and c.owner_id = e.owner_id and c.item_id = e.item_id
                     and c.deleted_at is null and not public.social_blocked(viewer, c.user_id)),
      'companions', coalesce((select jsonb_agg(t.user_id) from public.workout_tags t
                       where t.owner_id = e.owner_id and t.workout_id::text = e.workout ->> 'id' and t.status = 'accepted'
                         and not public.social_blocked(viewer, t.user_id)), '[]'::jsonb)
    ) order by e.at desc, e.kind || '.' || e.owner_id || '.' || e.item_id desc), '[]'::jsonb)
  from (
    select * from everything
    where before_at is null or (at, kind || '.' || owner_id || '.' || item_id) < (before_at, before_key)
    order by at desc, kind || '.' || owner_id || '.' || item_id desc
    limit least(greatest(max_rows, 1), public.social_limit('feedPage'))
  ) e
$$;

-- One item by its key, if the viewer may see it (same shape as a social_items row).
create function public.social_item(viewer uuid, item_kind text, owner uuid, item uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select r from jsonb_array_elements(public.social_items(viewer, owner, null, null, 1, item_kind, item)) r
  where (r ->> 'ownerId')::uuid = owner
  limit 1
$$;

-- Records (as events in workout docs) of workouts whose PRs the viewer may see.
create function public.social_record_workouts(viewer uuid, owner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.social_allows(viewer, owner, public.social_settings_of(owner) -> 'audiences' ->> 'records') then
    coalesce((select jsonb_agg(w.doc order by w.started_at)
      from public.workouts w
      where w.user_id = owner and w.deleted_at is null and w.doc ->> 'endedAt' is not null
        and not public.social_kept_private(w.doc)
        and jsonb_array_length(coalesce(w.doc -> 'records', '[]'::jsonb)) > 0), '[]'::jsonb) end
$$;

-- Finished workouts since `since` for a stats summary or the leaderboard: owner's own call
-- decides; returns null when the viewer may not see that owner's stats.
create function public.social_stat_workouts(viewer uuid, owner uuid, since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.social_allows(viewer, owner, public.social_settings_of(owner) -> 'audiences' ->> 'stats') then
    coalesce((select jsonb_agg(jsonb_build_object('startedAt', w.doc -> 'startedAt', 'endedAt', w.doc -> 'endedAt', 'exercises', w.doc -> 'exercises'))
      from public.workouts w
      where w.user_id = owner and w.deleted_at is null and w.started_at >= since and w.doc ->> 'endedAt' is not null
        and not public.social_kept_private(w.doc)), '[]'::jsonb) end
$$;

-- Weekly leaderboard (S14): the viewer and friends who opted in. Their finished workouts since `since`.
create function public.social_leaderboard(viewer uuid, since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('user', public.social_card(viewer, x.uid), 'workouts',
           coalesce((select jsonb_agg(jsonb_build_object('startedAt', w.doc -> 'startedAt', 'endedAt', w.doc -> 'endedAt', 'exercises', w.doc -> 'exercises'))
                     from public.workouts w where w.user_id = x.uid and w.deleted_at is null and w.started_at >= since and w.doc ->> 'endedAt' is not null
                       and not public.social_kept_private(w.doc)), '[]'::jsonb))), '[]'::jsonb)
  from (
    select viewer as uid where (public.social_settings_of(viewer) ->> 'leaderboard')::boolean and not public.social_is_minor(viewer)
    union
    select case when f.user_a = viewer then f.user_b else f.user_a end
    from public.friendships f
    where (f.user_a = viewer or f.user_b = viewer)
      and (public.social_settings_of(case when f.user_a = viewer then f.user_b else f.user_a end) ->> 'leaderboard')::boolean
      and not public.social_is_minor(case when f.user_a = viewer then f.user_b else f.user_a end)
  ) x
$$;

-- S9: a friend's workout to copy, if they allow copying and the viewer may see it.
create function public.social_copy_source(viewer uuid, owner uuid, workout uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('workout', w.doc, 'exercises',
           coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'doc', e.doc || '{"imagePath": null}'::jsonb))
                     from public.exercises e
                     where e.owner_id = owner and e.id in (select x ->> 'exerciseId' from jsonb_array_elements(w.doc -> 'exercises') x)), '[]'::jsonb))
  from public.workouts w
  where w.user_id = owner and w.id = workout and w.deleted_at is null
    and public.social_tier(viewer, owner) = 'friend'
    and (public.social_settings_of(owner) ->> 'allowCopy')::boolean
    and public.social_allows(viewer, owner, public.social_workout_audience(w.doc, public.social_settings_of(owner)))
$$;

-- Body fraction of the exercises named (catalogue and the owner's own), for viewer copies.
create function public.social_body_fractions(owner uuid, ids text[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(e.id, coalesce((e.doc ->> 'bodyFraction')::double precision, 0)), '{}'::jsonb)
  from public.exercises e where e.id = any (ids) and (e.owner_id is null or e.owner_id = owner)
$$;

-- What a viewer's copy of this owner's workouts keeps: body figures, records, weights.
create function public.social_view_flags(viewer uuid, owner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select public.social_settings_of(owner) as v)
  select jsonb_build_object(
    'showBody', public.social_allows(viewer, owner, (select v from s) -> 'audiences' ->> 'body'),
    'showRecords', public.social_allows(viewer, owner, (select v from s) -> 'audiences' ->> 'records'),
    'hideWeights', viewer <> owner and ((select v from s) ->> 'hideWeightsByDefault')::boolean)
$$;

-- ── cheers, comments ─────────────────────────────────────────────────────────

create function public.social_cheer(viewer uuid, item_kind text, owner uuid, item uuid, cheer boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n uuid;
begin
  if public.social_item(viewer, item_kind, owner, item) is null then return jsonb_build_object('result', 'not_found'); end if;
  if cheer then
    insert into public.cheers (item_kind, owner_id, item_id, user_id) values (item_kind, owner, item, viewer) on conflict do nothing;
    if found and owner <> viewer then n := public.social_notify(owner, 'cheer', viewer, item_kind || '.' || owner || '.' || item, null); end if;
  else
    delete from public.cheers where item_kind = social_cheer.item_kind and owner_id = owner and item_id = item and user_id = viewer;
  end if;
  return jsonb_build_object('result', 'ok', 'notification', n);
end;
$$;

-- Who cheered an item the viewer may see.
create function public.social_cheerers(viewer uuid, item_kind text, owner uuid, item uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.social_item(viewer, item_kind, owner, item) is not null then
    coalesce((select jsonb_agg(public.social_card(viewer, c.user_id) order by c.created_at desc)
      from public.cheers c
      where c.item_kind = social_cheerers.item_kind and c.owner_id = owner and c.item_id = item
        and not public.social_blocked(viewer, c.user_id)), '[]'::jsonb) end
$$;

-- The owner removes someone's cheer from their own item.
create function public.social_remove_cheer(viewer uuid, item_kind text, item uuid, cheerer uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.cheers c where c.item_kind = social_remove_cheer.item_kind and c.owner_id = viewer and c.item_id = item and c.user_id = cheerer;
  return found;
end;
$$;

create function public.social_comments(viewer uuid, item_kind text, owner uuid, item uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.social_item(viewer, item_kind, owner, item) is not null then
    coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'author', public.social_card(viewer, c.user_id), 'body', c.body,
                'at', c.created_at, 'mine', c.user_id = viewer) order by c.created_at)
      from public.comments c
      where c.item_kind = social_comments.item_kind and c.owner_id = owner and c.item_id = item and c.deleted_at is null
        and not public.social_blocked(viewer, c.user_id)), '[]'::jsonb) end
$$;

create function public.social_comment(viewer uuid, item_kind text, owner uuid, item uuid, body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid;
  n uuid;
begin
  if public.social_item(viewer, item_kind, owner, item) is null then return jsonb_build_object('result', 'not_found'); end if;
  insert into public.comments (item_kind, owner_id, item_id, user_id, body) values (item_kind, owner, item, viewer, btrim(body)) returning id into cid;
  if owner <> viewer then n := public.social_notify(owner, 'comment', viewer, item_kind || '.' || owner || '.' || item, null); end if;
  return jsonb_build_object('result', 'ok', 'id', cid, 'notification', n);
end;
$$;

-- The author, or the owner of the post, may delete a comment.
create function public.social_delete_comment(viewer uuid, comment_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with d as (update public.comments set deleted_at = now()
             where id = comment_id and deleted_at is null and (user_id = viewer or owner_id = viewer) returning 1)
  select exists (select 1 from d)
$$;

-- ── tags (S11) ───────────────────────────────────────────────────────────────

-- After the owner pushes a workout: tag the friends it names (new ones get a notification), drop
-- tags it no longer names, and tell friends who asked for it about new PRs. Returns notification ids.
create function public.social_after_workout(owner uuid, workout uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.workouts;
  friend uuid;
  t uuid;
  n uuid;
  out uuid[] := '{}';
begin
  select * into w from public.workouts where user_id = owner and id = workout;
  if not found then return '[]'::jsonb; end if;
  if w.deleted_at is not null then
    delete from public.workout_tags where owner_id = owner and workout_id = workout;
    return '[]'::jsonb;
  end if;
  delete from public.workout_tags
    where owner_id = owner and workout_id = workout
      and user_id::text not in (select jsonb_array_elements_text(coalesce(w.doc -> 'companions', '[]'::jsonb)));
  for friend in select x::uuid from jsonb_array_elements_text(coalesce(w.doc -> 'companions', '[]'::jsonb)) x loop
    continue when not public.social_are_friends(owner, friend);
    insert into public.workout_tags (owner_id, workout_id, user_id) values (owner, workout, friend)
      on conflict (owner_id, workout_id, user_id) do nothing returning id into t;
    if t is not null then
      n := public.social_notify(friend, 'tag', owner, 'workout.' || owner || '.' || workout, t);
      out := out || n;
    end if;
    t := null;
  end loop;
  if w.doc ->> 'endedAt' is not null and jsonb_array_length(coalesce(w.doc -> 'records', '[]'::jsonb)) > 0
     and not public.social_kept_private(w.doc) then
    for friend in
      select case when f.user_a = owner then f.user_b else f.user_a end
      from public.friendships f where f.user_a = owner or f.user_b = owner
    loop
      continue when not (public.social_settings_of(friend) -> 'notify' ->> 'friend_record')::boolean;
      continue when not public.social_allows(friend, owner, public.social_settings_of(owner) -> 'audiences' ->> 'records');
      -- Once per workout: an edit later doesn't notify again.
      continue when exists (select 1 from public.social_notifications x where x.recipient_id = friend and x.kind = 'friend_record'
                              and x.actor_id = owner and x.item_key = 'workout.' || owner || '.' || workout);
      n := public.social_notify(friend, 'friend_record', owner, 'workout.' || owner || '.' || workout, null);
      out := out || n;
    end loop;
  end if;
  return to_jsonb(out);
end;
$$;

create function public.social_answer_tag(viewer uuid, tag uuid, accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.workout_tags;
  n uuid;
begin
  update public.workout_tags set status = case when accept then 'accepted' else 'declined' end, answered_at = now()
    where id = tag and user_id = viewer and status = 'pending' returning * into t;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  if accept then n := public.social_notify(t.owner_id, 'tag_accept', viewer, 'workout.' || t.owner_id || '.' || t.workout_id, null); end if;
  return jsonb_build_object('result', 'ok', 'notification', n);
end;
$$;

-- ── notifications ────────────────────────────────────────────────────────────

-- Adds (or refreshes) one notification and returns its id.
create function public.social_notify(recipient uuid, kind text, actor uuid, item_key text, tag uuid)
returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into public.social_notifications (recipient_id, kind, actor_id, item_key, tag_id)
  values (recipient, kind, actor, coalesce(item_key, ''), tag)
  on conflict (recipient_id, kind, actor_id, item_key) do update
    set created_at = now(), read_at = null, push_due = true, tag_id = excluded.tag_id
  returning id
$$;

create function public.social_notifications_of(viewer uuid, max_rows integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'actor', public.social_card(viewer, n.actor_id),
                 'item', nullif(n.item_key, ''), 'tagId', n.tag_id,
                 'tagStatus', (select t.status from public.workout_tags t where t.id = n.tag_id),
                 'at', n.created_at, 'read', n.read_at is not null) order by n.created_at desc)
               from (select * from public.social_notifications n
                     where n.recipient_id = viewer and not public.social_blocked(viewer, n.actor_id)
                     order by n.created_at desc limit least(greatest(max_rows, 1), public.social_limit('notificationsPage'))) n), '[]'::jsonb),
    'unread', (select count(*) from public.social_notifications n where n.recipient_id = viewer and n.read_at is null
                 and not public.social_blocked(viewer, n.actor_id))
  )
$$;

-- Push targets for new notifications, marking them pushed. Skips what the recipient switched off
-- (S15) and groups cheers and comments: one push per post per hour.
create function public.social_claim_pushes(ids uuid[])
returns jsonb
language sql
security definer
set search_path = ''
as $$
  -- Cheers and comments on one post share one push per pushGroupMinutes, counting pushes already
  -- sent (this row's own included) and allowing one from this batch.
  with due as (
    select n.*, case when n.kind in ('cheer', 'comment') then n.recipient_id::text || '|' || n.item_key else n.id::text end as push_group
    from public.social_notifications n
    where n.id = any (ids) and n.push_due
      and (public.social_settings_of(n.recipient_id) -> 'notify' ->> n.kind)::boolean
      and not (n.kind in ('cheer', 'comment') and exists (
        select 1 from public.social_notifications o
        where o.recipient_id = n.recipient_id and o.item_key = n.item_key and o.kind in ('cheer', 'comment')
          and o.pushed_at > now() - make_interval(mins => public.social_limit('pushGroupMinutes'))))
  ),
  picked as (
    select distinct on (push_group) * from due order by push_group, created_at
  ),
  marked as (
    update public.social_notifications n set pushed_at = now(), push_due = false from picked p where n.id = p.id returning n.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'kind', p.kind, 'item', nullif(p.item_key, ''),
      'actor', (select jsonb_build_object('username', a.username, 'displayName', a.display_name) from public.profiles a where a.id = p.actor_id),
      'tokens', coalesce((select jsonb_agg(t.token) from public.push_tokens t where t.user_id = p.recipient_id), '[]'::jsonb))), '[]'::jsonb)
  from picked p where p.id in (select id from marked)
$$;

-- ── grants: only the API's service role calls these ──────────────────────────

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and (p.proname like 'social\_%')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;

-- ── sync: shares ride the same push and pull as the user's other documents ───

create or replace function public.sync_push(changes jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  c jsonb;
  stamp timestamptz;
  results jsonb := '[]'::jsonb;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = 'insufficient_privilege';
  end if;
  for c in select * from jsonb_array_elements(changes) loop
    begin
      stamp := (c ->> 'updatedAt')::timestamptz;
      case c ->> 'entity'
        when 'workout' then
          if c ->> 'op' = 'upsert' then
            insert into public.workouts as w (user_id, id, doc, started_at, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', (c -> 'doc' ->> 'startedAt')::timestamptz, stamp, null)
            on conflict (user_id, id) do update
              set doc = excluded.doc, started_at = excluded.started_at, updated_at = excluded.updated_at, deleted_at = null
              where w.updated_at <= excluded.updated_at;
          else
            update public.workouts set deleted_at = stamp, updated_at = stamp
              where user_id = uid and id = (c ->> 'id')::uuid and updated_at <= stamp;
          end if;
        when 'exercise' then
          if c ->> 'op' = 'upsert' then
            insert into public.exercises as e (id, owner_id, doc, forked_from_id, updated_at, deleted_at)
            values (c ->> 'id', uid, c -> 'doc', c -> 'doc' ->> 'forkedFromId', stamp, null)
            on conflict (id) do update
              set doc = excluded.doc, forked_from_id = excluded.forked_from_id, updated_at = excluded.updated_at, deleted_at = null
              where e.owner_id = uid and e.updated_at <= excluded.updated_at;
          elsif jsonb_typeof(c -> 'doc') = 'object' then
            -- The document stays: old workouts still show its name and muscles. With the last
            -- document attached, a record the server never saw (made and deleted offline) is kept
            -- as a tombstone too.
            insert into public.exercises as e (id, owner_id, doc, forked_from_id, updated_at, deleted_at)
            values (c ->> 'id', uid, c -> 'doc', c -> 'doc' ->> 'forkedFromId', stamp, stamp)
            on conflict (id) do update
              set deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
              where e.owner_id = uid and e.updated_at <= excluded.updated_at;
          else
            update public.exercises set deleted_at = stamp, updated_at = stamp
              where owner_id = uid and id = c ->> 'id' and updated_at <= stamp;
          end if;
        when 'exercise_pref' then
          if c ->> 'op' = 'upsert' then
            insert into public.exercise_prefs as p (user_id, exercise_id, doc, updated_at, deleted_at)
            values (uid, c ->> 'id', c -> 'doc', stamp, null)
            on conflict (user_id, exercise_id) do update
              set doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = null
              where p.updated_at <= excluded.updated_at;
          else
            update public.exercise_prefs set deleted_at = stamp, updated_at = stamp
              where user_id = uid and exercise_id = c ->> 'id' and updated_at <= stamp;
          end if;
        when 'template' then
          if c ->> 'op' = 'upsert' then
            insert into public.workout_templates as t (user_id, id, doc, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', stamp, null)
            on conflict (user_id, id) do update
              set doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = null
              where t.updated_at <= excluded.updated_at;
          elsif jsonb_typeof(c -> 'doc') = 'object' then
            -- The document stays: workouts done from it still show its name. With the last
            -- document attached, a template made and deleted offline is kept as a tombstone too.
            insert into public.workout_templates as t (user_id, id, doc, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', stamp, stamp)
            on conflict (user_id, id) do update
              set deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
              where t.updated_at <= excluded.updated_at;
          else
            update public.workout_templates set deleted_at = stamp, updated_at = stamp
              where user_id = uid and id = (c ->> 'id')::uuid and updated_at <= stamp;
          end if;
        when 'routine' then
          if c ->> 'op' = 'upsert' then
            insert into public.workout_routines as r (user_id, id, doc, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', stamp, null)
            on conflict (user_id, id) do update
              set doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = null
              where r.updated_at <= excluded.updated_at;
          elsif jsonb_typeof(c -> 'doc') = 'object' then
            -- Workouts done for it still name it, so the document stays (a tombstone).
            insert into public.workout_routines as r (user_id, id, doc, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', stamp, stamp)
            on conflict (user_id, id) do update
              set deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
              where r.updated_at <= excluded.updated_at;
          else
            update public.workout_routines set deleted_at = stamp, updated_at = stamp
              where user_id = uid and id = (c ->> 'id')::uuid and updated_at <= stamp;
          end if;
        when 'share' then
          -- A deleted share is gone for viewers at once; the row stays as a tombstone for sync.
          if c ->> 'op' = 'upsert' then
            insert into public.shares as s (user_id, id, doc, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', stamp, null)
            on conflict (user_id, id) do update
              set doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = null
              where s.updated_at <= excluded.updated_at;
          elsif jsonb_typeof(c -> 'doc') = 'object' then
            insert into public.shares as s (user_id, id, doc, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', stamp, stamp)
            on conflict (user_id, id) do update
              set deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
              where s.updated_at <= excluded.updated_at;
          else
            update public.shares set deleted_at = stamp, updated_at = stamp
              where user_id = uid and id = (c ->> 'id')::uuid and updated_at <= stamp;
          end if;
        else
          raise exception 'unknown entity %', c ->> 'entity';
      end case;
      results := results || jsonb_build_object('seq', c -> 'seq', 'status', 'ok');
    exception when others then
      results := results || jsonb_build_object('seq', c -> 'seq', 'status', 'rejected', 'error', sqlerrm);
    end;
  end loop;
  return results;
end;
$$;
revoke execute on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated, service_role;

create or replace function public.sync_pull(after_at timestamptz, after_key text, max_rows integer)
returns table (entity text, id text, doc jsonb, updated_at timestamptz, deleted boolean, changed_at timestamptz, key text)
language sql
stable -- one cutoff for the whole statement (statement_timestamp), never per row
security invoker
set search_path = ''
as $$
  with mine as (
    select 'workout' as entity, w.id::text as id, w.doc, w.updated_at, w.deleted_at is not null as deleted, w.changed_at
      from public.workouts w where w.user_id = (select auth.uid())
    union all
    select 'exercise', e.id, e.doc, e.updated_at, e.deleted_at is not null, e.changed_at
      from public.exercises e where e.owner_id = (select auth.uid())
    union all
    select 'exercise_pref', p.exercise_id, p.doc, p.updated_at, p.deleted_at is not null, p.changed_at
      from public.exercise_prefs p where p.user_id = (select auth.uid())
    union all
    select 'template', t.id::text, t.doc, t.updated_at, t.deleted_at is not null, t.changed_at
      from public.workout_templates t where t.user_id = (select auth.uid())
    union all
    select 'routine', r.id::text, r.doc, r.updated_at, r.deleted_at is not null, r.changed_at
      from public.workout_routines r where r.user_id = (select auth.uid())
    union all
    select 'share', s.id::text, s.doc, s.updated_at, s.deleted_at is not null, s.changed_at
      from public.shares s where s.user_id = (select auth.uid())
  )
  select m.entity, m.id, m.doc, m.updated_at, m.deleted, m.changed_at, m.entity || ':' || m.id as key
  from mine m
  where m.changed_at < statement_timestamp() - interval '30 seconds'
    and (after_at is null or (m.changed_at, m.entity || ':' || m.id) > (after_at, after_key))
  order by m.changed_at, key
  limit least(greatest(max_rows, 1), 500);
$$;
revoke execute on function public.sync_pull(timestamptz, text, integer) from public, anon;
grant execute on function public.sync_pull(timestamptz, text, integer) to authenticated, service_role;
