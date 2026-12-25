import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { View } from 'react-native';
import { planSummary } from '../../../../features/templates/format';
import { useTemplateChoices, useTemplateEditor } from '../../../../features/templates/hooks';
import { starterSeed } from '../../../../features/templates/starters';
import { useOpenTemplateEditor } from '../../../../features/templates/useOpenEditor';
import { workoutDate } from '../../../../features/workout/WorkoutList';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../ui/Button';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { AgentRow } from '../../../../features/live/AgentRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';
import { AgentAdding } from '../../../../features/live/AgentAdding';

/**
 * Library > Templates (ADR 0023): your saved plans, the last used first. Tap one for its summary;
 * New template opens the editor. An unsaved edit waits at the top. With no templates yet, a few
 * starting points open in the editor as your own copy.
 */
export default function TemplatesPage() {
  const t = useTheme();
  const choices = useTemplateChoices();
  const rows = choices.saved ? choices.rows : [];
  const draft = useTemplateEditor((s) => (s.dirty ? s.draft : null));
  const openEditor = useOpenTemplateEditor();

  return (
    <Screen>
      <PageHeader
        eyebrow="Library"
        title="Templates"
        sub={rows.length ? `${rows.length} ${rows.length === 1 ? 'plan' : 'plans'} to start in one tap` : 'Save a plan once, start it in one tap.'}
      />
      {draft ? (
        <View style={{ marginBottom: t.space.lg }}>
          <NavList>
            <NavRow detail="Not saved yet · continue editing" title={draft.name.trim() || 'New template'} onPress={() => router.push('/workout/template/edit')} />
          </NavList>
        </View>
      ) : null}
      <GhostButton label="New template" glyph="plus" onPress={() => void openEditor(null)} />
      <AgentAdding root="templates" thing="a template" />

      {choices.saved ? (
        <View style={{ marginTop: t.space.xl }}>
          <NavList>
            {rows.map(({ template: tpl, lastUsed }) => (
              <AgentRow key={tpl.id} root="templates" id={tpl.id}>
                <NavRow
                  detail={`${planSummary(tpl.exercises)} · ${lastUsed ? `last ${workoutDate(lastUsed)}` : 'not used yet'}`}
                  title={tpl.name}
                  onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: tpl.id } })}
                />
              </AgentRow>
            ))}
          </NavList>
          <Body tone="muted" style={{ marginTop: t.space.md }}>
            Finish a blank workout and you can keep it as a template too.
          </Body>
        </View>
      ) : (
        <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
          <Label>Or start from one of these</Label>
          <NavList>
            {choices.starters.map((s) => (
              <NavRow
                key={s.key}
                detail={`${s.note} · ${planSummary(s.exercises)}`}
                title={s.name}
                onPress={() => void openEditor(null, starterSeed(s, Crypto.randomUUID))}
              />
            ))}
          </NavList>
        </View>
      )}
    </Screen>
  );
}
