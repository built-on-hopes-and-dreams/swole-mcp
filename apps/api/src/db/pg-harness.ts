// Throwaway Postgres for SQL tests: initdb into a temp dir, listen on a unix socket only, stub the
// parts of Supabase the baseline touches (auth.uid(), auth.users, storage, realtime, the Supabase
// roles), then apply the baseline migration and every seed as the owner (`postgres`), as
// `supabase db push --include-seed` does. Tests run their SQL as the API's role `swole_api` inside a
// unit of work opened by `sync.begin` (`Pg.api`), so RLS applies exactly as it does to the API.
// Tests skip when no Postgres binaries are found (set PG_BIN to point at them), so laptops without
// Postgres still pass.
import { execFile, execFileSync } from 'node:child_process';
import { chownSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SUPABASE = join(import.meta.dirname, '../../../../supabase');
/** The migrations and seeds, in the order `supabase db push --include-seed` runs them. */
export function schemaFiles(): string[] {
  const list = (d: string) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.sql')).sort().map((f) => join(d, f)) : []);
  return [...list(join(SUPABASE, 'migrations')), ...list(join(SUPABASE, 'seeds'))];
}

function findBin(): string | null {
  const candidates = [process.env.PG_BIN];
  if (existsSync('/usr/lib/postgresql')) {
    for (const v of readdirSync('/usr/lib/postgresql').sort().reverse()) candidates.push(`/usr/lib/postgresql/${v}/bin`);
  }
  for (const c of candidates) if (c && existsSync(join(c, 'initdb')) && existsSync(join(c, 'psql'))) return c;
  return null;
}

export const PG_BIN = findBin();

/**
 * What Supabase sets differently from Postgres's own defaults and a query's answer can depend on
 * (its postgresql.conf: https://github.com/supabase/postgres, ansible/files/postgresql_config), so a
 * test meets them before a phone does.
 */
const SUPABASE_SETTINGS = '-c extra_float_digits=0 -c timezone=UTC';
/** The tests' own psql reads every digit: it checks what is stored, not how Supabase would write it. */
const PSQL_ENV = { ...process.env, PGOPTIONS: '-c extra_float_digits=1' };

const AUTH_STUB = `
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- The parts of Supabase Storage our migrations use (bucket rows, object policies, foldername()).
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to authenticated, service_role;
-- The parts of Supabase Realtime our migrations use: send() keeps each broadcast in
-- realtime.messages (as Supabase does), topic() reads the topic a test sets.
create schema realtime;
create table realtime.messages (
  id bigserial primary key, topic text not null, extension text not null, event text,
  payload jsonb, private boolean, inserted_at timestamptz not null default clock_timestamp()
);
alter table realtime.messages enable row level security;
create function realtime.topic() returns text language sql stable as $$
  select nullif(current_setting('realtime.topic', true), '')
$$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
language sql as $$
  insert into realtime.messages (topic, extension, event, payload, private) values (topic, 'broadcast', event, payload, private)
$$;
grant usage on schema realtime to anon, authenticated, service_role;
grant select on realtime.messages to authenticated, service_role;
`;

/** Who runs the SQL at Supabase's door (Storage, Realtime): a role, the user's id, and any extra JWT claims. */
export interface As {
  role?: 'authenticated' | 'service_role' | 'anon';
  uid?: string;
  claims?: Record<string, unknown>;
}

/**
 * Who a unit of work runs for, as the API calls `sync.begin`. `changeSet` opens a command (a change
 * set row is inserted first, as the runner does); without it the unit of work only reads.
 */
export interface Actor {
  owner: string;
  kind: 'app' | 'agent' | 'system';
  /** Sync client id | OAuth client id | job name. */
  id?: string;
  name?: string;
  scopes?: readonly string[];
  changeSet?: string;
  command?: string;
}

const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

/** SQL for one unit of work as `swole_api`: sync.begin, the change set row when writing, the body, commit. */
export function unitOfWork(a: Actor, body: string): string {
  const id = a.id ?? (a.kind === 'agent' ? 'test-agent' : a.kind === 'system' ? 'test-job' : '00000000-0000-4000-8000-0000000000c1');
  const name = a.name ?? (a.kind === 'agent' ? 'Claude' : a.kind);
  const scopes = a.scopes ? q(a.scopes.join(',')) : 'null';
  const cs = a.changeSet ? q(a.changeSet) : 'null';
  const open = a.changeSet
    ? `insert into sync.change_sets (owner_id, id, status, actor_kind, actor_id, actor_name, client_mutation_id, command, input, read_class, issued_at)
       values (${q(a.owner)}, ${cs}, 'committed', ${q(a.kind)}, ${q(id)}, ${q(name)}, ${a.kind === 'app' ? '1' : 'null'}, ${q(a.command ?? 'test')}, '{}', 'training', now());\n`
    : '';
  return `begin;\nset local role swole_api;\nselect sync.begin(${q(a.owner)}, ${q(a.kind)}, ${q(id)}, ${q(name)}, ${scopes}, ${cs}, null) \\g /dev/null\n${open}${body}\ncommit;\n`;
}

export interface Pg {
  /** The socket directory: a client connects with host = this, user = a role, database postgres. */
  host: string;
  /** Run SQL as the owner, or as a Supabase role; the last statement's single text value is returned (trimmed). */
  sql(text: string, as?: As): string;
  /** Run one unit of work as `swole_api` for an actor (see `unitOfWork`). */
  api(actor: Actor, body: string): string;
  /** Run SQL and parse its single JSON value. */
  json<T>(text: string, as?: As): T;
  /** Like sql, on its own connection, without waiting: for tests of two sessions at once. */
  sqlAsync(text: string, as?: As): Promise<string>;
  stop(): Promise<void>;
}

/** A fresh cluster with the Supabase stubs; `schema: false` skips the baseline and seeds. */
export async function startPg(opts: { schema?: boolean } = {}): Promise<Pg> {
  if (!PG_BIN) throw new Error('no Postgres binaries');
  const asRoot = process.getuid?.() === 0;
  const dir = mkdtempSync(join(tmpdir(), 'swole-pg-'));
  if (asRoot) chownSync(dir, 102, 104);
  const wrap = (cmd: string, args: string[]): [string, string[]] =>
    asRoot ? ['runuser', ['-u', 'postgres', '--', cmd, ...args]] : [cmd, args];
  const data = join(dir, 'data');
  const [c1, a1] = wrap(join(PG_BIN, 'initdb'), ['-D', data, '-A', 'trust', '-U', 'postgres', '--no-sync', '-E', 'UTF8']);
  execFileSync(c1, a1, { stdio: 'ignore' });
  const ctl = (...args: string[]) => {
    const [c, a] = wrap(join(PG_BIN!, 'pg_ctl'), ['-D', data, ...args]);
    execFileSync(c, a, { stdio: 'ignore' });
  };
  ctl('start', '-w', '-l', join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses= -c fsync=off ${SUPABASE_SETTINGS}`);
  const psql = (input: string) => {
    const [c, a] = wrap(join(PG_BIN!, 'psql'), ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-h', dir, '-U', 'postgres', 'postgres']);
    return execFileSync(c, a, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024, env: PSQL_ENV });
  };
  psql(AUTH_STUB);
  if (opts.schema !== false) for (const f of schemaFiles()) psql(readFileSync(f, 'utf8'));
  const pre = (as?: As) =>
    as?.role
      ? `set role ${as.role};\nselect set_config('request.jwt.claims', '${JSON.stringify({ ...(as.uid ? { sub: as.uid } : {}), role: as.role, ...as.claims }).replace(/'/g, "''")}', false) \\g /dev/null\n`
      : '';
  const sql: Pg['sql'] = (text, as) => psql(pre(as) + text).trim();
  const sqlAsync: Pg['sqlAsync'] = (text, as) =>
    new Promise((resolve, reject) => {
      const [c, a] = wrap(join(PG_BIN!, 'psql'), ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-h', dir, '-U', 'postgres', 'postgres']);
      const child = execFile(c, a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) =>
        err ? reject(Object.assign(err, { stderr })) : resolve(stdout.trim()),
      );
      child.stdin!.end(pre(as) + text);
    });
  return {
    host: dir,
    sql,
    api: (actor, body) => sql(unitOfWork(actor, body)),
    sqlAsync,
    json: <T>(text: string, as?: Parameters<Pg['sql']>[1]) => JSON.parse(sql(text, as)) as T,
    async stop() {
      try {
        ctl('stop', '-m', 'immediate', '-w');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
