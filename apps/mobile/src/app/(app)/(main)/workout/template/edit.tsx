import { FIXED_TEXT_MAX } from '../../../../../ui/cellSize';
import { useEffect, useMemo, useRef, useState } from 'react';
import { router, usePreventRemove } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated from 'react-native-reanimated';
import type { WorkoutExercise } from '@swole/shared';
import { useProfile } from '../../../../../features/profile/data';
import { planSummary } from '../../../../../features/templates/format';
import { useTemplateEditor, useTemplateEditorActions } from '../../../../../features/templates/hooks';
import { PlanCards, cardKeys, usePlanCards, useReorderRow } from '../../../../../features/workout/PlanCards';
import { PlanEditorProvider, type PlanEditor } from '../../../../../features/workout/PlanContext';
import { WorkoutTitleInput } from '../../../../../features/workout/WorkoutTitleInput';
import { perfLap } from '../../../../../lib/perf';
import { PerfProfiler } from '../../../../../lib/PerfProfiler';
import { useTransitionReady } from '../../../../../lib/useTransitionReady';
import { Glyph, useTheme } from '../../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../../ui/Button';
import { Chip } from '../../../../../ui/Chip';
import { useDialog } from '../../../../../ui/dialog/DialogHost';
import { Dimmed, FocusDimProvider } from '../../../../../ui/focus/FocusDim';
import { KeypadScrollView } from '../../../../../ui/keypad/KeypadScrollView';
import { NoteField } from '../../../../../ui/NoteField';
import { ReorderProvider } from '../../../../../ui/reorder/Reorder';
import { PageGlow } from '../../../../../ui/PageGlow';
import { Body, Display, Label } from '../../../../../ui/Text';
import { useShake } from '../../../../../ui/useShake';
import { ChangedElsewhere } from '../../../../../ui/ChangedElsewhere';
import { useLiveDraft } from '../../../../../data/hooks';
import { TEMPLATE } from '../../../../../features/live/fields';
import { useLiveMarkView } from '../../../../../data/useMarks';
import { AgentEditScope, LiveMark } from '../../../../../ui/AgentEdit';
import { useUserScope } from '../../../../../user/UserScope';

const BAR_H = 38;
const BACK_W = BAR_H - 8;
const NO_EXERCISES: WorkoutExercise[] = [];

type Issue = { reason: 'no-name' | 'empty' } | { reason: 'name-taken'; suggestion: string } | null;

/**
 * The template editor (ADR 0023): the same exercise cards and set rows as the active workout,
 * without ticking. Edits go to a draft kept on the phone (a killed app comes back to it); Save
 * writes the template. Leaving with unsaved changes asks first.
 */
