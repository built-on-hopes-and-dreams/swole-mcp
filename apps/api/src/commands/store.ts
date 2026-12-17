import {
  AGENT_SCOPES,
  CommandError,
  SYNC_ENTITIES,
  exerciseSchema,
  DEFAULT_PRIVACY,
  privacySettingsSchema,
  unitPrefsSchema,
  type AgentChange,
  type AgentScope,
  type ChangesQuery,
  type CommandProfile,
  type Exercise,
  type Loaded,
  type PrivacySettings,
  type SyncEntity,
  type WorkoutQuery,
} from '@swole/shared';
import { supabaseAdmin } from '../supabase.js';

/** What `command_commit` takes (supabase/migrations/20261214155654_mcp_commands.sql). */
export interface CommitPayload {
  changeId: string;
  user: string;
  clientId: string | null;
  clientName: string;
  command: string;
  input: unknown;
  output: unknown;
  idempotencyKey: string | null;
  undo: string | null;
  now: string;
  changes: { entity: SyncEntity; id: string; op: 'put' | 'delete'; expect: string | null; doc?: unknown }[];
}

/** What command_commit answers: the output, and (unless replayed) every written record as stored now. */
export interface CommitResult {
  replayed: boolean;
  output: unknown;
  stored?: { entity: SyncEntity; id: string; doc: unknown; deleted: boolean; version: string }[];
}

export interface AgentAccess {
  clientId: string;
  clientName: string;
  scopes: AgentScope[];
  createdAt: string;
  lastUsedAt: string | null;
}

/**
 * Everything the command runner and the agent routes read and write. It runs with the server key
 * (ADR 0026): the API has already checked who is calling and what they may do, and every query
 * names the user. Injected so tests run it against a real Postgres (commands/runner.test.ts).
 */
export interface CommandStore {
  load(user: string, entities: readonly SyncEntity[], ids: readonly string[] | null, withDeleted: boolean): Promise<Loaded<SyncEntity>[]>;
  workouts(user: string, q: WorkoutQuery): Promise<Loaded<'workout'>[]>;
  catalog(): Promise<readonly Exercise[]>;
  profile(user: string): Promise<CommandProfile>;
  /** Newest first (time, then id); only one agent's when clientId is given. */
  changes(user: string, q: ChangesQuery): Promise<AgentChange[]>;
  change(user: string, id: string): Promise<AgentChange | null>;
  /** The change this caller (an agent, or the app when clientId is null) made with this key. */
  changeByKey(user: string, clientId: string | null, key: string): Promise<(AgentChange & { output: unknown }) | null>;
  /** Throws CommandError (stale, conflict, invalid, integrity) when the database refuses it. */
  commit(p: CommitPayload): Promise<CommitResult>;
  access(user: string, clientId: string): Promise<AgentAccess | null>;
  accessList(user: string): Promise<AgentAccess[]>;
  setAccess(user: string, a: { clientId: string; clientName: string; scopes: AgentScope[] }): Promise<void>;
  removeAccess(user: string, clientId: string): Promise<void>;
  touchAccess(user: string, clientId: string, at: string): Promise<void>;
  /** Sends a live hint to the user's open apps (ADR 0030, public.live_signal). Never awaited by a write. */
  signal(user: string, event: string, payload: unknown): Promise<void>;
}

// ── row mapping (shared with the test store) ───────────────────────────────────

export interface ChangeRow {
  id: string;
  client_id: string | null;
  client_name: string;
  command: string;
  input: unknown;
  output: unknown;
  changes: AgentChange['changes'];
  created_at: string;
  undone_at: string | null;
  undoes: string | null;
}
export const CHANGE_COLUMNS = 'id, client_id, client_name, command, input, output, changes, created_at, undone_at, undoes';
const iso = (t: string | null) => (t == null ? null : new Date(t).toISOString());
export const changeOf = (r: ChangeRow): AgentChange & { output: unknown } => ({
  id: r.id,
  clientId: r.client_id,
  clientName: r.client_name,
  command: r.command,
  input: r.input,
  output: r.output,
  createdAt: iso(r.created_at)!,
  undoneAt: iso(r.undone_at),
  undoes: r.undoes,
  changes: r.changes,
});

