import { useEffect, useMemo, useRef, useState } from 'react';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import { MISSED_POLICIES, ROTATION_STEPS_MAX, type MissedPolicy } from '@swole/shared';
import { askForNotifications, notificationsAllowed } from '../../../../features/notifications/permission';
import { DayField } from '../../../../features/calendar/DayField';
import { useRoutine } from '../../../../features/routines/hooks';
import {
  deviceTimeZone,
  formFromRoutine,
  PROBLEM_TEXT,
  routineFromForm,
  todayHere,
  type FormProblem,
} from '../../../../features/routines/form';
import { templateName } from '../../../../features/routines/format';
import { WeekPlan } from '../../../../features/routines/WeekPlan';
import { TemplateSheet, useTemplateSheet } from '../../../../features/templates/TemplateSheet';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Body } from '../../../../ui/Text';
import { WeekDays } from '../../../../ui/WeekDays';
import { useTemplateNames, useTemplates } from '../../../../features/templates/hooks';
import { useUserScope } from '../../../../user/UserScope';
import type { FieldMark } from '../../../../data/marks';
import { LiveMark } from '../../../../ui/AgentEdit';
import { EditorPage } from '../../../../features/live/LiveForm';
import { useLiveForm } from '../../../../features/live/useLiveForm';
import { SaveButton, useSave } from '../../../../ui/SaveButton';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { Field } from '../../../../ui/Field';
import { ProblemText } from '../../../../ui/ProblemText';
import { SelectField } from '../../../../ui/SelectField';
import { FormGroup, GroupRow } from '../../../../ui/FormGroup';
import { useLive } from '../../../../ui/live';
import { NavRow } from '../../../../ui/NavRow';
import { Section } from '../../../../ui/Section';
import { IconButton } from '../../../../ui/IconButton';
import { TimeField } from '../../../../ui/TimeField';
import { ToggleRow } from '../../../../ui/ToggleRow';

const KINDS = [
  { value: 'weekly', label: 'Same days weekly' },
  { value: 'rotation', label: 'In turn' },
] as const;
const ENDS = [
  { value: 'date', label: 'On a date' },
  { value: 'open', label: 'Keep going' },
] as const;
const POLICIES: Record<MissedPolicy, string> = {
  skip: 'Skip',
  carry: 'Shift the plan',
  'carry-extend': 'Shift and extend',
};
/** Each form field's rows, for the live marks of an agent's change. */
const F = {
  name: { tbl: 'routines', col: 'name' },
  schedule: [{ tbl: 'routines', col: 'schedule_kind' }, { tbl: 'routine_weekly_days' }, { tbl: 'routine_rotation_days' }, { tbl: 'routine_rotation_steps' }],
  start: { tbl: 'routines', col: 'start_date' },
  end: { tbl: 'routines', col: 'end_date' },
  missed: { tbl: 'routines', col: 'missed_policy' },
  reminder: { tbl: 'routines', col: 'reminder_time' },
  note: { tbl: 'routines', col: 'note' },
} satisfies Record<string, FieldMark | readonly FieldMark[]>;

/**
 * Create or edit a routine (ADR 0025): which template on which day, or templates in turn on set
 * days; when it runs; what a missed day does; a reminder. Editing a routine that has started keeps
 * what already happened. Leaving with changes asks first.
 */
