import { memo, useEffect } from 'react';
import { View } from 'react-native';
import type { Engine } from '../../data/engine';
import { useUserScope } from '../../user/UserScope';
import { useTheme } from '../../theme/ThemeProvider';
import { Chip } from '../../ui/Chip';
import { IconAction } from '../../ui/IconAction';
import { useAnchoredPicker } from '../../ui/picker/useAnchoredPicker';
import { useAdding, useAddMedia, useTrim, useWorkoutMedia } from './hooks';
import { MediaStrip, openMedia } from './MediaStrip';
import { BlockHead } from '../workout/RecapParts';
import { addPickedWhileClosed, canFilm, type MediaSource, type MediaTarget } from './service';

const SOURCES: { value: MediaSource; label: string }[] = [
  { value: 'photo', label: 'Take a photo' },
  ...(canFilm ? [{ value: 'video', label: 'Record a video' } as const] : []),
  { value: 'library', label: 'Choose from gallery' },
];

/** The camera button of a part of a workout: takes, records or chooses. As an icon among a card's actions, or as a chip with its word. */
export function AddMedia({ engine, target, as, size }: { engine: Engine; target: MediaTarget; as: 'icon' | 'chip'; size?: number }) {
  const menu = useAnchoredPicker();
  const add = useAddMedia(engine);
  const open = () => menu.open<MediaSource>({ label: 'Photo or video', width: 220, options: SOURCES, onSelect: (source) => add(target, source) });
  const look = { glyph: 'camera', onPress: open } as const;
  return (
    <View ref={menu.ref} collapsable={false}>
      {as === 'icon' ? <IconAction {...look} label="Photo or video" size={size} /> : <Chip {...look} label="Add" accessibilityLabel="Add a photo or video" />}
    </View>
  );
}

/** The strip of one exercise's card: its own and its sets', each set's with its mark. */
export const ExerciseMedia = memo(function ExerciseMedia({ engine, workoutId, exerciseId, marks, bleed }: { engine: Engine; workoutId: string; exerciseId: string; marks: (setId: string) => string | undefined; bleed: number }) {
  const part = { exercise: exerciseId };
  return <MediaStrip items={useWorkoutMedia(engine, workoutId, part)} adding={useAdding(workoutId, part)} marks={marks} bleed={bleed} />;
});

/** In a set's sheet: its own, and the button to add one. `close` takes the sheet away before one opens full screen. */
export function SetMedia({ engine, target, close }: { engine: Engine; target: MediaTarget & { setId: string }; close: (after: () => void) => void }) {
  const t = useTheme();
  const part = { set: target.setId };
  const items = useWorkoutMedia(engine, target.workoutId, part);
  return (
    <View style={{ gap: t.space.sm }}>
      <BlockHead glyph="camera" text="Photos and videos" aside={<AddMedia engine={engine} target={target} as="chip" />} />
      <MediaStrip items={items} adding={useAdding(target.workoutId, part)} onOpen={(at) => close(() => openMedia(items, at))} />
    </View>
  );
}

/** A workout's own part of its page: the button to add to the whole workout, over its strip. `all`: every one in it, not only those of the whole workout. */
export function WorkoutMediaBlock({ engine, workoutId, all = false, bleed }: { engine: Engine; workoutId: string; all?: boolean; bleed?: number }) {
  const t = useTheme();
  const part = all ? undefined : 'workout';
  return (
    <View style={{ gap: t.space.sm }}>
      <BlockHead glyph="camera" text="Photos and videos" aside={<AddMedia engine={engine} target={{ workoutId, exerciseInstanceId: null, setId: null }} as="chip" />} />
      <MediaStrip items={useWorkoutMedia(engine, workoutId, part)} adding={useAdding(workoutId, part)} bleed={bleed} />
    </View>
  );
}

/** Goes on with what was picked when Android ended the app under the camera or the gallery. Draws nothing. */
export function PickedWhileClosed() {
  const { engine } = useUserScope();
  const trim = useTrim();
  useEffect(() => void addPickedWhileClosed(engine, trim), [engine, trim]);
  return null;
}
