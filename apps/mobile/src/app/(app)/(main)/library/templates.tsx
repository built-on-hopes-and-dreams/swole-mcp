import { TemplateRows } from '../../../../features/templates/TemplateLists';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useTemplates, useTemplateEditor } from '../../../../features/templates/hooks';
import { useOpenTemplateEditor } from '../../../../features/templates/useOpenEditor';
import { workoutDate } from '../../../../features/workout/WorkoutList';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../ui/Button';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageNote } from '../../../../ui/PageNote';
import { Screen } from '../../../../ui/Screen';
import { AgentAdding } from '../../../../features/live/AgentAdding';

/**
 * Library > Templates (ADR 0023): your saved plans, the last used first. Tap one for its summary;
 * New template opens the editor. An unsaved edit waits at the top.
 */
export default function TemplatesPage() {
  const t = useTheme();
  const rows = useTemplates();
  const draft = useTemplateEditor((s) => (s.dirty ? s.draft : null));
  const openEditor = useOpenTemplateEditor();

  return (
    <Screen title="Templates">
      <PageNote>{rows.length ? `${rows.length} ${rows.length === 1 ? 'template' : 'templates'}` : 'No templates yet'}</PageNote>
      {draft ? (
        <View style={{ marginBottom: t.space.lg }}>
          <NavList>
            <NavRow badge="template" detail="Not saved yet · continue editing" title={draft.name.trim() || 'New template'} onPress={() => router.push('/workout/template/edit')} />
          </NavList>
        </View>
      ) : null}
      <GhostButton label="New template" glyph="plus" onPress={() => void openEditor(null)} />
      <AgentAdding root="templates" thing="a template" />

      {rows.length ? (
        <View style={{ marginTop: t.space.xl }}>
          <TemplateRows rows={rows} more={({ lastUsed }) => (lastUsed ? `last ${workoutDate(lastUsed)}` : 'not used yet')} />
        </View>
      ) : null}
    </Screen>
  );
}