export default function TemplateEditor() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const ready = useTransitionReady();
  // Dev timing: push → this render starting is navigation and other screens; after it, this screen.
  const started = useRef(false);
  if (!started.current) {
    started.current = true;
    perfLap('editor', 'editor: render starts');
  }
  const current = useTemplateEditor((s) => s.draft);
  // Keep showing the last draft while the screen leaves after Save or Throw away.
  const last = useRef(current);
  if (current) last.current = current;
  const draft = last.current;
  const dirty = useTemplateEditor((s) => s.dirty);
  const actions = useTemplateEditorActions();
  // Live (ADR 0030): a change made elsewhere (an agent, another phone) reloads a draft with no
  // changes, or asks when the draft has some. Keyed on the open draft, so it goes quiet on leave.
  const { engine, marks, templates } = useUserScope();
  const savedId = current && !current.isNew ? current.id : null;
  // An agent's work on this template: "is editing", then what it changed (held while the draft has changes).
  const agent = useLiveMarkView(marks, 'templates', savedId, dirty);
  const live = useLiveDraft(engine, {
    root: 'templates',
    key: savedId ? { id: savedId } : null,
    base: current?.baseVersion ?? null,
    dirty,
    reload: () => actions.reload(),
  });
  const { units } = useProfile();
  const dialog = useDialog();
  const { style: shakeStyle, shake } = useShake();
  const [issue, setIssue] = useState<Issue>(null);
  // Saving runs a few commands; a second press meanwhile would save twice.
  const saving = useRef(false);
  const exercises = draft?.exercises ?? NO_EXERCISES;
  // A new template opens on its first card; a saved one opens closed, to see the whole plan.
  const { openIds, toggle, hold } = usePlanCards(() => (draft?.isNew && draft.exercises[0] ? [draft.exercises[0].id] : []));
  const keys = useMemo(() => cardKeys(exercises), [exercises]);
  const renderRow = useReorderRow(exercises, false);
  const editor = useMemo<PlanEditor>(
    () => ({
      mode: 'plan',
      plan: 'template',
      actions,
      replace: (id) => router.push({ pathname: '/workout/add', params: { replace: id, target: 'template' } }),
      addTo: (id) => router.push({ pathname: '/workout/add', params: { superset: id, target: 'template' } }),
      exercises: () => templates.editor.getState().draft?.exercises ?? NO_EXERCISES,
    }),
    [actions, templates],
  );

  const allowLeave = usePreventRemove(dirty, ({ repeat }) => {
    void dialog
      .confirm({
        title: 'Throw away changes?',
        message: draft?.isNew ? 'This template has not been saved.' : `Your changes to ${draft?.name.trim() || 'this template'} are not saved.`,
        confirmLabel: 'Throw away',
        cancelLabel: 'Keep editing',
        tone: 'danger',
      })
      .then((yes) => {
        if (!yes) return;
        actions.discard();
        repeat();
      });
  });

  // Leaving without changes forgets the draft, so the next Edit starts from the template as it is then.
  useEffect(() => () => actions.close(), [actions]);
  useEffect(() => perfLap('editor', 'editor: first render on screen'), []);
  useEffect(() => {
    if (ready) perfLap('editor', 'editor: slide-in done, cards render', true);
  }, [ready]);

  if (!draft) return <NothingOpen />;

  const save = async () => {
    if (saving.current) return;
    saving.current = true;
    const r = await actions.save().finally(() => (saving.current = false));
    if (!r.ok) {
      // Failed: nothing new to say on the form (it stays open with the changes kept).
      if (r.reason === 'failed') return shake();
      setIssue(r.reason === 'name-taken' ? { reason: 'name-taken', suggestion: r.suggestion ?? '' } : { reason: r.reason });
      if (r.reason !== 'empty') shake();
      return;
    }
    allowLeave();
    // A new template: its summary in place of the editor. An edit: back to where Edit was pressed
    // (usually that summary), so the stack doesn't hold it twice.
    if (draft.isNew || !router.canGoBack()) router.replace({ pathname: '/workout/template/[id]', params: { id: r.template.id } });
    else router.back();
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/library/templates'));

  return (
    <PerfProfiler id="template editor">
    <PlanEditorProvider value={editor}>
      <ReorderProvider keys={keys} renderRow={renderRow} onMove={actions.moveExercise} action="reorder">
        <FocusDimProvider>
          <View style={{ flex: 1, paddingTop: insets.top }}>
            <PageGlow />
            <AgentEditScope editing={agent.editing} shown={agent.shown} what="template" style={{ flex: 1 }}>
              <View style={{ paddingHorizontal: t.space.md, paddingVertical: t.space.sm, borderBottomWidth: 1, borderColor: t.colors.line, gap: t.space.xs }}>
                <Dimmed style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, height: BAR_H }}>
                  <Pressable
                    onPress={back}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Back"
                    style={({ pressed }) => ({
                      width: BACK_W,
                      height: BAR_H,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: t.radius.sm,
                      backgroundColor: pressed ? t.colors.raised : 'transparent',
                    })}
                  >
                    <View style={{ transform: [{ rotate: '90deg' }] }}>
                      <Glyph name="chevron.down" size={18} color={t.colors.ink} />
                    </View>
                  </Pressable>
                  <Label numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ flex: 1 }}>{draft.isNew ? 'New template' : 'Edit template'}</Label>
                  {/* Solid only when a press would save. Before that it stays pressable, and a press says what's
                      missing (the name shakes, or a line asks for an exercise), rather than doing nothing. */}
                  <GhostButton
                    label="Save"
                    tone="accent"
                    solid={(dirty || draft.isNew) && draft.name.trim() !== '' && exercises.length > 0}
                    onPress={save}
                    accessibilityHint={draft.name.trim() === '' ? 'Name the template first' : exercises.length === 0 ? 'Add an exercise first' : undefined}
                    style={{ minHeight: BAR_H, paddingHorizontal: t.space.md }}
                  />
                </Dimmed>
                <Dimmed owner="template-title" style={{ marginLeft: BACK_W + t.space.sm }}>
                  <LiveMark field={TEMPLATE.name}>
                    <Animated.View style={shakeStyle}>
                      <WorkoutTitleInput
                        value={draft.name}
                        onChange={(n) => {
                          actions.rename(n);
                          if (issue && issue.reason !== 'empty') setIssue(null);
                        }}
                        invalid={issue?.reason === 'no-name' || issue?.reason === 'name-taken'}
                        spotlight="template-title"
                        placeholder="Name this template"
                        label="Template name"
                      />
                    </Animated.View>
                  </LiveMark>
                  {issue?.reason === 'no-name' ? (
                    <Body tone="danger" style={{ marginTop: t.space.xs }}>
                      Name the template to save it.
                    </Body>
                  ) : null}
                  {issue?.reason === 'name-taken' ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, marginTop: t.space.xs }}>
                      <Body tone="danger" style={{ flex: 1 }}>
                        You already have a template called {draft.name.trim()}.
                      </Body>
                      <Chip
                        label={`Use ${issue.suggestion}`}
                        onPress={() => {
                          actions.rename(issue.suggestion);
                          setIssue(null);
                        }}
                      />
                    </View>
                  ) : null}
                </Dimmed>
              </View>

              {live.state.kind === 'changed' || live.state.kind === 'deleted' ? (
                <View style={{ paddingHorizontal: t.space.md, paddingTop: t.space.sm }}>
                  <ChangedElsewhere
                    kind={live.state.kind}
                    what="template"
                    by={agent.latestBy}
                    onLoad={() => {
                      agent.replay();
                      actions.reload(true);
                    }}
                    onKeep={live.keep}
                    onDiscard={() => {
                      actions.discard();
                      allowLeave();
                      back();
                    }}
                  />
                </View>
              ) : null}

              <KeypadScrollView
                {...hold.scrollProps}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingTop: t.space.md, paddingBottom: insets.bottom + t.space.xl, gap: t.space.md }}
              >
                <Dimmed owner="template-note" style={{ paddingHorizontal: t.space.md, gap: t.space.xs }}>
                  <LiveMark field={TEMPLATE.note}>
                    <NoteField value={draft.note} onCommit={actions.setTemplateNote} placeholder="What it's for: push day, deload week…" spotlight="template-note" />
                  </LiveMark>
                </Dimmed>
                <Dimmed style={{ paddingHorizontal: t.space.md }}>
                  <Label>{planSummary(exercises)}</Label>
                </Dimmed>
                <PlanCards
                  exercises={exercises}
                  units={units}
                  openIds={openIds}
                  onToggle={toggle}
                  ready={ready}
                  empty="No exercises yet. Add the first one; its sets and weights become the plan."
                />
                <Dimmed style={{ gap: t.space.sm, paddingHorizontal: t.space.md }}>
                  {issue?.reason === 'empty' && exercises.length === 0 ? <Body tone="danger">Add at least one exercise to save the template.</Body> : null}
                  <GhostButton
                    label="Add exercise"
                    glyph="plus"
                    onPress={() => {
                      setIssue(null);
                      router.push({ pathname: '/workout/add', params: { target: 'template' } });
                    }}
                  />
                </Dimmed>
                {hold.spacer}
              </KeypadScrollView>
            </AgentEditScope>
          </View>
        </FocusDimProvider>
      </ReorderProvider>
    </PlanEditorProvider>
    </PerfProfiler>
  );
}

/** Reached with no draft open (a stale link, or it was saved elsewhere). */
function NothingOpen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, paddingTop: insets.top + t.space.xl, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      <PageGlow />
      <Display size={28}>Nothing to edit</Display>
      <Body tone="muted">This template was saved or closed.</Body>
      <GhostButton label="Templates" onPress={() => router.replace('/library/templates')} />
    </View>
  );
}
