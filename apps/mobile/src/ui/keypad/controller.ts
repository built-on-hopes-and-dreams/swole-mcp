import { applyKey, sanitizeCell, type Edit, type KeypadKey, type Selection } from './applyKey';

/**
 * The keypad's single owner (ADR 0015, refining 0014). Everything about typing on the app's own
 * pad is decided here, in plain TypeScript (unit-tested in controller.test.ts):
 *
 * - which field is active, and each field's text and selection;
 * - whether the pad is up (`pad().open`) and which row is in the spotlight (`pad().group`), both
 *   derived from the active field, never from enter/leave events of individual cells;
 * - what ends a field: the pad closing, a tap outside it, the field locking (set ticked), hiding
 *   (its card collapsed) or going away (set deleted, screen gone).
 *
 * Components only render snapshots and report what happened (tap, native focus, native text).
 * Reporting the same thing twice never changes the result, so the order in which React runs the
 * cells' effects, or in which native focus events arrive, can't change what the user sees.
 */

export type Extra = 'dot' | 'sep' | null;

/** Window rectangle of a field, for "was the tap outside it". */
export type Measure = (cb: (x: number, y: number, width: number, height: number) => void) => void;

export interface FieldSpec {
  /** Shown on the pad: "Set 2 · kg". */
  label: string;
  extra: Extra;
  /** ± step in the field's display unit; 0 hides the step keys. */
  step: number;
  /** Next/previous field order (lower first). Fields without one use native focus order. */
  order?: number;
  /** Done set: takes no focus and no keys. Locking the active field closes it. */
  locked: boolean;
  /** Not reachable on screen now (inside a collapsed card): like locked, but keeps its look. */
  hidden?: boolean;
  /** Fields that light up together while one of them is active (a set row). */
  group?: string;
  /** Where the field is, so a tap outside it can close it. */
  measure?: Measure;
  /** Every edit, with the new text. Must be cheap: it runs on the key's path. */
  onType: (text: string) => void;
  /**
   * The field stopped being active after an edit. `closing`: the pad closed or the field went
   * away (a good moment for a heavier save); false: focus moved to another keypad field.
   */
  onLeave: (text: string, closing: boolean) => void;
}

export interface FieldSnapshot extends Edit {
  active: boolean;
}

/** What the pad and the spotlight show. A new object only when something in it changes. */
export interface PadState {
  /** The field keys go to, or null. */
  field: string | null;
  /** The pad is up. Stays up for PAD_SETTLE_MS after a field lets go (see `deactivate`). */
  open: boolean;
  /** The active field's group (the row in the spotlight); kept while the pad settles. */
  group: string | null;
  /** The last active field's keys, kept while the pad slides away. */
  label: string;
  extra: Extra;
  step: number;
}

/** Keys the pad sends. `extra` and the step keys resolve against the active field at press time. */
export type PadKey = Exclude<KeypadKey, 'dot' | 'sep'> | 'extra';

/** A native selection event this long after we set a selection may still describe older text. */
const NATIVE_SETTLE_MS = 250;
/**
 * Native focus moves (hardware Tab) arrive as blur, then focus. The pad and spotlight wait this
 * long after a field lets go before closing, so such a move doesn't blink them.
 */
export const PAD_SETTLE_MS = 60;

interface Field {
  spec: FieldSpec;
  snap: FieldSnapshot;
  dirty: boolean;
  /** The selection we last pushed, until native reports it back (or it settles). */
  pushed: { sel: Selection; at: number } | null;
}

export interface ControllerOptions {
  now?: () => number;
  /** setTimeout, returning a cancel function (tests pass a fake clock). */
  later?: (fn: () => void, ms: number) => () => void;
}

const realLater = (fn: () => void, ms: number) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

const reachable = (s: FieldSpec) => !s.locked && !s.hidden;