export interface AccessRow {
  client_id: string;
  client_name: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
}
export const ACCESS_COLUMNS = 'client_id, client_name, scopes, created_at, last_used_at';
export const accessOf = (r: AccessRow): AgentAccess => ({
  clientId: r.client_id,
  clientName: r.client_name,
  scopes: r.scopes.filter((s): s is AgentScope => (AGENT_SCOPES as readonly string[]).includes(s)),
  createdAt: iso(r.created_at)!,
  lastUsedAt: iso(r.last_used_at),
});

export interface ProfileRow {
  body_mass_kg: number | null;
  stature_m: number | null;
  sex: string | null;
  birth_date: string | null;
  units: unknown;
}
/** Stored settings already have defaults filled in (social_settings_of); anything that no longer parses reads as the default. */
export const privacyOf = (s: unknown): PrivacySettings => privacySettingsSchema.safeParse(s).data ?? DEFAULT_PRIVACY;

export const profileOf = (r: ProfileRow | null, privacy: unknown): CommandProfile => ({
  bodyMassKg: r?.body_mass_kg ?? null,
  statureM: r?.stature_m ?? null,
  sex: r?.sex ?? null,
  birthDate: r?.birth_date ?? null,
  // Stored prefs may predate new quantities: re-validate, as the profile route does.
  units: r?.units ? (unitPrefsSchema.safeParse(r.units).data ?? null) : null,
  privacy: privacyOf(privacy),
});

/** A loaded row whose document no longer parses is skipped, as the phone skips it. */
export function loadedOf(rows: { entity: SyncEntity; id: string; doc: unknown; version: string; deleted: boolean }[]): Loaded<SyncEntity>[] {
  const out: Loaded<SyncEntity>[] = [];
  for (const r of rows) {
    const doc = SYNC_ENTITIES[r.entity].safeParse(r.doc);
    if (doc.success) out.push({ id: r.id, doc: doc.data as Loaded<SyncEntity>['doc'], version: r.version, deleted: r.deleted });
  }
  return out;
}

/** Maps `command:<code>` errors raised by command_commit. */
export function commitError(message: string, detail: string | undefined): CommandError | null {
  const m = /command:(invalid|stale|conflict|integrity)/.exec(message);
  if (!m) return null;
  let d: Record<string, unknown> = {};
  try {
    d = detail ? (JSON.parse(detail) as Record<string, unknown>) : {};
  } catch {
    d = { detail };
  }
  const code = m[1] as 'invalid' | 'stale' | 'conflict' | 'integrity';
  const text: Record<typeof code, string> = {
    invalid: 'The change was refused as invalid.',
    stale: 'Something changed since you read it. Read it again and retry with the new version.',
    conflict: typeof d.reason === 'string' ? `Conflict: ${d.reason}.` : 'The call conflicts with what exists.',
    integrity: 'What was stored differed from what was sent, so nothing was kept.',
  };
  return new CommandError(code, text[code], d);
}

/**
 * The catalogue as the phone gets it, kept in memory and topped up by version: the catalogue
 * changes only when we ship it, so a full read per command would be waste.
 */
export function catalogCache(pull: (since: number) => Promise<{ version: number; exercises: { doc: unknown; deleted: boolean }[] }>, maxAgeMs = 60_000) {
  let version = 0;
  let at = 0;
  const byId = new Map<string, Exercise>();
  let pending: Promise<void> | null = null;
  const refresh = async () => {
    const r = await pull(version);
    for (const row of r.exercises) {
      const e = exerciseSchema.safeParse(row.doc);
      if (!e.success) continue;
      if (row.deleted) byId.delete(e.data.id);
      else byId.set(e.data.id, e.data);
    }
    version = r.version;
    at = Date.now();
  };
  return async (): Promise<readonly Exercise[]> => {
    if (Date.now() - at > maxAgeMs) {
      pending ??= refresh().finally(() => (pending = null));
      await pending;
    }
    return [...byId.values()];
  };
}