export default function RoutineEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useRoutine(id ?? null);
  const own = existing && !existing.deleted ? existing.routine : null;
  // Deleted elsewhere while open: "keep mine" then Save brings it back under the same id.
  const kept = useRef(own);
  if (own) kept.current = own;
  const shown = own ?? kept.current;
  const { routines, engine } = useUserScope();
  const templates = useTemplates();
  const dialog = useDialog();
  const t = useTheme();
  const today = useMemo(() => todayHere(), []);
  // What the form was filled from: the routine as stored then, and its stored version, so a change
  // made elsewhere while the screen is open (an agent, another phone) can be told apart (ADR 0030).
  const f = useLiveForm({
    root: 'routines',
    id: id ?? null,
    what: 'routine',
    read: () => ({ form: formFromRoutine(own, today), version: own ? (existing?.version ?? null) : null, base: existing?.routine ?? kept.current ?? null }),
  });
  const { form, dirty, put: set } = f;
  const newId = useRef(Crypto.randomUUID());
  // A reminder needs notifications: asked when it is turned on, and said plainly when they are off.
  const [allowed, setAllowed] = useState(true);
  const wantsReminder = form.reminder != null;
  useEffect(() => {
    if (wantsReminder) void notificationsAllowed().then(setAllowed);
  }, [wantsReminder]);

  const names = useTemplateNames();
  const pickTemplate = useTemplateSheet();
  const choices = useMemo(() => templates.map((r) => r.template), [templates]);
  const liveChoices = useLive(choices);

  const allowLeave = usePreventRemove(dirty, ({ repeat }) => {
    void dialog
      .confirm({ title: 'Throw away changes?', message: shown ? `Your changes to ${shown.name} are not saved.` : 'This routine has not been saved.', confirmLabel: 'Throw away', cancelLabel: 'Keep editing', tone: 'danger' })
      .then((yes) => yes && repeat());
  });

  const base = own ?? kept.current ?? { id: newId.current, timeZone: deviceTimeZone(), createdAt: new Date().toISOString() };
  const made = routineFromForm(form, base, Date.now());
  const save = useSave(made.ok ? null : PROBLEM_TEXT[made.problem], async () => {
    if (!made.ok) return;
    const savedId = await routines.save(made.routine, f.stored);
    const saved = engine.aggregate('routine', { id: savedId });
    // Its own save is not a change made elsewhere.
    f.saved({ form, version: saved ? String(saved.root.version) : null, base: saved?.value ?? null });
    allowLeave();
    if (!own || !router.canGoBack()) router.replace({ pathname: '/routine/[id]', params: { id: savedId } });
    else router.back();
  });
  const err = (...p: FormProblem[]) => (save.tried && !made.ok && p.includes(made.problem) ? PROBLEM_TEXT[made.problem] : null);

  return (
    <EditorPage of={f} title={shown ? 'Edit routine' : 'New routine'} footer={<SaveButton label="Save routine" save={save} />} loose
      onGone={() => {
        allowLeave();
        if (router.canGoBack()) router.back();
        else router.replace('/library/routines');
      }}
    >
          <LiveMark field={F.name}>
            <FormGroup>
            <Field label="Name" value={form.name} onChangeText={(name) => set({ name })} placeholder="e.g. Push pull legs" maxLength={80} error={err('no-name')} autoFocus={!shown} />
            </FormGroup>
          </LiveMark>

          <LiveMark field={F.schedule}>
            <Section title="Schedule">
            <SelectField label="Repeats" options={KINDS} value={form.kind} onChange={(kind) => set({ kind })} />

            {form.kind === 'weekly' ? (
              <WeekPlan week={form.weekly} templates={choices} onChange={(weekly) => set({ weekly })} error={err('no-days')} />
            ) : (
              <>
                <GroupRow>
                  <View style={{ gap: t.space.sm }}>
                    <Body>Training days</Body>
                    <WeekDays
                      of="Training day"
                      on={(d) => form.rotationDays.includes(d)}
                      onPress={(d) => set({ rotationDays: form.rotationDays.includes(d) ? form.rotationDays.filter((x) => x !== d) : [...form.rotationDays, d] })}
                    />
                    {err('no-days') ? <ProblemText text={err('no-days')} /> : null}
                  </View>
                </GroupRow>
                {form.sequence.map((tid, i) => (
                  <NavRow badge="template"
                    key={`${tid}-${i}`}
                    title={`${i + 1}. ${templateName(names, tid)}`}
                    end={<IconButton glyph="trash" accessibilityLabel={`Remove ${names.get(tid) ?? 'the deleted template'}`} onPress={() => set({ sequence: form.sequence.filter((_, j) => j !== i) })} />}
                  />
                ))}
                {form.sequence.length < ROTATION_STEPS_MAX ? (
                  <NavRow
                    glyph="plus"
                    tone="accent"
                    title={choices.length ? 'Add template' : 'New template'}
                    onPress={() =>
                      choices.length
                        ? void pickTemplate(choices.length, (close) => (
                            <TemplateSheet
                              kicker="In turn"
                              title={`Workout ${form.sequence.length + 1}`}
                              templates={liveChoices}
                              onPick={(v) => {
                                // Onto the steps as they are now, which an agent may have changed meanwhile.
                                if (v) f.setForm((x) => (x.sequence.length < ROTATION_STEPS_MAX ? { ...x, sequence: [...x.sequence, v] } : x));
                                close();
                              }}
                            />
                          ))
                        : router.push('/library/templates')
                    }
                  />
                ) : null}
                {err('no-templates') ? (
                  <GroupRow>
                    <ProblemText text={err('no-templates')} />
                  </GroupRow>
                ) : null}
              </>
            )}
            </Section>
          </LiveMark>

          <Section title="Dates">
          <LiveMark field={F.start}>
            <DayField label="Starts" today={today} value={form.startDate} onChange={(startDate) => set({ startDate })} error={err('no-start')} />
          </LiveMark>
          <LiveMark field={F.end}>
            <SelectField label="Ends" options={ENDS} value={form.ends} onChange={(ends) => set({ ends, missedPolicy: ends === 'open' && form.missedPolicy === 'carry-extend' ? 'carry' : form.missedPolicy })} />
            {form.ends === 'date' ? <DayField label="Last day" today={today} min={form.startDate} value={form.endDate} onChange={(endDate) => set({ endDate })} error={err('no-end', 'ends-before-start')} /> : null}
          </LiveMark>
          </Section>

          <FormGroup>
            <LiveMark field={F.missed}>
              <SelectField
                label="Missed workout"
                value={form.missedPolicy}
                options={MISSED_POLICIES.filter((p) => p !== 'carry-extend' || form.ends === 'date').map((p) => ({ value: p, label: POLICIES[p] }))}
                onChange={(missedPolicy) => set({ missedPolicy })}
                error={err('open-carry-extend')}
              />
            </LiveMark>
            <LiveMark field={F.reminder}>
              <ToggleRow
                label="Reminder"
                checked={form.reminder != null}
                onToggle={() => {
                  set({ reminder: form.reminder ? null : '07:00' });
                  if (!form.reminder) void askForNotifications().then(setAllowed);
                }}
              />
              {form.reminder ? <TimeField label="Time" value={form.reminder} onChange={(reminder) => set({ reminder })} start={form.reminder} error={allowed ? null : "Notifications are off for Swole in your phone's settings"} /> : null}
            </LiveMark>
          </FormGroup>

          <LiveMark field={F.note}>
            <FormGroup>
            <Field label="Note" value={form.note} onChangeText={(note) => set({ note })} multiline maxLength={500} placeholder="What this block is for" />
            </FormGroup>
          </LiveMark>
    </EditorPage>
  );
}
