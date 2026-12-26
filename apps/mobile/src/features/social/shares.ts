import type { Share, ShareKind } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { notSavedAs } from '../../ui/notice/notSaved';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';

/**
 * The user's posts (ADR 0029). A share is the user's own row pointing at their own workout, made and
 * taken down by commands (run here first, then synced). Friends never get a copy of it; the server
 * builds what they see from the workout at read time, so an edited workout shows its edit and a
 * deleted one takes its shares down.
 */
export interface ShareInput {
  kind: ShareKind;
  workoutId: string;
  exerciseInstanceId: string | null;
  setId: string | null;
  caption: string;
  audience: Share['audience'];
  includeNote: boolean;
  hideWeights: boolean;
}

export interface ShareStore {
  /** Posts it; resolves with its id. */
  create: (input: ShareInput) => Promise<string>;
  remove: (id: string) => void;
}

export function createShareStore(engine: Engine): ShareStore {
  return {
    create: async (input) => (await engine.run<{ shareId: string }>('create_share', input)).output.shareId,
    remove: (id) => void engine.run('delete_share', { shareId: id }).catch(notSavedAs('a share')),
  };
}

/** The user's live shares of one workout, newest first. Local: instant. */
export function useSharesOf(workoutId: string): Share[] {
  const { engine } = useUserScope();
  return useLocal(engine, ['shares'], () => engine.aggregates('share', { workout_id: workoutId, archived_at: null }, [['updated_at', 'desc']]).map((x) => x.value), [workoutId]);
}
