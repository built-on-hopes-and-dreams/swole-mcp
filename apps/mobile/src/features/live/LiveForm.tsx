import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeProvider';
import { AgentEditScope } from '../../ui/AgentEdit';
import { ChangedElsewhere } from '../../ui/ChangedElsewhere';
import { useDrawer } from '../../ui/drawer/Drawer';
import { PageNote } from '../../ui/PageNote';
import { SaveButton, type Save } from '../../ui/SaveButton';
import { Screen } from '../../ui/Screen';
import { TextButton } from '../../ui/TextButton';
import type { LiveFormState } from './useLiveForm';

/** The question an open form asks when its row changed or was deleted elsewhere (ADR 0030). `onGone`: leave it, thrown away. */
export function Elsewhere({ of, what = of.what, style, onGone }: { of: LiveFormState; what?: string; /** Around the question, where there is one. */ style?: ViewStyle; onGone: () => void }) {
  const { state, keep } = of.live;
  if (state.kind !== 'changed' && state.kind !== 'deleted') return null;
  const ask = (
    <ChangedElsewhere
      kind={state.kind}
      what={what}
      by={of.agent.latestBy}
      onLoad={() => {
        of.agent.replay();
        of.reload();
      }}
      onKeep={keep}
      onDiscard={onGone}
    />
  );
  return style ? <View style={style}>{ask}</View> : ask;
}

/** A page that edits one saved thing: its title, its Save in the foot, and its parts under one another. */
export function EditorPage({ of, title, about, note, footer, called, loose, onGone = () => router.back(), children }: { of: LiveFormState; title: string; about?: string; note?: string | null; footer: ReactNode; /** What "changed elsewhere" calls it, where the agent's label says less. */ called?: string; /** Its parts are groups with names of their own. */ loose?: boolean; onGone?: () => void; children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <AgentEditScope editing={of.agent.editing} shown={of.agent.shown} what={of.what} inset={insets.top} style={{ flex: 1 }}>
      <Screen title={title} about={about} footer={footer}>
        <PageNote>{note}</PageNote>
        <View style={{ gap: loose ? t.space.xl : t.space.lg }}>
          <Elsewhere of={of} what={called} onGone={onGone} />
          {children}
        </View>
      </Screen>
    </AgentEditScope>
  );
}

/** The same in a drawer, with its Save and, for one that is stored, its Delete (with Undo) under its fields. */
export function EditorDrawer({ of, called, save, remove, children }: { of: LiveFormState; called?: string; save: Save; remove: (() => Promise<unknown>) | null; children: ReactNode }) {
  const t = useTheme();
  const drawer = useDrawer();
  return (
    <AgentEditScope editing={of.agent.editing} shown={of.agent.shown} what={of.what} style={{ flexGrow: 1, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      <Elsewhere of={of} what={called} onGone={() => drawer.close()} />
      {children}
      <SaveButton save={save} disabled={!!remove && !of.dirty} />
      {remove ? <TextButton label="Delete" tone="muted" onPress={() => drawer.close(() => void remove())} /> : null}
    </AgentEditScope>
  );
}
