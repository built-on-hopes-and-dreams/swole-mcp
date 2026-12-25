import { useState } from 'react';
import { View } from 'react-native';
import { SLEEP_TAGS, localIsoTime, type CommandInput } from '@swole/shared';
import { guarded, undoable } from '../../../../features/diet/actions';
import { dayTitle, today, useShownDay } from '../../../../features/diet/days';
import { TAG_LABEL } from '../../../../features/sleep/format';
import { useCheckin } from '../../../../features/sleep/hooks';
import { useLiveMarkView } from '../../../../data/useMarks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { AgentEditScope } from '../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Display, Kicker, Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';
import { Heading } from '../../../../ui/Section';

const SCALE = [1, 2, 3, 4, 5] as const;
const RESTED = ['Exhausted', 'Tired', 'OK', 'Rested', 'Fresh'];
const QUALITY = ['Very poor', 'Poor', 'Fair', 'Good', 'Very good'];
/** Tags the user adds; the automatic ones come from what was logged. */
const USER_TAGS = SLEEP_TAGS.filter((x) => !x.automatic).map((x) => x.id);

/**
 * The morning check-in (lifestyle S-1, 2.10): how rested and sleep quality, 1 to 5, and optional tags,
 * in three taps. One per day: a second replaces the first. An agent's check-in while the sheet is open
 * shows here.
 */
export default function CheckinSheet() {
  const t = useTheme();
  const day = useShownDay();
  return (
    <Drawer
      heightRatio={t.size.drawer.sm}
      header={
        <View style={{ gap: t.space.xs }}>
          <Label>{dayTitle(day)}</Label>
          <Display size={t.type.title}>Check in</Display>
        </View>
      }
    >
      <CheckinForm day={day} />
    </Drawer>
  );
}

function CheckinForm({ day }: { day: string }) {
  const t = useTheme();
  const { engine, marks } = useUserScope();
  const drawer = useDrawer();
  const saved = useCheckin(day)?.value ?? null;
  const [rested, setRested] = useState<number | null>(saved?.rested ?? null);
  const [quality, setQuality] = useState<number | null>(saved?.quality ?? null);
  const [tags, setTags] = useState<string[]>(saved?.tags ?? []);
  const agent = useLiveMarkView(marks, 'sleep_checkins', day);
  const save = async () => {
    if (rested == null || quality == null) return;
    const now = engine.now();
    const r = await guarded(() =>
      engine.run('log_sleep_checkin', {
        at: localIsoTime(now),
        ...(day !== today(now) ? { day } : {}),
        rested,
        quality,
        tags: tags as CommandInput<'log_sleep_checkin'>['tags'],
        note: saved?.note ?? '',
      }),
    );
    if (r) drawer.close();
  };
  const scale = (label: string, words: string[], value: number | null, set: (n: number) => void) => (
    <View style={{ gap: t.space.sm }}>
      <Kicker>{label}</Kicker>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel={label}>
        {SCALE.map((n) => (
          <Chip key={n} label={`${n} ${words[n - 1]}`} active={value === n} onPress={() => set(n)} />
        ))}
      </View>
    </View>
  );
  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="check-in" style={{ flexGrow: 1, paddingHorizontal: t.space.lg, gap: t.space.lg }}>
      {scale('How rested', RESTED, rested, setRested)}
      {scale('Sleep quality', QUALITY, quality, setQuality)}
      <View style={{ gap: t.space.sm }}>
        <Heading title="Tags" about="Late caffeine, alcohol, a late meal and late training are tagged from what you logged." />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
          {USER_TAGS.map((x) => (
            <Chip key={x} label={TAG_LABEL[x] ?? x} active={tags.includes(x)} onPress={() => setTags(tags.includes(x) ? tags.filter((y) => y !== x) : [...tags, x])} />
          ))}
        </View>
      </View>
      <PrimaryButton label="Save" disabled={rested == null || quality == null} onPress={() => void save()} />
      {saved ? <TextButton label="Delete check-in" tone="muted" onPress={() => drawer.close(() => void undoable(engine, 'delete_sleep_checkin', { day }, 'Deleted the check-in'))} /> : null}
    </AgentEditScope>
  );
}
