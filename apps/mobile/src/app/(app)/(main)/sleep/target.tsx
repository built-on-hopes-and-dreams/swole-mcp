import { View } from 'react-native';
import { ageOnDay, proposedNeedS } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { today } from '../../../../features/diet/days';
import { useLifestyleSettings } from '../../../../features/diet/hooks';
import { LifestyleReminder } from '../../../../features/notifications/LifestyleReminder';
import { useProfile } from '../../../../features/profile/data';
import { durationText } from '../../../../features/sleep/format';
import { useTheme } from '../../../../theme/ThemeProvider';
import { CellField } from '../../../../ui/CellField';
import { ChipSelect } from '../../../../ui/ChipSelect';
import { Drawer } from '../../../../ui/drawer/Drawer';
import { FormGroup } from '../../../../ui/FormGroup';
import { NumberCell } from '../../../../ui/NumberCell';
import { useUserScope } from '../../../../user/UserScope';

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
            <CellField label="Sleep a night" hint={s.sleepNeedS == null && guide != null ? `Guidance for your age: ${durationText(guide)}` : undefined}>
              <NumberCell si={s.sleepNeedS ?? undefined} unit="clock" locked={false} label="Sleep a night" onCommit={(si) => void quiet(engine, 'update_lifestyle_settings', { sleepNeedS: si != null && si > 0 ? Math.round(si) : null })} />
            </CellField>
            <ChipSelect label="Work days" options={WEEKDAYS.map((d, i) => ({ value: String(i + 1), label: d }))} value={s.workDays.map(String)} onChange={(days) => void quiet(engine, 'update_lifestyle_settings', { workDays: days.map(Number) })} />
            <LifestyleReminder kind="sleep_checkin" />
          </FormGroup>
        </View>
      ) : null}
    </Drawer>
  );
}
