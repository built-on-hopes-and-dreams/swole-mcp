import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useEventListener } from 'expo';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WorkoutMediaAudience } from '@swole/shared';
import { mediaWords } from '../../../../features/media/MediaStrip';
import { MediaImage, mediaSource, type MediaSource } from '../../../../features/media/MediaImage';
import { useWorkoutMedia, type MediaItem } from '../../../../features/media/hooks';
import { deleteMedia, kickMedia, mediaQueue } from '../../../../features/media/service';
import { useStorageToken } from '../../../../lib/storage/phone';
import { quiet } from '../../../../features/diet/actions';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../user/UserScope';
import { IconAction } from '../../../../ui/IconAction';
import { Segmented } from '../../../../ui/Segmented';
import { TextButton } from '../../../../ui/TextButton';
import { Body, Label } from '../../../../ui/Text';
import { SwipePages } from '../../../../ui/pages/SwipePages';
import { useDialog } from '../../../../ui/dialog/DialogHost';

const WHO: readonly { value: WorkoutMediaAudience; label: string }[] = [
  { value: 'workout', label: 'With the workout' },
  { value: 'only_me', label: 'Only me' },
];

/**
 * One photo or video full screen, its neighbours a swipe away (ADR 0088). The user's own say who sees them and can
 * be deleted; a friend's are only looked at. Opened with what to show, so it is there on the first frame; the user's own then
 * follow the workout they are in.
 */
export default function MediaScreen() {
  const { items, at } = useLocalSearchParams<{ items: string; at: string }>();
  const given = useMemo(() => JSON.parse(items) as MediaItem[], [items]);
  const { engine } = useUserScope();
  // Found once: the one it is read from may be deleted while this is open.
  const [workoutId] = useState(() => String(given.flatMap((g) => (g.own ? engine.read('workout_media', { id: g.id }) : []))[0]?.workout_id ?? ''));
  const now = useWorkoutMedia(engine, workoutId);
  // Gone ones leave; the order they were opened in stays.
  const shown = given.flatMap((g) => (g.own ? (now.find((m) => m.id === g.id) ?? []) : g));
  const [on, setOn] = useState(at);
  useEffect(() => {
    if (!shown.length && router.canGoBack()) router.back();
  }, [shown.length]);
  if (!shown.length) return <Backing />;
  const index = Math.max(0, shown.findIndex((m) => m.id === on));
  return <Viewer key={shown.map((m) => m.id).join()} items={shown} start={index} onShow={setOn} />;
}

function Backing({ children }: { children?: ReactNode }) {
  const t = useTheme();
  return <View style={{ flex: 1, backgroundColor: t.colors.canvas }}>{children}</View>;
}

function Viewer({ items, start, onShow }: { items: readonly MediaItem[]; start: number; onShow: (id: string) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const dialog = useDialog();
  const { engine } = useUserScope();
  const [index, setIndex] = useState(start);
  const m = items[index]!;
  const remove = async () => {
    const what = m.kind === 'video' ? 'video' : 'photo';
    if (await dialog.confirm({ title: `Delete this ${what}?`, message: 'It is gone from your workout and from every post that shows it.', confirmLabel: 'Delete', tone: 'danger' })) {
      onShow((items[index + 1] ?? items[index - 1])?.id ?? '');
      await deleteMedia(engine, m);
    }
  };
  return (
    <Backing>
      <SwipePages
        value={m.id}
        onChange={(id) => {
          setIndex(items.findIndex((x) => x.id === id));
          onShow(id);
        }}
        pages={items.map((item, i) => ({
          key: item.id,
          render: () => (
            <View style={{ flex: 1 }} accessible={item.kind === 'photo'} accessibilityLabel={item.kind === 'photo' ? mediaWords(item) : undefined}>
              {item.kind === 'video' && i === index ? <Video item={item} /> : <MediaImage item={item} sharp fit="contain" style={{ flex: 1 }} />}
            </View>
          ),
        }))}
      />
      <View style={{ position: 'absolute', top: insets.top + t.space.sm, left: t.space.md, right: t.space.md, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }} pointerEvents="box-none">
        <IconAction glyph="close" label="Close" onPress={() => router.back()} />
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          {items.length > 1 ? <Label tone="ink" style={{ fontVariant: ['tabular-nums'] }}>{`${index + 1} of ${items.length}`}</Label> : null}
        </View>
        {m.own ? <IconAction glyph="trash" tone="danger" label={m.kind === 'video' ? 'Delete video' : 'Delete photo'} onPress={() => void remove()} /> : <View style={{ width: 36 }} />}
      </View>
      {m.own ? (
        <View style={{ paddingHorizontal: t.space.md, paddingTop: t.space.sm, paddingBottom: insets.bottom + t.space.md, gap: t.space.sm }}>
          {m.own.state === 'failed' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
              <Body tone="danger" style={{ flex: 1 }}>This phone couldn’t upload it.</Body>
              <TextButton
                label="Try again"
                onPress={() => {
                  mediaQueue(engine).retry(m.id);
                  kickMedia(engine);
                }}
              />
            </View>
          ) : null}
          <Segmented label="Who sees it" options={WHO} value={m.own.audience} onChange={(audience) => quiet(engine, 'set_workout_media_audience', { mediaId: m.id, audience })} />
        </View>
      ) : null}
    </Backing>
  );
}

/** Plays while it is the one shown, over and over, with the phone's own controls. */
function Video({ item }: { item: MediaItem }) {
  const token = useStorageToken();
  const { id, owner } = item;
  // Kept while it plays: its small copy may take the original's place, or move once uploaded. When that ends it, it goes on from there.
  const [from, setFrom] = useState({ at: 0, tries: 0 });
  const ready = token !== null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const source = useMemo(() => mediaSource({ id, owner }, 'video', token), [id, owner, ready, from]);
  const failed = (at: number) => from.tries < 3 && setFrom({ at, tries: from.tries + 1 });
  return source ? <Playing key={from.tries} source={source} at={from.at} onFail={failed} /> : <MediaImage item={item} fit="contain" style={{ flex: 1 }} />;
}

function Playing({ source, at, onFail }: { source: MediaSource; at: number; onFail: (at: number) => void }) {
  const player = useVideoPlayer({ uri: source.uri, headers: source.headers, useCaching: source.uri.startsWith('http') }, (p) => {
    p.loop = true;
    p.currentTime = at;
    p.play();
  });
  useEventListener(player, 'statusChange', ({ status }) => status === 'error' && onFail(player.currentTime));
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />;
}
