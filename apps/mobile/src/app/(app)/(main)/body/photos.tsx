import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { PHOTO_POSES } from '@swole/shared';
import { dayTitle } from '../../../../features/diet/days';
import { usePhotos, type Photo } from '../../../../features/photos/hooks';
import { PhotoGate } from '../../../../features/photos/PhotoGate';
import { PhotoView } from '../../../../features/photos/PhotoView';
import { POSE_LABEL } from '../../../../features/photos/poses';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Kicker, Label } from '../../../../ui/Text';

/**
 * Progress photos (lifestyle B-4, 2.10): pose buttons (no swipe: sideways belongs to the tab pager),
 * the camera, the timeline as a grid by day, and Compare. Behind the photo lock and key (PhotoGate);
 * photos live in the app's private files and the private bucket, sealed, never in the gallery or a
 * feed, and no agent sees them.
 */
export default function PhotosScreen() {
  const t = useTheme();
  const [pose, setPose] = useState<string | null>(null);
  const photos = usePhotos(pose);
  const { width } = useWindowDimensions();
  const footer = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
      <PrimaryButton label="Take photos" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/body/camera', params: pose ? { pose } : {} })} />
      <Chip label="Compare" disabled={photos.length < 2} onPress={() => router.push({ pathname: '/body/compare', params: pose ? { pose } : {} })} />
    </View>
  );
  return (
    <Screen footer={footer}>
      <PageHeader eyebrow="Body" title="Progress photos" sub="Only you can see these." />
      <PhotoGate>
        <View style={{ gap: t.space.lg }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Pose">
            <Chip label="All" active={pose === null} onPress={() => setPose(null)} />
            {PHOTO_POSES.map((p) => (
              <Chip key={p} label={POSE_LABEL[p]} active={pose === p} onPress={() => setPose(p)} />
            ))}
          </View>
          {photos.length ? <Timeline photos={photos} width={width - t.space.lg * 2} /> : <Body tone="muted">No photos yet. Front, side and back take under a minute.</Body>}
        </View>
      </PhotoGate>
    </Screen>
  );
}

/** The timeline: one row per day, newest first, its photos as tiles in pose order. */
function Timeline({ photos, width }: { photos: readonly Photo[]; width: number }) {
  const t = useTheme();
  const days = [...new Set(photos.map((p) => p.day))];
  const tileH = t.size.photoTile;
  return (
    <View style={{ gap: t.space.lg }}>
      {days.map((day) => {
        const row = photos.filter((p) => p.day === day).sort((a, b) => PHOTO_POSES.indexOf(a.pose as never) - PHOTO_POSES.indexOf(b.pose as never));
        const tileW = Math.min((width - t.space.sm * 2) / 3, (tileH * 3) / 4);
        return (
          <View key={day} style={{ gap: t.space.sm }}>
            <Kicker tone="muted">{dayTitle(day)}</Kicker>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
              {row.map((p) => (
                <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`${POSE_LABEL[p.pose as keyof typeof POSE_LABEL]} photo, ${dayTitle(day)}`} onPress={() => router.push({ pathname: '/body/photo', params: { id: p.id } })} style={{ gap: t.space.xs }}>
                  <PhotoView photo={p} width={tileW} height={tileH} />
                  <Label>{`${POSE_LABEL[p.pose as keyof typeof POSE_LABEL]}${p.uploading ? ' · uploading' : ''}`}</Label>
                </Pressable>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}
