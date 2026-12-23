import { router, useLocalSearchParams } from 'expo-router';
import { View, useWindowDimensions } from 'react-native';
import { dayTitle } from '../../../../features/diet/days';
import { usePhotos } from '../../../../features/photos/hooks';
import { PhotoGate } from '../../../../features/photos/PhotoGate';
import { PhotoView } from '../../../../features/photos/PhotoView';
import { POSE_LABEL } from '../../../../features/photos/poses';
import { deletePhoto, sharePhoto } from '../../../../features/photos/service';
import { useClock } from '../../../../lib/clock';
import { clockOf } from '../../../../features/lifestyle/time';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../ui/Button';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { notices } from '../../../../ui/notice/notices';
import { useUserScope } from '../../../../user/UserScope';

/**
 * One progress photo (lifestyle B-4): the photo, Compare from it, Share (on purpose, after a
 * confirmation, through the system share sheet; it never goes through Swole's server or a feed) and
 * Delete with Undo (the photo hides at once; it is deleted, bytes and all, once the Undo has gone).
 */
export default function PhotoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const clock = useClock();
  const t = useTheme();
  const { engine } = useUserScope();
  const dialog = useDialog();
  const { width } = useWindowDimensions();
  const photo = usePhotos().find((p) => p.id === id) ?? null;
  const w = width - t.space.lg * 2;
  const share = async () => {
    if (!photo) return;
    const ok = await dialog.confirm({ title: 'Share this photo?', message: 'It leaves Swole as a plain photo to the app you pick. Swole can’t take it back from there.', confirmLabel: 'Share' });
    if (ok && !(await sharePhoto(engine.owner, photo))) notices.show({ key: 'photo:share', group: 'photos', title: "Couldn't share", body: 'This phone can’t open or share that photo right now.' });
  };
  const remove = () => {
    if (!photo) return;
    // Hidden at once and deleted when the Undo has gone (lifestyle principle 10).
    deletePhoto(engine, photo.id, `Deleted the ${POSE_LABEL[photo.pose as keyof typeof POSE_LABEL].toLowerCase()} photo`);
    router.back();
  };
  return (
    <Screen>
      <PageHeader eyebrow="Progress photo" title={photo ? POSE_LABEL[photo.pose as keyof typeof POSE_LABEL] : 'Photo'} sub={photo ? `${dayTitle(photo.day)} · ${clock(clockOf(photo.at))}` : undefined} />
      <PhotoGate>
        {photo ? (
          <View style={{ gap: t.space.lg }}>
            <PhotoView photo={photo} width={w} height={(w * photo.height) / photo.width} />
            {photo.uploading ? <Label>Waiting to upload (sealed).</Label> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
              <GhostButton label="Compare" tone="accent" onPress={() => router.push({ pathname: '/body/compare', params: { pose: photo.pose, after: photo.id } })} />
              <GhostButton label="Share" glyph="share" onPress={() => void share()} />
              <GhostButton label="Delete" tone="danger" glyph="trash" onPress={remove} />
            </View>
          </View>
        ) : (
          <Body tone="muted">This photo is gone.</Body>
        )}
      </PhotoGate>
    </Screen>
  );
}