// ── Supabase ───────────────────────────────────────────────────────────────────

function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export function supabaseCommandStore(): CommandStore {
  const db = () => supabaseAdmin();
  const catalog = catalogCache(async (since) => check(await db().rpc('catalog_pull', { since })) as never);
  return {
    async load(user, entities, ids, withDeleted) {
      const rows = check(await db().rpc('command_load', { p_user: user, p_entities: entities, p_ids: ids, p_with_deleted: withDeleted }));
      return loadedOf(rows as never);
    },
    async workouts(user, q) {
      const rows = check(
        await db().rpc('command_workouts', {
          p_user: user,
          p_before: q.before ?? null,
          p_after: q.after ?? null,
          p_exercise: q.exerciseId ?? null,
          p_routine: q.routineId ?? null,
          p_finished_only: q.finishedOnly ?? false,
          p_limit: q.limit ?? null,
        }),
      );
      return loadedOf(rows as never) as Loaded<'workout'>[];
    },
    catalog,
    async profile(user) {
      const [r, privacy] = await Promise.all([
        db().from('profiles').select('body_mass_kg, stature_m, sex, birth_date, units').eq('id', user).maybeSingle().then(check),
        db().rpc('social_settings_of', { uid: user }).then(check),
      ]);
      return profileOf(r as ProfileRow | null, privacy);
    },
    async changes(user, q) {
      let query = db()
        .from('agent_changes')
        .select(CHANGE_COLUMNS)
        .eq('user_id', user)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(q.limit);
      // Strictly older than the cursor: an earlier time, or the same time and a lower id.
      if (q.before) query = query.or(`created_at.lt."${q.before.at}",and(created_at.eq."${q.before.at}",id.lt."${q.before.id}")`);
      if (q.clientId) query = query.eq('client_id', q.clientId);
      return (check(await query) as ChangeRow[]).map(changeOf);
    },
    async change(user, id) {
      const r = check(await db().from('agent_changes').select(CHANGE_COLUMNS).eq('user_id', user).eq('id', id).maybeSingle());
      return r ? changeOf(r as ChangeRow) : null;
    },
    async changeByKey(user, clientId, key) {
      let query = db().from('agent_changes').select(CHANGE_COLUMNS).eq('user_id', user).eq('idempotency_key', key);
      query = clientId == null ? query.is('client_id', null) : query.eq('client_id', clientId);
      const r = check(await query.maybeSingle());
      return r ? changeOf(r as ChangeRow) : null;
    },
    async commit(p) {
      const { data, error } = await db().rpc('command_commit', { p });
      if (error) throw commitError(error.message, (error as { details?: string }).details) ?? new Error(error.message);
      return data as CommitResult;
    },
    async access(user, clientId) {
      const r = check(await db().from('agent_access').select(ACCESS_COLUMNS).eq('user_id', user).eq('client_id', clientId).maybeSingle());
      return r ? accessOf(r as AccessRow) : null;
    },
    async accessList(user) {
      return (check(await db().from('agent_access').select(ACCESS_COLUMNS).eq('user_id', user).order('created_at')) as AccessRow[]).map(accessOf);
    },
    async setAccess(user, a) {
      check(
        await db()
          .from('agent_access')
          .upsert({ user_id: user, client_id: a.clientId, client_name: a.clientName, scopes: a.scopes, updated_at: new Date().toISOString() }, { onConflict: 'user_id,client_id' }),
      );
    },
    async removeAccess(user, clientId) {
      check(await db().from('agent_access').delete().eq('user_id', user).eq('client_id', clientId));
    },
    async touchAccess(user, clientId, at) {
      check(await db().from('agent_access').update({ last_used_at: at }).eq('user_id', user).eq('client_id', clientId));
    },
    async signal(user, event, payload) {
      check(await db().rpc('live_signal', { uid: user, event, payload }));
    },
  };
}