export function createKeypadController({ now = Date.now, later = realLater }: ControllerOptions = {}) {
  const fields = new Map<string, Field>();
  // Kept apart from `fields`: a component may subscribe before or after it registers.
  const listeners = new Map<string, Set<() => void>>();
  const padListeners = new Set<() => void>();
  let active: string | null = null;
  let pad: PadState = { field: null, open: false, group: null, label: '', extra: null, step: 0 };
  let cancelSettle: (() => void) | null = null;

  const notify = (id: string) => listeners.get(id)?.forEach((l) => l());
  const setSnap = (id: string, f: Field, next: Partial<FieldSnapshot>) => {
    f.snap = { ...f.snap, ...next };
    notify(id);
  };

  const setPad = (next: PadState) => {
    if (
      next.field === pad.field &&
      next.open === pad.open &&
      next.group === pad.group &&
      next.label === pad.label &&
      next.extra === pad.extra &&
      next.step === pad.step
    )
      return;
    pad = next;
    padListeners.forEach((l) => l());
  };

  /** Re-derive the pad from `active`. The only place `pad` changes. */
  const syncPad = () => {
    const f = active ? fields.get(active) : undefined;
    if (active && f) {
      cancelSettle?.();
      cancelSettle = null;
      setPad({ field: active, open: true, group: f.spec.group ?? null, label: f.spec.label, extra: f.spec.extra, step: f.spec.step });
      return;
    }
    if (!pad.open) return;
    setPad({ ...pad, field: null });
    cancelSettle ??= later(() => {
      cancelSettle = null;
      if (!active) setPad({ ...pad, field: null, open: false, group: null });
    }, PAD_SETTLE_MS);
  };

  const leave = (id: string, closing: boolean) => {
    const f = fields.get(id);
    if (!f) return;
    if (f.snap.active) setSnap(id, f, { active: false });
    if (f.dirty) {
      f.dirty = false;
      f.spec.onLeave(f.snap.text, closing);
    }
  };

  const edit = (id: string, f: Field, next: Edit) => {
    if (!reachable(f.spec)) return;
    const changed = next.text !== f.snap.text;
    f.pushed = { sel: next.selection, at: now() };
    setSnap(id, f, next);
    if (changed) {
      f.dirty = true;
      f.spec.onType(next.text);
    }
  };

  const ordered = () =>
    [...fields.entries()].filter(([, f]) => f.spec.order != null && reachable(f.spec)).sort(([, a], [, b]) => a.spec.order! - b.spec.order!);

  const api = {
    register(id: string, spec: FieldSpec, text: string) {
      fields.set(id, {
        spec,
        snap: { text, selection: { start: text.length, end: text.length }, active: false },
        dirty: false,
        pushed: null,
      });
      notify(id);
      return () => api.unregister(id);
    },
    /** The field went away (row deleted, card or screen unmounted). Saves its edit; closes it if active. */
    unregister(id: string) {
      if (active === id) api.deactivate(id);
      else leave(id, true);
      fields.delete(id);
    },
    /** Latest props. Locking or hiding the active field closes it; a new label or group shows at once. */
    update(id: string, spec: FieldSpec) {
      const f = fields.get(id);
      if (!f) return;
      f.spec = spec;
      if (active !== id) return;
      if (!reachable(spec)) api.deactivate(id);
      else syncPad();
    },
    /** The saved value changed outside the keypad (set copied, unit switched). Ignored while active. */
    reset(id: string, text: string) {
      const f = fields.get(id);
      if (!f || f.snap.active || f.snap.text === text) return;
      f.dirty = false;
      setSnap(id, f, { text, selection: { start: text.length, end: text.length } });
    },

    /** A tap on the field, or native focus. Activating the active field again does nothing. */
    activate(id: string) {
      if (active === id) return;
      const f = fields.get(id);
      if (!f || !reachable(f.spec)) return;
      const prev = active;
      active = id;
      if (prev) leave(prev, false);
      // Like select-all on focus: the first key replaces the value.
      f.pushed = { sel: { start: 0, end: f.snap.text.length }, at: now() };
      setSnap(id, f, { active: true, selection: f.pushed.sel });
      syncPad();
    },
    /**
     * The field lets go (Done, back, tap outside, native blur). Only the active field can: a late
     * blur from a field that was already left changes nothing. The pad and spotlight stay for
     * PAD_SETTLE_MS, so a native move to another field (blur, then focus) doesn't blink them.
     */
    deactivate(id: string) {
      if (active !== id) return;
      active = null;
      leave(id, true);
      syncPad();
    },
    /** Done, hardware back. */
    close() {
      if (active) api.deactivate(active);
    },
    /**
     * A tap ended at (x, y), in window coordinates, after whatever it hit handled it (a tap on
     * another field has already activated that field). Closes the active field if the tap was
     * outside it.
     */
    tapAt(x: number, y: number) {
      const id = active;
      const f = id ? fields.get(id) : undefined;
      if (!id || !f) return;
      if (!f.spec.measure) return api.deactivate(id);
      f.spec.measure((fx, fy, w, h) => {
        if (active !== id) return; // moved on while measuring
        const inside = x >= fx && x <= fx + w && y >= fy && y <= fy + h;
        if (!inside) api.deactivate(id);
      });
    },
    active: () => active,
    activeSpec: (): FieldSpec | null => (active ? (fields.get(active)?.spec ?? null) : null),

    press(key: PadKey) {
      const id = active;
      const f = id ? fields.get(id) : undefined;
      if (!id || !f) return;
      const k: KeypadKey | null = key === 'extra' ? f.spec.extra : key;
      if (!k) return;
      if ((k === 'up' || k === 'down') && f.spec.step <= 0) return;
      edit(id, f, applyKey(f.snap.text, f.snap.selection, k, f.spec.step, f.spec.extra === 'dot'));
    },
    /** Hardware keyboard or paste. */
    nativeText(id: string, raw: string) {
      const f = fields.get(id);
      if (!f) return;
      const text = sanitizeCell(raw, f.spec.extra);
      const caret = Math.max(0, Math.min(text.length, f.snap.selection.end + (text.length - f.snap.text.length)));
      edit(id, f, { text, selection: { start: caret, end: caret } });
    },
    /** The user moved the caret or selected text. Stale reports of our own updates are dropped. */
    nativeSelection(id: string, sel: Selection) {
      const f = fields.get(id);
      if (!f || !f.snap.active) return;
      if (f.pushed) {
        const same = f.pushed.sel.start === sel.start && f.pushed.sel.end === sel.end;
        const settled = now() - f.pushed.at > NATIVE_SETTLE_MS;
        if (same) f.pushed = null;
        if (same || !settled) return;
        f.pushed = null;
      }
      if (sel.start === f.snap.selection.start && sel.end === f.snap.selection.end) return;
      if (sel.end > f.snap.text.length) return;
      setSnap(id, f, { selection: sel });
    },

    /**
     * Next/previous field by `order`, skipping done sets and collapsed cards. Next on the last
     * field closes the pad; previous on the first stays. Returns false when the active field has
     * no order (use native focus).
     */
    move(dir: 1 | -1): boolean {
      const cur = active ? fields.get(active) : undefined;
      if (!cur || cur.spec.order == null) return false;
      const list = ordered();
      const i = list.findIndex(([id]) => id === active);
      const target = list[i + dir];
      if (target) api.activate(target[0]);
      else if (dir === 1) api.deactivate(active!);
      return true;
    },

    subscribeField(id: string, fn: () => void) {
      let set = listeners.get(id);
      if (!set) listeners.set(id, (set = new Set()));
      set.add(fn);
      return () => {
        set.delete(fn);
        if (set.size === 0) listeners.delete(id);
      };
    },
    snapshot: (id: string): FieldSnapshot | undefined => fields.get(id)?.snap,
    /** Pad state. Stable between changes, for useSyncExternalStore. */
    pad: (): PadState => pad,
    subscribePad(fn: () => void) {
      padListeners.add(fn);
      return () => {
        padListeners.delete(fn);
      };
    },
  };
  return api;
}

export type KeypadController = ReturnType<typeof createKeypadController>;

/** The app's one keypad. */
export const keypad = createKeypadController();
