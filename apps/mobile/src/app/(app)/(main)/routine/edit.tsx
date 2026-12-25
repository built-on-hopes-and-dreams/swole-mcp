import { useEffect, useMemo, useRef, useState } from 'react';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { MISSED_POLICIES, WEEKDAYS, type MissedPolicy, type Weekday } from '@swole/shared';
import { askForNotifications, notificationsAllowed } from '../../../../features/notifications/permission';
import { DayField } from '../../../../features/calendar/DayField';
import { useRoutine } from '../../../../features/routines/hooks';
import {
  deviceTimeZone,
  formFromRoutine,
  PROBLEM_TEXT,
  REMINDER_TIMES,
  reminderLabel,
  routineFromForm,
  todayHere,
  WEEKDAY_LABEL,
  WEEKDAY_SHORT,
  type FormProblem,
  type RoutineForm,
} from '../../../../features/routines/form';
import { useTemplates } from '../../../../features/templates/hooks';
import { useUserScope } from '../../../../user/UserScope';
import { useLiveDraft } from '../../../../data/hooks';
import type { FieldMark } from '../../../../data/marks';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLiveMarkView } from '../../../../data/useMarks';
import { AgentEditScope, LiveMark } from '../../../../ui/AgentEdit';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { ChipSelect } from '../../../../ui/ChipSelect';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { Field } from '../../../../ui/Field';
import { Screen } from '../../../../ui/Screen';
import { SelectField } from '../../../../ui/SelectField';
import { FormGroup, GroupRow } from '../../../../ui/FormGroup';
import { NavRow } from '../../../../ui/NavRow';
import { Section } from '../../../../ui/Section';
import { IconButton } from '../../../../ui/IconButton';
import { TimeField } from '../../../../ui/TimeField';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { Label } from '../../../../ui/Text';

const REST = 'rest';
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
const DAY_OPTIONS = WEEKDAYS.map((d) => ({ value: d, label: WEEKDAY_SHORT[d] }));

/**
 * Create or edit a routine (ADR 0025): which template on which day, or templates in turn on set
 * days; when it runs; what a missed day does; a reminder. Editing a routine that has started keeps
 * what already happened. Leaving with changes asks first.
 */
