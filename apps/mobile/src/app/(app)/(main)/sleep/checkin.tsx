import { useState } from 'react';
import { View } from 'react-native';
import { SLEEP_TAGS, localIsoTime, type CommandInput } from '@swole/shared';
import { guarded, undoable } from '../../../../features/diet/actions';
import { dayTitle, today, useShownDay } from '../../../../features/diet/days';
import { TAG_LABEL } from '../../../../features/sleep/format';
import { useCheckin } from '../../../../features/sleep/hooks';
import { useLiveMarkView } from '../../../../data/useMarks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { SaveButton, useSave } from '../../../../ui/SaveButton';
import { AgentEditScope } from '../../../../ui/AgentEdit';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { PickedChips } from '../../../../ui/PickedChips';
import { StepSlider } from '../../../../ui/StepSlider';
import { Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';

/** What 1 to 5 is called. */
const RESTED = ['Exhausted', 'Tired', 'OK', 'Rested', 'Fresh'];
const QUALITY = ['Very poor', 'Poor', 'Fair', 'Good', 'Very good'];
/** Tags the user adds; the automatic ones come from what was logged. */
const USER_TAGS = SLEEP_TAGS.filter((x) => !x.automatic).map((x) => ({ value: x.id as string, label: TAG_LABEL[x.id] ?? x.id }));

/**
 * The morning check-in (lifestyle S-1, 2.10): how rested and sleep quality, 1 to 5 on a line of steps each, and
 * optional tags from a list. One per day: a second replaces the first. An agent's check-in while the sheet is open
 * shows here.
 */
export default function CheckinSheet() {
  const t = useTheme();
  const day = useShownDay();
  return (
    <Drawer
      heightRatio={t.size.drawer.sm}
      over={dayTitle(day)}
      title="Check in"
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
  const problem = rested == null ? 'Say how rested you feel' : quality == null ? 'Say how good your sleep was' : null;
  const save = useSave(problem, async () => {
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
  });
  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="check-in" style={{ flexGrow: 1, paddingHorizontal: t.space.lg, gap: t.space.lg }}>
      <StepSlider label="How rested" words={RESTED} value={rested === null ? null : rested - 1} onChange={(i) => setRested(i + 1)} />
      <StepSlider label="Sleep quality" words={QUALITY} value={quality === null ? null : quality - 1} onChange={(i) => setQuality(i + 1)} />
      <View style={{ gap: t.space.sm }}>
        <Label>Tags</Label>
        <PickedChips label="Tags" add="Add tag" kicker="Check in" options={USER_TAGS} value={tags} onChange={setTags} />
      </View>
      <SaveButton save={save} />
      {saved ? <TextButton label="Delete check-in" tone="muted" onPress={() => drawer.close(() => void undoable(engine, 'delete_sleep_checkin', { day }, 'Deleted the check-in'))} /> : null}
    </AgentEditScope>
  );
}
