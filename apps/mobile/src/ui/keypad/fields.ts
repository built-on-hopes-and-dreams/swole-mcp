import type { Extra, KeypadKey } from '../../../modules/keypad-field';

/**
 * Which keypad field is focused, as Android reported it, and what the pad shows for it (ADR 0016).
 *
 * The fields themselves are native (modules/keypad-field): Android owns focus, the highlight, the
 * selection and every edit, and keys go straight to the focused native field. This registry only
 * mirrors native focus for the parts drawn in JavaScript: the pad (up or down, its label and
 * keys), the spotlight row, and Next/Previous. It holds no text and no selection.
 */

export type { Extra, KeypadKey };

export interface FieldInfo {
  /** Shown on the pad: "Set 2 · kg". */
  label: string;
  extra: Extra;
  /** ± step in the field's display unit; 0 hides the step keys. */
  step: number;
  /** Next/previous order (lower first). */
  order?: number;
  /** Fields that light up together while one of them is focused (a set row). */
  group?: string;
  /** Can take focus now (not a done set, card not collapsed): Next/Previous skip it otherwise. */
  reachable: boolean;
  focus: () => void;
  blur: () => void;
}

/** What the pad and the spotlight show. A new object only when something in it changes. */
export interface PadState {
  /** The focused field, or null. */
  field: string | null;
  /** The pad is up. Stays up for PAD_SETTLE_MS after a field lets go. */
  open: boolean;
  /** The focused field's group (the row in the spotlight). */
  group: string | null;
  /** The last focused field's keys, kept while the pad slides away. */
  label: string;
  extra: Extra;
  step: number;
}

/** The native calls the pad makes; null where the native field isn't built (iOS, tests without it). */
export interface Native {
  press(key: KeypadKey): void;
  blurFocused(): void;
  tapAt(x: number, y: number): void;
}

/**
 * Moving between fields arrives as blur, then focus. The pad and spotlight wait this long after a
 * field lets go before closing, so such a move doesn't blink them.
 */
export const PAD_SETTLE_MS = 60;

const CLOSED: PadState = { field: null, open: false, group: null, label: '', extra: null, step: 0 };

export function createKeypad({ native, later = setTimeout, cancel = clearTimeout }: { native: Native | null; later?: typeof setTimeout; cancel?: typeof clearTimeout }) {
  const fields = new Map<string, FieldInfo>();
  const listeners = new Set<() => void>();
  let focused: string | null = null;
  let pad = CLOSED;
  let settle: ReturnType<typeof setTimeout> | null = null;
  /** Saves of fields left while the pad stayed up: run once it closes. */
  let leaving: (() => void)[] = [];

  const setPad = (next: PadState) => {
    const same = (Object.keys(next) as (keyof PadState)[]).every((k) => next[k] === pad[k]);
    if (same) return;
    pad = next;
    for (const fn of listeners) fn();
  };
  const showFocused = () => {
    const f = focused === null ? undefined : fields.get(focused);
    if (!f) return;
    setPad({ field: focused, open: true, group: f.group ?? null, label: f.label, extra: f.extra, step: f.step });
  };
  const stopSettle = () => {
    if (settle !== null) cancel(settle);
    settle = null;
  };

  /** Reachable fields (and the focused one) in Next order. */
  const ordered = () =>
    [...fields.entries()]
      .filter(([id, f]) => f.reachable || id === focused)
      .sort(([, a], [, b]) => (a.order ?? Infinity) - (b.order ?? Infinity));

  const keypad = {
    /** Add or update a field (call on every render: cheap, and keeps the pad's label current). */
    register(id: string, info: FieldInfo) {
      fields.set(id, info);
      if (focused === id) showFocused();
    },
    unregister(id: string) {
      fields.delete(id);
      if (focused === id) keypad.blurred(id);
    },
    /** Android focused this field (a tap, Next, Previous). */
    focused(id: string) {
      stopSettle();
      focused = id;
      showFocused();
    },
    /**
     * Android took focus away from this field. `leave` (its save) runs when the pad closes, not on
     * every move between fields: the typing buffer already holds each value, and saving would
     * re-render the list on every Next (ADR 0013). Anything that needs the values earlier (a tick,
     * a delete, finishing) flushes the buffer itself.
     */
    blurred(id: string, leave?: () => void) {
      if (leave) leaving.push(leave);
      if (focused !== id) return;
      focused = null;
      stopSettle();
      settle = later(() => {
        settle = null;
        if (focused !== null) return;
        const run = leaving;
        leaving = [];
        run.forEach((fn) => fn());
        setPad({ ...pad, field: null, open: false, group: null });
      }, PAD_SETTLE_MS);
    },
    /** The focused field, or null. */
    active: () => focused,
    press(key: KeypadKey) {
      native?.press(key);
    },
    /** Done, the back button, a reorder: end editing. */
    close() {
      if (native) native.blurFocused();
      else if (focused !== null) fields.get(focused)?.blur();
    },
    /** A tap ended at (x, y), page coordinates: native decides whether it was outside every field. */
    tapAt(x: number, y: number) {
      native?.tapAt(x, y);
    },
    /**
     * Next (1) or previous (-1) reachable field, across sets: the pad's Next key. Next on the last
     * one closes; previous on the first stays.
     */
    move(dir: 1 | -1) {
      if (focused === null) return;
      const list = ordered();
      const at = list.findIndex(([id]) => id === focused);
      const next = list[at + dir];
      if (next) next[1].focus();
      else if (dir === 1) keypad.close();
    },
    /**
     * The same column in the next (1) or previous (-1) set with a reachable field: the pad's arrows
     * (ADR 0039). A set with fewer columns takes its last one. At the first or last set it stays.
     */
    moveSet(dir: 1 | -1) {
      if (focused === null) return;
      const rows: string[][] = [];
      const rowOf = new Map<string, number>();
      for (const [id, f] of ordered()) {
        const key = f.group ?? id;
        let r = rowOf.get(key);
        if (r === undefined) {
          r = rows.push([]) - 1;
          rowOf.set(key, r);
        }
        rows[r]!.push(id);
      }
      const row = rows.findIndex((ids) => ids.includes(focused!));
      const column = rows[row]!.indexOf(focused);
      const target = rows[row + dir];
      if (!target) return;
      fields.get(target[Math.min(column, target.length - 1)]!)?.focus();
    },
    pad: () => pad,
    subscribePad(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
  return keypad;
}

export type Keypad = ReturnType<typeof createKeypad>;