export default function RoutineEditor() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useRoutine(id ?? null);
  const own = existing && !existing.deleted ? existing.routine : null;
  // Deleted elsewhere while open: "keep mine" then Save brings it back under the same id.
  const kept = useRef(own);
  if (own) kept.current = own;
  const shown = own ?? kept.current;
  const { routines, engine, marks } = useUserScope();
  const insets = useSafeAreaInsets();
  const templates = useTemplates();
  const dialog = useDialog();
  const today = useMemo(() => todayHere(), []);
  // What the form was filled from: the routine as stored then, and its stored version, so a change
  // made elsewhere while the screen is open (an agent, another phone) can be told apart (ADR 0030).
  const seedOf = () => ({ form: formFromRoutine(own, today), version: own ? (existing?.version ?? null) : null, base: existing?.routine ?? kept.current ?? null });
  const [seed, setSeed] = useState(seedOf);
  const [form, setForm] = useState<RoutineForm>(seed.form);
  const [problem, setProblem] = useState<FormProblem | null>(null);
  const newId = useRef(Crypto.randomUUID());
  // A reminder needs notifications: asked when it is turned on, and said plainly when they are off.
  const [allowed, setAllowed] = useState(true);
  const wantsReminder = form.reminder != null;
  useEffect(() => {
    if (wantsReminder) void notificationsAllowed().then(setAllowed);
  }, [wantsReminder]);
  const set = (patch: Partial<RoutineForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem(null);
  };

  const names = new Map(templates.map((r) => [r.template.id, r.template.name]));
  // A template deleted since it was picked still shows, so the day isn't silently emptied.
  const options = (picked: string | undefined) => [
    ...templates.map((r) => ({ value: r.template.id, label: r.template.name })),
    ...(picked && !names.has(picked) ? [{ value: picked, label: 'Deleted template' }] : []),
  ];
  const dirty = JSON.stringify(form) !== JSON.stringify(seed.form);
  // Live: no changes here takes the new version by itself; changes here ask.
  const reload = () => {
    const next = seedOf();
    setSeed(next);
    setForm(next.form);
    setProblem(null);
  };
  const live = useLiveDraft(engine, { root: 'routines', key: id ? { id } : null, base: seed.version, dirty, reload });
  // An agent's work on this routine: "is editing", then what it changed (held while the form has changes).
  const agent = useLiveMarkView(marks, 'routines', id ?? null, dirty);
  const started = shown != null && today >= shown.startDate && shown.endedAt == null;

  const allowLeave = usePreventRemove(dirty, ({ repeat }) => {
    void dialog
      .confirm({ title: 'Throw away changes?', message: shown ? `Your changes to ${shown.name} are not saved.` : 'This routine has not been saved.', confirmLabel: 'Throw away', cancelLabel: 'Keep editing', tone: 'danger' })
      .then((yes) => yes && repeat());
  });

  // Saving runs a few commands; a second press meanwhile would save twice.
  const saving = useRef(false);
  const save = async () => {
    if (saving.current) return;
    const base = own ?? kept.current ?? { id: newId.current, timeZone: deviceTimeZone(), createdAt: new Date().toISOString() };
    const r = routineFromForm(form, base, Date.now());
    if (!r.ok) {
      setProblem(r.problem);
      return;
    }
    saving.current = true;
    const savedId = await routines.save(r.routine, seed.base).finally(() => (saving.current = false));
    const saved = engine.aggregate('routine', { id: savedId });
    // Its own save is not a change made elsewhere.
    setSeed({ form, version: saved ? String(saved.root.version) : null, base: saved?.value ?? null });
    allowLeave();
    if (!own || !router.canGoBack()) router.replace({ pathname: '/routine/[id]', params: { id: savedId } });
    else router.back();
  };
  const err = (...p: FormProblem[]) => (problem && p.includes(problem) ? PROBLEM_TEXT[problem] : null);

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="routine" inset={insets.top} style={{ flex: 1 }}>
      <Screen title={shown ? 'Edit routine' : 'New routine'} footer={<PrimaryButton label="Save routine" onPress={save} />}>
        <View style={{ gap: t.space.xl }}>
          {live.state.kind === 'changed' || live.state.kind === 'deleted' ? (
            <ChangedElsewhere
              kind={live.state.kind}
              what="routine"
              by={agent.latestBy}
              onLoad={() => {
                agent.replay();
                reload();
              }}
              onKeep={live.keep}
              onDiscard={() => {
                allowLeave();
                if (router.canGoBack()) router.back();
                else router.replace('/library/routines');
              }}
            />
          ) : null}
          <LiveMark field={F.name}>
            <FormGroup>
            <Field label="Name" value={form.name} onChangeText={(name) => set({ name })} placeholder="e.g. Push pull legs" maxLength={80} error={err('no-name')} autoFocus={!shown} />
            </FormGroup>
          </LiveMark>

          <LiveMark field={F.schedule}>
            <Section title="Schedule">
            <SelectField label="Repeats" options={KINDS} value={form.kind} onChange={(kind) => set({ kind })} />

            {form.kind === 'weekly' ? (
              <>
                {WEEKDAYS.map((d: Weekday) => (
                  <SelectField
                    key={d}
                    label={WEEKDAY_LABEL[d]}
                    value={form.weekly[d] ?? REST}
                    options={[{ value: REST, label: 'Rest' }, ...options(form.weekly[d])]}
                    onChange={(v) => set({ weekly: { ...form.weekly, [d]: v === REST ? undefined : v } })}
                  />
                ))}
                {err('no-days') ? (
                  <GroupRow>
                    <Label tone="danger">{err('no-days')}</Label>
                  </GroupRow>
                ) : null}
              </>
            ) : (
              <>
                <ChipSelect label="Training days" options={DAY_OPTIONS} value={form.rotationDays} onChange={(rotationDays) => set({ rotationDays })} error={err('no-days')} />
                {form.sequence.map((tid, i) => (
                  <NavRow
                    key={`${tid}-${i}`}
                    title={`${i + 1}. ${names.get(tid) ?? 'Deleted template'}`}
                    end={<IconButton glyph="trash" accessibilityLabel={`Remove ${names.get(tid) ?? 'the deleted template'}`} onPress={() => set({ sequence: form.sequence.filter((_, j) => j !== i) })} />}
                  />
                ))}
                  <SelectField
                    label="Next"
                    value={null}
                    placeholder="Pick a template"
                    options={options(undefined)}
                    onChange={(v) => form.sequence.length < 30 && set({ sequence: [...form.sequence, v] })}
                    error={err('no-templates')}
                  />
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
        </View>
      </Screen>
    </AgentEditScope>
  );
}
