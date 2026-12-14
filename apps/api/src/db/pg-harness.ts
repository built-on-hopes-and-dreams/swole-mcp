// Throwaway Postgres for SQL tests: initdb into a temp dir, listen on a unix socket only, stub the
// parts of Supabase our migrations touch (auth.uid(), auth.users, the API roles). Tests skip when no
// Postgres binaries are found (set PG_BIN to point at them), so laptops without Postgres still pass.
import { execFileSync } from 'node:child_process';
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
create table auth.users (id uuid primary key);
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
`;

export interface Pg {
  /** Run SQL as a role; the last statement's single text value is returned (trimmed). */
  sql(text: string, as?: { role?: 'authenticated' | 'service_role' | 'anon'; uid?: string }): string;
  /** Run SQL and parse its single JSON value. */
  json<T>(text: string, as?: { role?: 'authenticated' | 'service_role' | 'anon'; uid?: string }): T;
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
  const sql: Pg['sql'] = (text, as) => {
    const pre = as?.role
      ? `set role ${as.role};\nselect set_config('request.jwt.claims', '${JSON.stringify(as.uid ? { sub: as.uid, role: as.role } : { role: as.role })}', false) \\g /dev/null\n`
      : '';
    return psql(pre + text).trim();
  };
  return {
    sql,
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
