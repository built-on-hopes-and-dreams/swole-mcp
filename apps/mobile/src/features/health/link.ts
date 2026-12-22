/**
 * The link to the phone's health store, kept in the signed-in user's own database (lifestyle 2.8 "Per
 * user"): Health Connect and Apple Health are device-wide, Swole accounts are per user, so another
 * account signing in on this phone starts unlinked and asks again, and one person's data never lands
 * in another's account. Change tokens are this phone's (a store's history is per device), so none of
 * this syncs: it lives in the engine's phone-only drafts, one entry each for the link, the records not
 * imported, the run history, the ledger of what Swole wrote back and the step counts it imported.
 */
import { IMPORT, type ImportKind, type ImportRecord, type WriteKind } from '@swole/shared';
import { draftsTable, type Engine } from '../../data/engine';

const KIND = 'health';
/** What a screen that shows the link subscribes to. */
export const HEALTH_LINK_TABLE = draftsTable(KIND);

export interface HealthLink {
  platform: 'health_connect' | 'healthkit';
  linkedAt: string;
  /** A change token per kind; a kind without one is read from scratch (the first IMPORT.firstReadDays days). */
  tokens: Partial<Record<ImportKind, string>>;
  /** Kinds Swole writes back (each off until turned on). */
  writes: WriteKind[];
  /** When older history (before the first read) was last read, if ever. */
  historyReadAt: string | null;
  lastRunAt: string | null;
  lastError: string | null;
}

export interface NotImported {
  /** When the importer met it. */
  seenAt: string;
  kind: ImportKind;
  origin: string;
  /** The platform's record id (steps have none: a day's count). */
  externalId: string | null;
  /** When it happened, as the record says. */
  when: string;
  reason: string;
}

export interface ImportRun {
  at: string;
  inserted: number;
  updated: number;
  deleted: number;
  notImported: number;
  error: string | null;
  /** Background or foreground. */
  background: boolean;
}

/** Rows Swole wrote back, by kind: what each held when written and the version it went out as. */
export type WriteLedger = Partial<Record<WriteKind, Record<string, { sig: string; v: number }>>>;

/**
 * The step counts this phone imported, by day and app: a recount removes only these (another phone on
 * the same platform imports its own apps' counts, which this phone's recount must never wipe). Days
 * older than the recount window (IMPORT.firstReadDays) leave it.
 */
export type StepsLedger = Record<string, Record<string, number>>;
export const readStepsLedger = (engine: Engine) => engine.drafts.get<StepsLedger>(KIND, 'steps') ?? {};
export const saveStepsLedger = (engine: Engine, ledger: StepsLedger) => engine.drafts.put(KIND, 'steps', ledger);

export const readLink = (engine: Engine) => engine.drafts.get<HealthLink>(KIND, 'link');
export const saveLink = (engine: Engine, link: HealthLink | null) => (link ? engine.drafts.put(KIND, 'link', link) : engine.drafts.remove(KIND, 'link'));
export const readNotImported = (engine: Engine) => engine.drafts.get<NotImported[]>(KIND, 'not-imported') ?? [];
export const readRuns = (engine: Engine) => engine.drafts.get<ImportRun[]>(KIND, 'runs') ?? [];
export const readLedger = (engine: Engine) => engine.drafts.get<WriteLedger>(KIND, 'written') ?? {};
export const saveLedger = (engine: Engine, ledger: WriteLedger) => engine.drafts.put(KIND, 'written', ledger);

/** Adds records met this run to the "Not imported" list (a record already listed is listed once, newest first). */
export function addNotImported(engine: Engine, items: readonly NotImported[]) {
  if (!items.length) return;
  const key = (n: NotImported) => `${n.kind}|${n.origin}|${n.externalId ?? n.when}`;
  const fresh = new Set(items.map(key));
  engine.drafts.put(KIND, 'not-imported', [...items, ...readNotImported(engine).filter((n) => !fresh.has(key(n)))].slice(0, IMPORT.notImportedKept));
}

export function addRun(engine: Engine, run: ImportRun) {
  engine.drafts.put(KIND, 'runs', [run, ...readRuns(engine)].slice(0, IMPORT.historyKept));
}

/** Unlinking forgets this phone's tokens, lists and ledger; what was imported stays in the account. */
export function forgetLink(engine: Engine) {
  for (const id of ['link', 'not-imported', 'runs', 'written', 'steps']) engine.drafts.remove(KIND, id);
}

/** When a record happened, for the "Not imported" list. */
export function whenOf(r: ImportRecord): string {
  return r.kind === 'sleep' ? r.endAt : r.kind === 'steps' || r.kind === 'cycle' ? r.day : r.at;
}
