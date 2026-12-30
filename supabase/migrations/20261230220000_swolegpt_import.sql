-- Bringing a SwoleGPT account over (ADR 0097, docs/features/swolegpt-import.md). Three tables of the
-- server's own: the phone never has them. Everything here is added; nothing that exists is changed.

create table app.swolegpt_links (                             -- which SwoleGPT account is this person's
  owner_id uuid primary key references app.accounts on delete cascade,
  account text not null check (char_length(account) between 1 and 200),
  time_zone text not null check (char_length(time_zone) between 1 and 64),   -- where they trained, as they said
  linked_at timestamptz not null default now(),
  constraint swolegpt_links__account__taken unique (account));             -- one history goes to one Swole account

create table app.swolegpt_imports (
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  state text not null check (state in ('signing_in','review','saved','undone')),
  time_zone text not null check (char_length(time_zone) between 1 and 64),
  began_at timestamptz not null default now(),
  -- the sign-in: what comes back has to name the state, and the code is worth nothing without the verifier
  oauth_state text, code_verifier text,
  -- the account as SwoleGPT gave it: JSON text, since jsonb can't hold every character a record can
  export text, exported_at timestamptz,
  meals jsonb,                                                -- their pick for a meal Swole no longer has: old name -> meal slot
  failure text check (char_length(failure) <= 500),           -- the last save that didn't go through
  adds jsonb,                                                 -- how much of each kind it brought
  change_set_id uuid, saved_at timestamptz, undone_at timestamptz,
  primary key (owner_id, id),
  check ((state = 'signing_in') = (oauth_state is not null and code_verifier is not null)),
  check ((state = 'signing_in') = (export is null and exported_at is null)),
  check ((state in ('saved','undone')) = (change_set_id is not null and saved_at is not null and adds is not null)),
  check ((state = 'undone') = (undone_at is not null)));
create unique index swolegpt_imports_open on app.swolegpt_imports (owner_id) where state in ('signing_in','review');

create table app.swolegpt_records (                           -- what an import made, so the next one leaves it alone
  owner_id uuid not null, import_id uuid not null,
  id text not null,                                           -- the record's id in Swole
  made boolean not null,                                      -- false: they had it in both apps and kept Swole's
  primary key (owner_id, import_id, id),
  foreign key (owner_id, import_id) references app.swolegpt_imports on delete cascade);

alter table app.swolegpt_links enable row level security;
alter table app.swolegpt_imports enable row level security;
alter table app.swolegpt_records enable row level security;
-- The person's own app, and the import itself (it writes as the system, so its changes are kept and undone as one). No agent.
create policy own on app.swolegpt_links for all to swole_api using (owner_id = (select sync.uid()) and (select sync.actor_kind()) in ('app','system'))
  with check (owner_id = (select sync.uid()) and (select sync.actor_kind()) in ('app','system'));
create policy own on app.swolegpt_imports for all to swole_api using (owner_id = (select sync.uid()) and (select sync.actor_kind()) in ('app','system'))
  with check (owner_id = (select sync.uid()) and (select sync.actor_kind()) in ('app','system'));
create policy own on app.swolegpt_records for all to swole_api using (owner_id = (select sync.uid()) and (select sync.actor_kind()) in ('app','system'))
  with check (owner_id = (select sync.uid()) and (select sync.actor_kind()) in ('app','system'));
grant select, insert, update, delete on app.swolegpt_links to swole_api;
grant select, insert, update, delete on app.swolegpt_imports to swole_api;
grant select, insert on app.swolegpt_records to swole_api;
