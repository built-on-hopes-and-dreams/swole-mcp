/**
 * The one failure code can't catch is the phone's own graphics driver ending the app. So the first 3D
 * start of each launch leaves a mark on the phone and takes it back once the body has been on screen for
 * a moment. A mark still there at the next launch means the app ended during that start: the body then
 * waits for a tap instead of starting by itself, so it can never end the app twice in a row (ADR 0067).
 */
export interface MarkStore {
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
  removeItemSync(key: string): void;
}

const KEY = 'body-3d-starting';

export function createFirstStart(store: MarkStore) {
  let held: boolean | null = null;
  let proven = false;
  let marked = false;
  return {
    /** Did the last start end the app? Read once per launch, before this launch starts anything. */
    held: () => (held ??= store.getItemSync(KEY) !== null),
    /** The person asked for it anyway. */
    allow() {
      held = false;
    },
    starting() {
      if (proven || marked) return;
      store.setItemSync(KEY, '1');
      marked = true;
    },
    /** It drew and the app is still here, or it was closed in good order before it could. */
    fine(drew: boolean) {
      if (proven || !marked) return;
      store.removeItemSync(KEY);
      marked = false;
      proven = drew;
    },
  };
}
