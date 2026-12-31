import { ActivityIndicator, View } from 'react-native';
import type { SwoleGptView } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GroupRow } from '../../ui/FormGroup';
import { NavList, NavRow } from '../../ui/NavRow';
import { SaveButton, useSave } from '../../ui/SaveButton';
import { Screen } from '../../ui/Screen';
import { Section } from '../../ui/Section';
import { Body, Label } from '../../ui/Text';
import { useDialog } from '../../ui/dialog/DialogHost';
import { ProblemText } from '../../ui/ProblemText';
import { useGiveUp, useUndoImport } from './data';
import { amountRows } from './words';
import { useMoment } from '../../lib/clock';

/** A save or an undo under way. It goes on without the app. */
export function Saving() {
  const t = useTheme();
  return (
    <Screen title="SwoleGPT">
      <View accessibilityLiveRegion="polite" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: t.space.lg }}>
        <ActivityIndicator size="large" color={t.colors.accent} />
        <Body weight="700">Updating your records</Body>
        <Body tone="muted">You can leave this page.</Body>
      </View>
    </Screen>
  );
}

/** What came over, bringing over what was logged since, and taking it all back. */
export function Saved({ view, onAgain }: { view: Extract<SwoleGptView, { state: 'saved' }>; /** Null: the import isn't open to them any more, and undoing is all there is. */ onAgain: (() => void) | null }) {
  const t = useTheme();
  const when = useMoment();
  const dialog = useDialog();
  const undo = useUndoImport();
  const back = useSave(null, () => undo.mutateAsync());
  const ask = async () => {
    const yes = await dialog.confirm({ title: 'Take it all back?', message: 'Everything this import added leaves Swole. Your SwoleGPT account stays as it is.', confirmLabel: 'Take it back', cancelLabel: 'Keep it', tone: 'danger' });
    if (yes) back.press();
  };
  return (
    <Screen title="SwoleGPT">
      <View style={{ gap: t.space.lg }}>
        <Section title={`Brought over ${when(view.savedAt)}`}>
          {amountRows(view.adds).map((a) => (
            <NavRow plain="reading" key={a.key} title={a.name} value={a.count} />
          ))}
        </Section>
        <NavList>
          {onAgain ? <NavRow glyph="download" title="Bring over what’s new" tone="accent" onPress={onAgain} /> : null}
          <NavRow glyph="undo" title="Undo the import" tone="danger" onPress={undo.isPending ? undefined : () => void ask()} />
        </NavList>
        <ProblemText text={back.why ?? view.failure} style={{ paddingHorizontal: t.space.md }} />
      </View>
    </Screen>
  );
}

/** Records no SwoleGPT could have saved: nothing comes over until they are put right. */
export function Refused({ view }: { view: Extract<SwoleGptView, { state: 'refused' }> }) {
  const giveUp = useGiveUp();
  const save = useSave(null, () => giveUp.mutateAsync());
  return (
    <Screen title="SwoleGPT" footer={<SaveButton save={save} label="Start over" busy={giveUp.isPending} />}>
      <Section title="These records can’t be read, so nothing was brought over">
        {view.problems.map((p, i) => (
          <GroupRow key={i}>
            <Body>{p.message}</Body>
            <Label>{p.path}</Label>
          </GroupRow>
        ))}
        {view.more ? <NavRow plain="reading" title={`${view.more.toLocaleString('en')} more`} /> : null}
      </Section>
    </Screen>
  );
}
