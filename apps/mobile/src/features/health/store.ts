/**
 * A phone's health store as the importer and writer see it (lifestyle 2.8, ADR 0054): Android's
 * Health Connect (healthConnect.ts) and Apple Health (healthKit.ts) are two adapters behind this one
 * interface, so reading, checking, importing and writing back are written once (importer.ts,
 * writer.ts) and tested against a fake. An adapter turns platform records into `ImportRecord`s and
 * never writes Swole's tables: every write is a command (one write path).
 */
import type { HealthPlatformId, ImportKind, ImportRecord, WriteKind } from '@swole/shared';

export type Availability = 'available' | 'unavailable' | 'update_required';

/** What the user allowed, as the platform reports it. */
export interface Grants {
  read: ImportKind[];
  write: WriteKind[];
  /** Reading while the app is in the background (Health Connect's READ_HEALTH_DATA_IN_BACKGROUND). */
  background: boolean;
  /** Reading before the 30 days Health Connect allows by default (READ_HEALTH_DATA_HISTORY). */
  history: boolean;
}

export interface ReadBatch {
  records: ImportRecord[];
  /** Platform record ids removed at their source since the last read. */
  deletions: string[];
  /** The apps the records came from, with the name the platform gives each (Health Connect gives none). */
  origins: { packageName: string; label: string }[];
  /**
   * Steps only: the phone's local days counted again in full, first and last (steps have no record id,
   * so an app's count of such a day missing from `records` was deleted at its source).
   */
  recounted?: { from: string; to: string };
  /**
   * Sleep from Apple Health: ids a night may have been imported under before it was rebuilt under
   * another (an earlier stage arrived, two runs joined, an in-bed sample came). Such a row is removed.
   */
  replaced?: string[];
}

/** Our rows as a platform record: upserted under our id (Health Connect's clientRecordId) with our version. */
export type WriteRecord =
  | { kind: 'food'; id: string; version: number; at: string; name: string; values: Record<string, number | null> }
  | { kind: 'water'; id: string; version: number; at: string; volumeM3: number }
  | { kind: 'weight'; id: string; version: number; at: string; massKg: number }
  | { kind: 'sleep'; id: string; version: number; startAt: string; endAt: string; segments: { start: string; end: string; stage: string }[] };

export interface HealthStore {
  readonly platform: HealthPlatformId;
  /** The platform's name as people know it. */
  readonly label: string;
  /** Swole's own id on the platform: records it wrote are never imported back. */
  readonly ownOrigin: string;
  availability(): Promise<Availability>;
  /** Whether the platform can read in the background at all (a feature check, before asking). */
  backgroundSupported(): Promise<boolean>;
  granted(): Promise<Grants>;
  /** Shows the platform's permission sheet; answers what is granted afterwards. */
  request(want: Grants): Promise<Grants>;
  /** A position in the kind's change history from now on (nothing is read). */
  startToken(kind: ImportKind): Promise<string>;
  /** What changed since `token`. `expired`: the token is too old to read from; start again. */
  changes(kind: ImportKind, token: string): Promise<ReadBatch & { token: string; expired: boolean }>;
  /** Every record of the kind from `from` to `to`. */
  readRange(kind: ImportKind, from: Date, to: Date): Promise<ReadBatch>;
  write(kind: WriteKind, records: readonly WriteRecord[]): Promise<void>;
  /** Removes records Swole wrote, by our ids. */
  remove(kind: WriteKind, ids: readonly string[]): Promise<void>;
  /** The platform's own settings, where access is managed and taken back. */
  openSettings(): void;
}

/** The phone's own UTC offset at an instant, in minutes (a record that names none was made where the phone is). */
export const phoneOffsetAt = (ms: number) => 0 - new Date(ms).getTimezoneOffset() || 0;
