import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { PHOTO_POSES } from '@swole/shared';
import { dayTitle } from '../../../../features/diet/days';
import { usePhotos, type Photo } from '../../../../features/photos/hooks';
import { PhotoGate } from '../../../../features/photos/PhotoGate';
import { PhotoView } from '../../../../features/photos/PhotoView';
import { POSE_LABEL } from '../../../../features/photos/poses';
import { useClock } from '../../../../lib/clock';
import { clockOf } from '../../../../features/lifestyle/time';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Chip } from '../../../../ui/Chip';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Kicker, Label } from '../../../../ui/Text';

/** Furthest a pinch zooms in. */
const MAX_ZOOM = 4;

/**
 * Compare two progress photos of one pose (lifestyle B-4, 2.7): side by side or with a slider wipe,
 * pinch to zoom on both at once (the same part of both photos stays in view). Any two dates: Before
 * and After pick from the pose's photos.
 */
export default function CompareScreen() {
  const params = useLocalSearchParams<{ pose?: string; after?: string }>();
  const t = useTheme();
  const [pose, setPose] = useState<string>(params.pose ?? 'front');
  const photos = usePhotos(pose);
  const oldestFirst = [...photos].reverse();
  const [beforeId, setBefore] = useState<string | null>(null);
  const [afterId, setAfter] = useState<string | null>(params.after ?? null);
  const after = photos.find((p) => p.id === afterId) ?? photos[0] ?? null;
  const before = oldestFirst.find((p) => p.id === beforeId) ?? oldestFirst.find((p) => p.id !== after?.id) ?? null;
  const [mode, setMode] = useState<'side' | 'slider'>('side');
  return (
    <Screen>
      <PageHeader eyebrow="Progress photos" title="Compare" />
      <PhotoGate>
        <View style={{ gap: t.space.lg }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Pose">
            {PHOTO_POSES.map((p) => (
              <Chip key={p} label={POSE_LABEL[p]} active={pose === p} onPress={() => (setPose(p), setBefore(null), setAfter(null))} />
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="How to compare">
            <Chip label="Side by side" active={mode === 'side'} onPress={() => setMode('side')} />
            <Chip label="Slider" active={mode === 'slider'} onPress={() => setMode('slider')} />
          </View>
          {before && after && before.id !== after.id ? (
            <>
              {mode === 'side' ? <SideBySide before={before} after={after} /> : <Slider before={before} after={after} />}
              <Label>Pinch to zoom; both photos zoom together.</Label>
              <DatePicker label="Before" photos={oldestFirst} picked={before.id} onPick={setBefore} />
              <DatePicker label="After" photos={oldestFirst} picked={after.id} onPick={setAfter} />
            </>
          ) : (
            <Body tone="muted">{`Comparing needs two ${POSE_LABEL[pose as keyof typeof POSE_LABEL].toLowerCase()} photos.`}</Body>
          )}
        </View>
      </PhotoGate>
    </Screen>
  );
}

function DatePicker({ label, photos, picked, onPick }: { label: string; photos: readonly Photo[]; picked: string; onPick: (id: string) => void }) {
  const clock = useClock();
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      <Kicker tone="muted">{label}</Kicker>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel={label}>
        {photos.map((p) => (
          <Chip key={p.id} label={`${dayTitle(p.day)} ${clock(clockOf(p.at))}`} active={p.id === picked} onPress={() => onPick(p.id)} />
        ))}
      </View>
    </View>
  );
}

/** One zoom (scale and pan) shared by both photos. */
function useZoom() {
  const scale = useSharedValue(1);
  const start = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const pinch = usePinchGesture({
    onBegin: () => {
      'worklet';
      start.value = scale.value;
    },
    onUpdate: (e) => {
      'worklet';
      scale.value = Math.min(MAX_ZOOM, Math.max(1, start.value * e.scale));
    },
    onFinalize: () => {
      'worklet';
      if (scale.value <= 1) {
        x.value = withSpring(0);
        y.value = withSpring(0);
      }
    },
  });
  const pan = usePanGesture({
    minPointers: 2,
    onUpdate: (e) => {
      'worklet';
      x.value = e.translationX / scale.value;
      y.value = e.translationY / scale.value;
    },
  });
  const gesture = useSimultaneousGestures(pinch, pan);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }, { translateX: x.value }, { translateY: y.value }] }));
  return { gesture, style };
}

function SideBySide({ before, after }: { before: Photo; after: Photo }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const w = (width - t.space.lg * 2 - t.space.sm) / 2;
  const h = (w * after.height) / after.width;
  const zoom = useZoom();
  return (
    <GestureDetector gesture={zoom.gesture}>
      <View style={{ flexDirection: 'row', gap: t.space.sm }}>
        {[before, after].map((p, i) => (
          <View key={p.id} style={{ gap: t.space.xs }}>
            <View style={{ width: w, height: h, overflow: 'hidden', borderRadius: t.radius.sm }}>
              <Animated.View style={zoom.style}>
                <PhotoView photo={p} width={w} height={h} />
              </Animated.View>
            </View>
            <Label>{`${i ? 'After' : 'Before'} · ${dayTitle(p.day)}`}</Label>
          </View>
        ))}
      </View>
    </GestureDetector>
  );
}

/** The slider wipe: After over Before, cut at the handle; drag the handle across. */
function Slider({ before, after }: { before: Photo; after: Photo }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const w = width - t.space.lg * 2;
  const h = (w * after.height) / after.width;
  const split = useSharedValue(w / 2);
  const from = useSharedValue(w / 2);
  const zoom = useZoom();
  const drag = usePanGesture({
    maxPointers: 1,
    onBegin: () => {
      'worklet';
      from.value = split.value;
    },
    onUpdate: (e) => {
      'worklet';
      split.value = Math.min(w, Math.max(0, from.value + e.translationX));
    },
  });
  const both = useSimultaneousGestures(zoom.gesture, drag);
  const clip = useAnimatedStyle(() => ({ width: split.value }));
  const handle = useAnimatedStyle(() => ({ transform: [{ translateX: split.value - t.size.line / 2 }] }));
  return (
    <View style={{ gap: t.space.xs }}>
      <GestureDetector gesture={both}>
        <View style={{ width: w, height: h, overflow: 'hidden', borderRadius: t.radius.sm }} accessible accessibilityLabel={`Before ${dayTitle(before.day)} and after ${dayTitle(after.day)}, drag to wipe between them`}>
          <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, zoom.style]}>
            <PhotoView photo={before} width={w} height={h} />
          </Animated.View>
          <Animated.View style={[{ position: 'absolute', left: 0, top: 0, height: h, overflow: 'hidden' }, clip]}>
            <Animated.View style={zoom.style}>
              <PhotoView photo={after} width={w} height={h} />
            </Animated.View>
          </Animated.View>
          <Animated.View style={[{ position: 'absolute', top: 0, left: 0, width: t.size.line, height: h, backgroundColor: t.colors.accent }, handle]} />
        </View>
      </GestureDetector>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Label>{`After · ${dayTitle(after.day)}`}</Label>
        <Label>{`Before · ${dayTitle(before.day)}`}</Label>
      </View>
    </View>
  );
}
