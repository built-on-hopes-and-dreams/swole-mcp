import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { File, Paths } from 'expo-file-system';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { VideoView, useVideoPlayer } from 'expo-video';
import { WORKOUT_MEDIA } from '@swole/shared';
import { VideoPrep } from '../../../modules/video-prep';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { SheetTitle } from '../../ui/SheetTitle';
import { Label } from '../../ui/Text';
import { formatRestClock } from '../workout/format';

/** Pictures along the bar. */
const FRAMES = 8;
const BAR_H = 56;

/**
 * Which minute of a longer video to keep: its pictures along a bar, with a window to drag over them. The
 * video above plays what is inside it, over and over.
 */
export function TrimSheet({ uri, durationMs, onDone }: { uri: string; durationMs: number; onDone: (startMs: number | null) => void }) {
  const t = useTheme();
  const keepMs = WORKOUT_MEDIA.videoSec * 1000;
  const [width, setWidth] = useState(0);
  const [start, setStart] = useState(0);
  const [frames, setFrames] = useState<string[]>([]);
  const x = useSharedValue(0);
  const from = useSharedValue(0);
  const window = (width * keepMs) / durationMs;
  const max = Math.max(0, width - window);

  useEffect(() => {
    let live = true;
    const made: string[] = [];
    void (async () => {
      for (let i = 0; i < FRAMES && live; i++) {
        const f = new File(Paths.cache, `trim-${i}-${Date.now()}.jpg`);
        await VideoPrep!.frame(uri, ((i + 0.5) / FRAMES) * durationMs, 160, 0.6, f.uri);
        made.push(f.uri);
        if (live) setFrames([...made]);
      }
      // A picture that can't be read leaves its place empty; the bar still works.
    })().catch(() => {});
    return () => {
      live = false;
      for (const m of made) new File(m).delete();
    };
  }, [uri, durationMs]);

  const player = useVideoPlayer(uri, (p) => {
    p.muted = true;
    p.timeUpdateEventInterval = 0.25;
    p.play();
  });
  useEffect(() => {
    player.currentTime = start / 1000;
    const sub = player.addListener('timeUpdate', ({ currentTime }) => {
      if (currentTime * 1000 >= start + keepMs) player.currentTime = start / 1000;
    });
    return () => sub.remove();
  }, [player, start, keepMs]);

  const drag = usePanGesture({
    // A drag down is the sheet's.
    activeOffsetX: [-4, 4],
    failOffsetY: [-24, 24],
    onBegin: () => {
      'worklet';
      from.value = x.value;
    },
    onUpdate: (e) => {
      'worklet';
      x.value = Math.max(0, Math.min(max, from.value + e.translationX));
    },
    onDeactivate: () => {
      'worklet';
      scheduleOnRN(setStart, max > 0 ? (x.value / max) * (durationMs - keepMs) : 0);
    },
  });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Video" glyph="play" title="Choose a minute" />
      <VideoView player={player} nativeControls={false} contentFit="contain" style={{ height: 260, borderRadius: t.radius.md, overflow: 'hidden' }} />
      <GestureDetector gesture={drag}>
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Start of the minute"
          accessibilityValue={{ text: formatRestClock(start / 1000) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => {
            const next = Math.max(0, Math.min(durationMs - keepMs, start + (e.nativeEvent.actionName === 'increment' ? 5000 : -5000)));
            x.value = (next / (durationMs - keepMs)) * max;
            setStart(next);
          }}
          style={{ height: BAR_H, borderRadius: t.radius.sm, overflow: 'hidden', flexDirection: 'row', backgroundColor: t.colors.raised }}
        >
          {Array.from({ length: FRAMES }, (_, i) => (
            <Image key={i} source={frames[i] ? { uri: frames[i] } : null} contentFit="cover" style={{ flex: 1, height: BAR_H, opacity: 0.45 }} />
          ))}
          {width > 0 ? <Animated.View style={[StyleSheet.absoluteFill, { width: window, borderRadius: t.radius.sm, outlineWidth: t.effects.stroke, outlineOffset: -t.effects.stroke, outlineColor: t.colors.accent, outlineStyle: 'solid', backgroundColor: t.colors.accentSoft }, moved]} /> : null}
        </View>
      </GestureDetector>
      <Label style={{ textAlign: 'center', fontVariant: ['tabular-nums'] }}>{`${formatRestClock(start / 1000)} to ${formatRestClock((start + keepMs) / 1000)}`}</Label>
      <View style={{ flexDirection: 'row', gap: t.space.sm }}>
        <GhostButton label="Cancel" onPress={() => onDone(null)} style={{ flex: 1 }} />
        <GhostButton label="Add" tone="accent" solid onPress={() => onDone(Math.round(start))} style={{ flex: 1 }} />
      </View>
    </View>
  );
}
