import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { PrimaryButton } from './Button';
import { showProblems } from './keypad/KeypadScrollView';
import { Body } from './Text';
import { whyNotSaved } from './notice/notSaved';

export interface Save {
  /** Save was pressed: fields may show what is wrong with them. */
  tried: boolean;
  /** How often it was pressed. */
  presses: number;
  /** What keeps it from saving, for beside the button. */
  why: string | null;
  press: () => void;
}

/**
 * A form's Save (ADR 0081). `problem`: the first thing wrong with the form, in words that name the field, or null.
 * A press with a problem says it beside the button, and the page moves to the field (KeypadScrollView). Without one
 * it runs `run`, once however often it is pressed; if that fails, the button says why and the form keeps everything.
 * A `run` that has said by itself why it stopped (features/diet/actions `guarded`) just returns.
 */
export function useSave(problem: string | null, run: () => Promise<unknown>): Save {
  const [presses, setPresses] = useState(0);
  const tried = presses > 0;
  const [failed, setFailed] = useState<string | null>(null);
  const busy = useRef(false);
  const latest = useRef({ problem, run });
  latest.current = { problem, run };
  const press = useCallback(() => {
    if (busy.current) return;
    setPresses((n) => n + 1);
    setFailed(null);
    if (latest.current.problem) return showProblems();
    busy.current = true;
    void (async () => {
      try {
        await latest.current.run();
      } catch (e) {
        console.warn('[not saved] a form:', e);
        setFailed(whyNotSaved(e));
      } finally {
        busy.current = false;
      }
    })();
  }, []);
  return { tried, presses, why: tried ? (problem ?? failed) : null, press };
}

/** The button of `useSave`, with why it can't save right above it, wherever the page is scrolled to. */
export function SaveButton({ save, label = 'Save', disabled, busy }: { save: Save; label?: string; disabled?: boolean; /** It takes a while: a spinner stands on it. */ busy?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      {save.why ? (
        <View style={{ alignSelf: 'center', maxWidth: '100%', paddingHorizontal: t.space.md, paddingVertical: t.space.sm, borderRadius: t.radius.lg, backgroundColor: t.colors.raised }}>
          <Body tone="danger" accessibilityLiveRegion="assertive" style={{ textAlign: 'center' }}>
            {save.why}
          </Body>
        </View>
      ) : null}
      <PrimaryButton label={label} glyph="check" disabled={disabled} busy={busy} onPress={save.press} />
    </View>
  );
}
