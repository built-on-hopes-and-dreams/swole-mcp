import { SelectField } from '../../../../ui/SelectField';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useEffect, useState } from 'react';
import { BODY, DIET_TYPES, REFERENCE_SETS, REMINDER_KINDS, UNITS, ageOnDay, proposedNeedS, type CommandInput } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { today } from '../../../../features/diet/days';
import { photoLockOn, setPhotoLock } from '../../../../features/photos/service';
import { MealReminderRow, ReminderRow } from '../../../../features/notifications/ReminderRow';
import { ConsentSettings } from '../../../../features/lifestyle/ConsentSettings';
import { askForNotifications } from '../../../../features/notifications/permission';
import { durationText } from '../../../../features/sleep/format';
import { useDietUnits, useFoodDay, useLifestyleSettings } from '../../../../features/diet/hooks';
import { useProfile } from '../../../../features/profile/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { ChipSelect } from '../../../../ui/ChipSelect';
import { CellField } from '../../../../ui/CellField';
import { NumberCell } from '../../../../ui/NumberCell';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { useUserScope } from '../../../../user/UserScope';
import { Section } from '../../../../ui/Section';
import { TileGrid } from '../../../../ui/TileGrid';
import { LockedField } from '../../../../ui/LockedField';
import { FormGroup } from '../../../../ui/FormGroup';

const DIET_LABEL: Record<(typeof DIET_TYPES)[number], string> = { vegetarian: 'Vegetarian', eggetarian: 'Eggetarian', vegan: 'Vegan', non_vegetarian: 'Non-vegetarian' };
const REFERENCE_LABEL: Record<(typeof REFERENCE_SETS)[number], string> = { icmr_nin_2020: 'ICMR-NIN 2020 (India)', us_dri: 'US DRI', eu_drv: 'EU DRV' };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const REMINDER_LABEL: Record<(typeof REMINDER_KINDS)[number], string> = { weigh_in: 'Weigh-in', sleep_checkin: 'Morning check-in', daily_stack: 'Daily stack' };

/**
 * Profile > Lifestyle (lifestyle 2.10 profile additions): meal slots, glass and bottle sizes, diet type
 * (it proposes pinned nutrients), hide numbers (X-6), the calculation basis, the weight rate window,
 * nutrient references, whether a workout makes it a training day, and the reminders (X-11, each off by
 * default, with its time), sleep need and work days, tracked measurement sites and cadence,
 * cycle markers, the photo lock, and the health-data consent (DPDP: read the notice, withdraw or agree). Every change is one command and shows at once (the photo lock is
 * this phone's own: it lives in secure storage beside the photo key).
 */
