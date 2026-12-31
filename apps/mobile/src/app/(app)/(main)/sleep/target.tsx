import { View } from 'react-native';
import { ageOnDay, proposedNeedS } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { today } from '../../../../features/diet/days';
import { useLifestyleSettings } from '../../../../features/diet/hooks';
import { LifestyleReminder } from '../../../../features/notifications/LifestyleReminder';
import { useProfile } from '../../../../features/profile/data';
import { durationText } from '../../../../features/sleep/format';
import { useTheme } from '../../../../theme/ThemeProvider';
import { ChipSelect } from '../../../../ui/ChipSelect';
import { DurationField } from '../../../../ui/DurationField';
import { Drawer } from '../../../../ui/drawer/Drawer';
import { FormGroup } from '../../../../ui/FormGroup';
import { useUserScope } from '../../../../user/UserScope';

const HOUR_S = 3600;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** What your nights are held against (ADR 0109): how long you need, which days you work, and the morning check-in's reminder. Each change saves at once. */
export default function SleepTargetSheet() {
  const t = useTheme();
  const { engine } = useUserScope();
  const s = useLifestyleSettings();
  const { profile } = useProfile();
  const guide = profile.birthDate ? proposedNeedS(ageOnDay(profile.birthDate, today())) : null;
  return (
    <Drawer heightRatio={t.size.drawer.sm} title="Sleep target">
      {s ? (
        <View style={{ paddingHorizontal: t.space.lg }}>
          <FormGroup>
            <DurationField
              label="Sleep a night"
              value={s.sleepNeedS}
              start={guide ?? 8 * HOUR_S}
              maxSec={16 * HOUR_S}
              step={60}
              none="Not set"
              format={durationText}
              hint={s.sleepNeedS === null && guide !== null ? `Guidance for your age: ${durationText(guide)}` : undefined}
              onChange={(sleepNeedS) => void quiet(engine, 'update_lifestyle_settings', { sleepNeedS })}
            />
            <ChipSelect label="Work days" options={WEEKDAYS.map((d, i) => ({ value: String(i + 1), label: d }))} value={s.workDays.map(String)} onChange={(days) => void quiet(engine, 'update_lifestyle_settings', { workDays: days.map(Number) })} />
            <LifestyleReminder kind="sleep_checkin" />
          </FormGroup>
        </View>
      ) : null}
    </Drawer>
  );
}
