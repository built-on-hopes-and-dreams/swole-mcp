import type { CatalogPullResponse, SyncEntity } from '@swole/shared';
import { supabaseAsUser } from '../supabase.js';

/** A change that passed validation, as public.sync_push takes it. */
export interface PushChange {
  seq: number;
  entity: SyncEntity;
  id: string;
  op: 'upsert' | 'delete';
  doc: unknown;
  updatedAt: string;
}
export interface PushResult {
  seq: number;
  status: 'ok' | 'rejected';
  error?: string;
}
/** A row of public.sync_pull. `seq` is the user's change number (ADR 0030); bigint may come as a string. */
export interface PullRow {
  entity: SyncEntity;
  id: string;
  doc: unknown;
  updated_at: string;
  deleted: boolean;
  seq: number | string;
  key: string;
  /** The agent that wrote this version (agent_changes' name for it); null when the user's own app did. */
  by: string | null;
}
/** Where the last pull stopped: the user's change number (as a decimal string) and the row key. */
export interface PullCursor {
  seq: string;
  key: string;
}

/** Exercise library + sync persistence, always as the calling user (RLS). Injected for tests. */
export interface LibraryStore {
  catalog(token: string, since: number): Promise<CatalogPullResponse>;
  push(token: string, changes: PushChange[]): Promise<PushResult[]>;
  pull(token: string, after: PullCursor | null, limit: number): Promise<PullRow[]>;
}

export const supabaseLibraryStore: LibraryStore = {
  async catalog(token, since) {
    const { data, error } = await supabaseAsUser(token).rpc('catalog_pull', { since });
    if (error) throw new Error(error.message);
    return data as CatalogPullResponse;
  },
  async push(token, changes) {
    const { data, error } = await supabaseAsUser(token).rpc('sync_push', { changes });
    if (error) throw new Error(error.message);
    return data as PushResult[];
  },
  async pull(token, after, limit) {
    const { data, error } = await supabaseAsUser(token).rpc('sync_pull', {
      after_seq: after?.seq ?? null,
      after_key: after?.key ?? null,
      max_rows: limit,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as PullRow[];
  },
};
