import { applyKey, sanitizeCell, type Edit, type KeypadKey, type Selection } from './applyKey';

/**
 * The keypad's single source of truth (ADR 0014): which field is active, and every keypad field's
 * text and selection. Plain TypeScript, no React, so it is unit-tested (controller.test.ts).
 *
 * - `activate(id)` is synchronous and is called the moment a field is tapped (before native focus
 *   moves) and again from native focus (prev/next, hardware keyboard), where it is a no-op.
 * - Keys never carry a field: `press(key)` edits whichever field is active when the key arrives,
 *   so a key can't reach a field that was active when the pad last rendered.
 * - Each field has its own listeners: a key notifies only the field it edits; a focus change
 *   notifies the two fields whose "active" changed and the pad.
 * - Persistence is the field's business: `onType` (per edit, must be cheap) and `onLeave` (when
 *   it stops being active or goes away).
 */

export type Extra = 'dot' | 'sep' | null;

export interface FieldSpec {
  /** Shown on the pad: "Set 2 · kg". */
  label: string;
  extra: Extra;
  /** ± step in the field's display unit; 0 hides the step keys. */
  step: number;
  /** Next/previous field order (lower first). Fields without one use native focus order. */
  order?: number;
  locked: boolean;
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

/** Keys the pad sends. `extra` and the step keys resolve against the active field at press time. */
export type PadKey = Exclude<KeypadKey, 'dot' | 'sep'> | 'extra';

/** A native selection event this long after we set a selection may still describe older text. */
const NATIVE_SETTLE_MS = 250;

interface Field {
  spec: FieldSpec;
  snap: FieldSnapshot;
  dirty: boolean;
  /** The selection we last pushed, until native reports it back (or it settles). */
  pushed: { sel: Selection; at: number } | null;
}

export function createKeypadController(now: () => number = Date.now) {
  const fields = new Map<string, Field>();
  // Kept apart from `fields`: a component may subscribe before or after it registers.
  const listeners = new Map<string, Set<() => void>>();
  let active: string | null = null;
  const padListeners = new Set<() => void>();

  const notify = (id: string) => listeners.get(id)?.forEach((l) => l());
  const notifyPad = () => padListeners.forEach((l) => l());
  const setSnap = (id: string, f: Field, next: Partial<FieldSnapshot>) => {
    f.snap = { ...f.snap, ...next };
    notify(id);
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
    if (f.spec.locked) return;
    const changed = next.text !== f.snap.text;
    f.pushed = { sel: next.selection, at: now() };
    setSnap(id, f, next);
    if (changed) {
      f.dirty = true;
      f.spec.onType(next.text);
    }
  };

  const ordered = () =>
    [...fields.entries()].filter(([, f]) => f.spec.order != null && !f.spec.locked).sort(([, a], [, b]) => a.spec.order! - b.spec.order!);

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
    unregister(id: string) {
      if (active === id) {
        active = null;
        leave(id, true);
        notifyPad();
      } else leave(id, true);
      fields.delete(id);
    },
    /** Latest props (label, lock, callbacks). Doesn't notify: the field is rendering already. */
    update(id: string, spec: FieldSpec) {
      const f = fields.get(id);
      if (f) f.spec = spec;
    },
    /** The saved value changed outside the keypad (set copied, unit switched). Ignored while active. */
    reset(id: string, text: string) {
      const f = fields.get(id);
      if (!f || f.snap.active || f.snap.text === text) return;
      f.dirty = false;
      setSnap(id, f, { text, selection: { start: text.length, end: text.length } });
    },

    activate(id: string) {
      if (active === id) return;
      const f = fields.get(id);
      if (!f || f.spec.locked) return;
      const prev = active;
      active = id;
      if (prev) leave(prev, false);
      // Like select-all on focus: the first key replaces the value.
      f.pushed = { sel: { start: 0, end: f.snap.text.length }, at: now() };
      setSnap(id, f, { active: true, selection: f.pushed.sel });
      notifyPad();
    },
    /** Only the field that is active can close the pad (a late blur from the previous one can't). */
    deactivate(id: string) {
      if (active !== id) return;
      active = null;
      leave(id, true);
      notifyPad();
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

    /** Next/previous field by `order`. Returns false when the active field has no order (use native focus). */
    move(dir: 1 | -1): boolean {
      const cur = active ? fields.get(active) : undefined;
      if (!cur || cur.spec.order == null) return false;
      const list = ordered();
      const i = list.findIndex(([id]) => id === active);
      const target = list[i + dir];
      if (target) api.activate(target[0]);
      else api.deactivate(active!);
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
