// Throwaway Postgres for SQL tests: initdb into a temp dir, listen on a unix socket only, stub the
// parts of Supabase our migrations touch (auth.uid(), auth.users, storage, the API roles). Tests skip when no
// Postgres binaries are found (set PG_BIN to point at them), so laptops without Postgres still pass.
import { execFile, execFileSync } from 'node:child_process';
import { chownSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function findBin(): string | null {
  const candidates = [process.env.PG_BIN];
  if (existsSync('/usr/lib/postgresql')) {
    for (const v of readdirSync('/usr/lib/postgresql').sort().reverse()) candidates.push(`/usr/lib/postgresql/${v}/bin`);
  }
  for (const c of candidates) if (c && existsSync(join(c, 'initdb')) && existsSync(join(c, 'psql'))) return c;
  return null;
}

export const PG_BIN = findBin();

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

/** Who runs the SQL: a role, the user's id, and any extra JWT claims (e.g. an agent's client_id). */
export interface As {
  role?: 'authenticated' | 'service_role' | 'anon';
  uid?: string;
  claims?: Record<string, unknown>;
}

export interface Pg {
  /** Run SQL as a role; the last statement's single text value is returned (trimmed). */
  sql(text: string, as?: As): string;
  /** Run SQL and parse its single JSON value. */
  json<T>(text: string, as?: As): T;
  /** Like sql, on its own connection, without waiting: for tests of two sessions at once. */
  sqlAsync(text: string, as?: As): Promise<string>;
  stop(): Promise<void>;
}

export async function startPg(): Promise<Pg> {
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
  ctl('start', '-w', '-l', join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses= -c fsync=off`);
  const psql = (input: string) => {
    const [c, a] = wrap(join(PG_BIN!, 'psql'), ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-h', dir, '-U', 'postgres', 'postgres']);
    return execFileSync(c, a, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });
  };
  psql(AUTH_STUB);
  const pre = (as?: As) =>
    as?.role
      ? `set role ${as.role};\nselect set_config('request.jwt.claims', '${JSON.stringify({ ...(as.uid ? { sub: as.uid } : {}), role: as.role, ...as.claims }).replace(/'/g, "''")}', false) \\g /dev/null\n`
      : '';
  const sql: Pg['sql'] = (text, as) => psql(pre(as) + text).trim();
  const sqlAsync: Pg['sqlAsync'] = (text, as) =>
    new Promise((resolve, reject) => {
      const [c, a] = wrap(join(PG_BIN!, 'psql'), ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-h', dir, '-U', 'postgres', 'postgres']);
      const child = execFile(c, a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) =>
        err ? reject(Object.assign(err, { stderr })) : resolve(stdout.trim()),
      );
      child.stdin!.end(pre(as) + text);
    });
  return {
    sql,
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
