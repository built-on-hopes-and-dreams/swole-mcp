import { useMemo, useState, type ReactNode } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { templateChanges, type Workout } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { Body, Label } from '../../ui/Text';
import { waitLine } from '../live/waitLine';
import { TextButton } from '../../ui/TextButton';
import { useUserScope } from '../../user/UserScope';
import { useProfile } from '../profile/data';
import { useWorkoutActions } from '../workout/hooks';
import { changeLine } from './format';
import { saveTemplateFrom, templateEditedSince, updateTemplateFrom } from './fromWorkout';
import { useLocal } from '../../data/hooks';
import { TEMPLATE_TABLES } from './templates';
import { useTemplate } from './hooks';

const SHOW = 6;
/** The phone's own change log is read too: its unsynced edits don't move the template's version. */
const EDIT_TABLES = [...TEMPLATE_TABLES, '_changes'];

type Outcome = { kind: 'updated' | 'saved'; id: string; name: string } | { kind: 'kept' } | { kind: 'failed'; what: string } | null;

/**
 * Right after a workout (ADR 0023), what to do with its plan:
 * - started from a template and changed: list the changes, offer to write them into the template;
 * - from a template that was deleted meanwhile: offer to keep the plan as a new template;
 * - a blank workout: offer to keep it as a template, linked to this workout.
 * `plan` is the workout as it was planned (every set, done or skipped), so a skipped set is not a
 * change; `workout` is what was saved.
 */
export function TemplateOffer({
  workout: w,
  plan,
  waitFor,
  wrap = (c) => c,
}: {
  workout: Workout;
  plan: Workout;
  /** The agent changing this workout right now: saving waits for its change (waitLine). */
  waitFor: string | null;
  /** Frames the offer (a recap card); not called when there is nothing to offer. */
  wrap?: (children: ReactNode) => ReactNode;
}) {
  const t = useTheme();
  const { templates, engine } = useUserScope();
  const actions = useWorkoutActions();
  const { units } = useProfile();
  const found = useTemplate(plan.templateId);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const changes = useMemo(() => (found && !found.deleted ? templateChanges(plan, found.template) : []), [found, plan]);
  const editedSince = useLocal(engine, EDIT_TABLES, () => (plan.templateId ? templateEditedSince(engine, plan.templateId, w) : false), [plan.templateId, w.startedAt, w.templateVersion]);

  if (outcome?.kind === 'kept') return null;
  if (outcome?.kind === 'failed') {
    return wrap(
      <View style={{ gap: t.space.xs }}>
        <Body tone="danger">Couldn't {outcome.what}. Nothing was changed.</Body>
        <TextButton label="Try again" onPress={() => setOutcome(null)} />
      </View>,
    );
  }
  if (outcome) {
    return wrap(
      <View style={{ gap: t.space.xs }}>
        <Body tone="success">{outcome.kind === 'updated' ? `${outcome.name} is up to date.` : `Saved as ${outcome.name}.`}</Body>
        <TextButton label="See template" onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: outcome.id } })} />
      </View>
    );
  }

  const deps = { templates, actions };
  const saveAsNew = async () => {
    try {
      // A blank workout becomes "done from" the template it was saved as.
      const tpl = await saveTemplateFrom(deps, w.id, plan, w.name, !plan.templateId || found?.deleted || !found);
      setOutcome({ kind: 'saved', id: tpl.id, name: tpl.name });
    } catch (e) {
      console.warn('[templates] save from recap failed:', e);
      setOutcome({ kind: 'failed', what: 'save the template' });
    }
  };
  const keep = () => setOutcome({ kind: 'kept' });

  if (plan.templateId && found && !found.deleted) {
    if (changes.length === 0) return null;
    const tpl = found.template;
    const update = async () => {
      try {
        const saved = await updateTemplateFrom(deps, w.id, tpl.id, plan);
        if (saved) setOutcome({ kind: 'updated', id: saved.id, name: saved.name });
      } catch (e) {
        console.warn('[templates] update from recap failed:', e);
        setOutcome({ kind: 'failed', what: `update ${tpl.name}` });
      }
    };
    return wrap(
      <View style={{ gap: t.space.sm }}>
        <Label tone="accent">Update {tpl.name}?</Label>
        <Body tone="muted">You changed the plan in this workout:</Body>
        <View style={{ gap: 4 }}>
          {changes.slice(0, SHOW).map((c, i) => (
            <Body key={i} style={{ fontSize: t.type.body }}>
              · {changeLine(c, units)}
            </Body>
          ))}
          {changes.length > SHOW ? <Body tone="muted">and {changes.length - SHOW} more</Body> : null}
        </View>
        {editedSince ? <Body tone="muted">You also edited this template after starting. Updating replaces those edits with this workout's plan.</Body> : null}
        <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.xs }}>
          <GhostButton label="Keep as is" onPress={keep} style={{ flex: 1 }} />
          <GhostButton label="Update" tone="accent" solid disabled={!!waitFor} onPress={update} style={{ flex: 1 }} />
        </View>
        <TextButton label="Save as a new template instead" tone="muted" disabled={!!waitFor} onPress={saveAsNew} />
        {waitFor ? <Label>{waitLine(waitFor)}</Label> : null}
      </View>
    );
  }

  if (plan.exercises.length === 0) return null;
  const gone = plan.templateId != null;
  return wrap(
    <View style={{ gap: t.space.sm }}>
      <Label tone="accent">{gone ? 'Its template is gone' : 'Keep this as a template?'}</Label>
      <Body tone="muted">
        {gone
          ? 'The template this workout started from was deleted. Keep this plan as a new one?'
          : `Start ${w.name} again in one tap: its exercises, sets and weights, ready to go.`}
      </Body>
      <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.xs }}>
        <GhostButton label="Not now" onPress={keep} style={{ flex: 1 }} />
        <GhostButton label="Save template" tone="accent" solid disabled={!!waitFor} onPress={saveAsNew} style={{ flex: 1 }} />
      </View>
      {waitFor ? <Label>{waitLine(waitFor)}</Label> : null}
    </View>
  );
}