export default function LifestyleSettingsScreen() {
  const t = useTheme();
  const { engine } = useUserScope();
  const s = useLifestyleSettings();
  const units = useDietUnits();
  const { profile } = useProfile();
  const set = (patch: CommandInput<'update_lifestyle_settings'>) => void quiet(engine, 'update_lifestyle_settings', patch);
  const fluid = units.fluid === 'fl_oz' ? 'fl_oz' : 'ml';
  const basisFromProfile = profile.sex === 'female' || profile.sex === 'male';
  const needProposal = profile.birthDate ? proposedNeedS(ageOnDay(profile.birthDate, today())) : null;
  return (
    <Screen title="Lifestyle">
      {!s ? (
        <Skeleton width="100%" height={t.size.skeleton.page} />
      ) : (
        <View style={{ gap: t.space.xl }}>
          <TileGrid
            tiles={[
              { key: 'slots', glyph: 'food', title: 'Meal slots', onPress: () => router.push('/profile/meal-slots') },
              { key: 'targets', glyph: 'trend', title: 'Targets', onPress: () => router.push('/diet/targets') },
              { key: 'sites', glyph: 'ruler', title: 'Measurements', onPress: () => router.push('/profile/sites') },
              { key: 'phrase', glyph: 'camera', title: 'Photo recovery', onPress: () => router.push({ pathname: '/body/photo-key', params: { mode: 'show' } }) },
            ]}
          />
          <Section title="Water">
            <CellField label={`Glass (${UNITS[fluid].symbol})`}>
              <NumberCell si={s.glassM3 ?? undefined} unit={fluid} locked={false} label="Glass size" group="water" order={0} onCommit={(si) => set({ glassM3: si && si > 0 ? si : null })} />
            </CellField>
            <CellField label={`Bottle (${UNITS[fluid].symbol})`}>
              <NumberCell si={s.bottleM3 ?? undefined} unit={fluid} locked={false} label="Bottle size" group="water" order={1} onCommit={(si) => set({ bottleM3: si && si > 0 ? si : null })} />
            </CellField>
          </Section>
          <Section title="Food">
            <SelectField label="Diet type" value={s.dietType ?? 'none'} options={[{ value: 'none', label: 'Not set' }, ...DIET_TYPES.map((d) => ({ value: d, label: DIET_LABEL[d] }))]} onChange={(d) => set({ dietType: DIET_TYPES.find((x) => x === d) ?? null })} />
            <SelectField label="Nutrient reference" value={s.referenceSet} options={REFERENCE_SETS.map((r) => ({ value: r, label: REFERENCE_LABEL[r] }))} onChange={(r) => set({ referenceSet: r })} />
            {basisFromProfile ? (
              <LockedField label="Equations" value={profile.sex === 'female' ? 'Female' : 'Male'} why="Follows the sex in your account." />
            ) : (
              <SelectField label="Equations" value={s.calcBasis ?? null} options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]} onChange={(b) => set({ calcBasis: b })} />
            )}
          </Section>
          <FormGroup>
          <ToggleRow label="Hide numbers" about="Hides calories, body weight and figures that reveal them." checked={s.hideNumbers} onToggle={() => set({ hideNumbers: !s.hideNumbers })} />
          <ToggleRow label="Workout marks a training day" checked={s.workoutMakesTrainingDay} onToggle={() => set({ workoutMakesTrainingDay: !s.workoutMakesTrainingDay })} />
          </FormGroup>
          <Section title="Sleep">
            <CellField label="Sleep need" hint={s.sleepNeedS == null && needProposal != null ? `Guidance for your age: ${durationText(needProposal)}` : undefined}>
              <NumberCell si={s.sleepNeedS ?? undefined} unit="clock" locked={false} label="Sleep need" onCommit={(si) => set({ sleepNeedS: si != null && si > 0 ? Math.round(si) : null })} />
            </CellField>
            <ChipSelect
              label="Work days"
              options={WEEKDAYS.map((d, i) => ({ value: String(i + 1), label: d }))}
              value={s.workDays.map(String)}
              onChange={(days) => set({ workDays: days.map(Number) })}
            />
          </Section>
          <Section title="Steps">
            <CellField label="Daily step target">
              <NumberCell si={s.stepTarget ?? undefined} unit={null} locked={false} label="Daily step target" onCommit={(n) => set({ stepTarget: n != null && n > 0 ? Math.round(n) : null })} />
            </CellField>
          </Section>
          <Section title="Body">
            <SelectField label="Weight rate over" value={String(s.rateWindowDays)} options={BODY.rateWindows.map((w) => ({ value: String(w), label: `${w} days` }))} onChange={(w) => set({ rateWindowDays: BODY.rateWindows.find((x) => String(x) === w)! })} />
            <ToggleRow label="Cycle markers" about="Never shared, never seen by an agent." checked={s.cycleMarkersEnabled} onToggle={() => set({ cycleMarkersEnabled: !s.cycleMarkersEnabled })} />
          </Section>
          <PhotoSettings />
          <ConsentSettings />
          <Section title="Reminders">
            {REMINDER_KINDS.map((k) => (
              <ReminderRow
                key={k}
                kind={k}
                label={REMINDER_LABEL[k]}
                setting={s.reminders.find((x) => x.kind === k)}
                onChange={(next) => {
                  // Turning one on is the moment to ask for notifications (once; a no is respected).
                  if (next.enabled) void askForNotifications();
                  set({ reminders: [...s.reminders.filter((x) => x.kind !== k), next] });
                }}
              />
            ))}
          </Section>
          <MealReminders />
        </View>
      )}
    </Screen>
  );
}

/** Meal logging (X-11): one reminder per meal slot, each at its own time. */
function MealReminders() {
  const t = useTheme();
  const { engine } = useUserScope();
  const day = useFoodDay(today()).data;
  if (!day) return <Skeleton width="100%" height={t.size.skeleton.row} />;
  return (
    <Section title="Meal logging">
      {day.mealSlots.map((slot) => (
        <MealReminderRow
          key={slot.id}
          slot={slot}
          onChange={(reminderTime) => {
            if (reminderTime) void askForNotifications();
            void quiet(engine, 'set_meal_reminder', { mealSlotId: slot.id, reminderTime });
          }}
        />
      ))}
    </Section>
  );
}

/** The photo lock (O-6, this phone) and the recovery phrase. */
function PhotoSettings() {
  const t = useTheme();
  const { engine } = useUserScope();
  const [lock, setLock] = useState<boolean | null>(null);
  useEffect(() => void photoLockOn(engine.owner).then(setLock), [engine]);
  return (
    <Section title="Progress photos">
      <ToggleRow
        label="Photo lock"
        checked={!!lock}
        onToggle={() => void setPhotoLock(engine.owner, !lock).then(setLock)}
      />
    </Section>
  );
}
