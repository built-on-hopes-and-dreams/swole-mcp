import { router } from 'expo-router';
import { View } from 'react-native';
import { useRoutines, type RoutineRow } from '../../../../features/routines/hooks';
import { nextLabel } from '../../../../features/routines/format';
import { useTemplates } from '../../../../features/templates/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../ui/Button';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { AgentRow } from '../../../../features/live/AgentRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';
import { AgentAdding } from '../../../../features/live/AgentAdding';

/**
 * Library > Routines (ADR 0025): plans of templates over the weeks, the ones on the go first.
 * Each row says what's next. A routine needs templates, so with none yet it points there first.
 */
export default function RoutinesPage() {
  const t = useTheme();
  const rows = useRoutines();
  const templates = useTemplates();
  const names = new Map(templates.map((r) => [r.template.id, r.template.name]));
  const going = rows.filter((r) => r.overview.state !== 'finished');
  const done = rows.filter((r) => r.overview.state === 'finished');

  const list = (items: RoutineRow[]) => (
    <NavList>
      {items.map(({ routine, overview }) => (
        <AgentRow key={routine.id} entity="routine" id={routine.id}>
          <NavRow
            label={nextLabel(overview, names)}
            value={routine.name}
            onPress={() => router.push({ pathname: '/routine/[id]', params: { id: routine.id } })}
          />
        </AgentRow>
      ))}
    </NavList>
  );

  return (
    <Screen>
      <PageHeader
        eyebrow="Library"
        title="Routines"
        sub={going.length ? `${going.length} on the go` : 'Plan which template you train on which day. Missed days are handled for you.'}
      />
      <AgentAdding entity="routine" thing="a routine" />
      {templates.length === 0 ? (
        <View style={{ gap: t.space.sm }}>
          <Body tone="muted">A routine is built from templates. Save one first.</Body>
          <GhostButton label="Go to templates" glyph="plus" onPress={() => router.push('/library/templates')} />
        </View>
      ) : (
        <GhostButton label="New routine" glyph="plus" onPress={() => router.push('/routine/edit')} />
      )}
      {going.length > 0 ? <View style={{ marginTop: t.space.xl }}>{list(going)}</View> : null}
      {done.length > 0 ? (
        <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
          <Label>Finished</Label>
          {list(done)}
        </View>
      ) : null}
      {rows.length === 0 && templates.length > 0 ? (
        <Body tone="muted" style={{ marginTop: t.space.md }}>
          Once it starts, the day's workout shows on Home, ready to start.
        </Body>
      ) : null}
    </Screen>
  );
}
