import { router } from 'expo-router';
import { View } from 'react-native';
import { useEffect, useState } from 'react';
import { BODY, DIET_TYPES, REFERENCE_SETS, REMINDER_KINDS, UNITS, ageOnDay, proposedNeedS, type CommandInput } from '@swole/shared';
import { useLocal } from '../../../../data/hooks';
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
import { Chip } from '../../../../ui/Chip';
import { FieldFrame } from '../../../../ui/FieldFrame';
import { NumberCell } from '../../../../ui/NumberCell';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { Label } from '../../../../ui/Text';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { useUserScope } from '../../../../user/UserScope';
import { Section } from '../../../../ui/Section';
import { TileGrid } from '../../../../ui/TileGrid';
import { LockedField } from '../../../../ui/LockedField';
import { InfoButton } from '../../../../ui/InfoButton';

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
  const slots = useLocal(engine, ['meal_slots'], () => engine.read('meal_slots', { archived_at: null }, [['position', 'asc']]).map((r) => String(r.name)), []);
  const set = (patch: CommandInput<'update_lifestyle_settings'>) => void quiet(engine, 'update_lifestyle_settings', patch);
  const fluid = units.fluid === 'fl_oz' ? 'fl_oz' : 'ml';
  const basisFromProfile = profile.sex === 'female' || profile.sex === 'male';
  const needProposal = profile.birthDate ? proposedNeedS(ageOnDay(profile.birthDate, today())) : null;
  return (
    <Screen>
      <PageHeader eyebrow="Profile" title="Lifestyle" />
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
          <Section title="Water" about="The sizes one tap of water logs.">
            <View style={{ flexDirection: 'row', gap: t.space.md }}>
              <View style={{ flex: 1 }}>
                <FieldFrame label={`Glass (${UNITS[fluid].symbol})`}>
                  <NumberCell si={s.glassM3 ?? undefined} unit={fluid} locked={false} label="Glass size" group="water" order={0} onCommit={(si) => set({ glassM3: si && si > 0 ? si : null })} />
                </FieldFrame>
              </View>
              <View style={{ flex: 1 }}>
                <FieldFrame label={`Bottle (${UNITS[fluid].symbol})`}>
                  <NumberCell si={s.bottleM3 ?? undefined} unit={fluid} locked={false} label="Bottle size" group="water" order={1} onCommit={(si) => set({ bottleM3: si && si > 0 ? si : null })} />
                </FieldFrame>
              </View>
            </View>
          </Section>
          <Section title="Diet type" about="Proposes the nutrients pinned on top of each day (vegetarian and vegan: B12, iron, zinc, calcium, vitamin D, omega-3).">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
              {DIET_TYPES.map((d) => (
                <Chip key={d} label={DIET_LABEL[d]} active={s.dietType === d} onPress={() => set({ dietType: s.dietType === d ? null : d })} />
              ))}
            </View>
          </Section>
          <ToggleRow label="Hide numbers" about="Hides calories, body weight and figures that reveal them. Trend directions, food and protein stay." checked={s.hideNumbers} onToggle={() => set({ hideNumbers: !s.hideNumbers })} />
          <ToggleRow label="A workout makes it a training day" about="Without a routine, a finished workout turns the day into a training day." checked={s.workoutMakesTrainingDay} onToggle={() => set({ workoutMakesTrainingDay: !s.workoutMakesTrainingDay })} />
          <Section title="Calculation basis" about="Resting energy, energy floors and references differ by sex; nothing is calculated until one is set.">
            {basisFromProfile ? (
              <LockedField label="Equations" value={profile.sex === 'female' ? 'Female' : 'Male'} why="Follows the sex in your account." />
            ) : (
              <>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
                  <Chip label="Female equations" active={s.calcBasis === 'female'} onPress={() => set({ calcBasis: 'female' })} />
                  <Chip label="Male equations" active={s.calcBasis === 'male'} onPress={() => set({ calcBasis: 'male' })} />
                </View>
              </>
            )}
          </Section>
          <Section title="Weight rate window" about={`${BODY.rateWindows[0]} days reacts within two weeks; ${BODY.rateWindows[1]} covers a full menstrual cycle.`}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
              {BODY.rateWindows.map((w) => (
                <Chip key={w} label={`${w} days`} active={s.rateWindowDays === w} onPress={() => set({ rateWindowDays: w })} />
              ))}
            </View>
          </Section>
          <Section title="Nutrient references">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
              {REFERENCE_SETS.map((r) => (
                <Chip key={r} label={REFERENCE_LABEL[r]} active={s.referenceSet === r} onPress={() => set({ referenceSet: r })} />
              ))}
            </View>
          </Section>
          <Section title="Sleep" about={needProposal != null ? `For your age the guidance is ${durationText(needProposal)} (National Sleep Foundation); sleep debt uses it until you set your own.` : 'Sleep debt needs a sleep need, or your birth date for a proposal.'}>
            <FieldFrame label="Sleep need">
              <NumberCell si={s.sleepNeedS ?? undefined} unit="clock" locked={false} label="Sleep need" onCommit={(si) => set({ sleepNeedS: si != null && si > 0 ? Math.round(si) : null })} />
            </FieldFrame>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Label>Work days</Label>
              <InfoButton title="Work days" about={[{ text: 'Social jet lag compares your sleep on work days with free days.' }]} />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Work days">
              {WEEKDAYS.map((d, i) => (
                <Chip key={d} label={d} active={s.workDays.includes(i + 1)} onPress={() => set({ workDays: s.workDays.includes(i + 1) ? s.workDays.filter((w) => w !== i + 1) : [...s.workDays, i + 1] })} />
              ))}
            </View>
          </Section>
          <Section title="Steps" about="Steps come from your phone's health store. Leave it empty for no target.">
            <FieldFrame label="Daily step target">
              <NumberCell si={s.stepTarget ?? undefined} unit={null} locked={false} label="Daily step target" onCommit={(n) => set({ stepTarget: n != null && n > 0 ? Math.round(n) : null })} />
            </FieldFrame>
          </Section>
          <Section title="Body">
            <ToggleRow label="Cycle markers" about="Mark period days so weight changes across your cycle show on the weight chart. Never shared, never seen by an agent." checked={s.cycleMarkersEnabled} onToggle={() => set({ cycleMarkersEnabled: !s.cycleMarkersEnabled })} />
          </Section>
          <PhotoSettings />
          <ConsentSettings />
          <Section title="Reminders" about="Each is off until you turn it on. They come on this phone at the time you set.">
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
            <MealReminders />
          </Section>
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
    <View style={{ gap: t.space.sm }}>
      <Label>Meal logging</Label>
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
    </View>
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
        about="Ask for your fingerprint, face or screen lock before showing progress photos on this phone."
        checked={!!lock}
        onToggle={() => void setPhotoLock(engine.owner, !lock).then(setLock)}
      />
    </Section>
  );
}
