import { router, useLocalSearchParams } from 'expo-router';
import { View, useWindowDimensions } from 'react-native';
import { guarded } from '../../../../features/diet/actions';
import { dayTitle } from '../../../../features/diet/days';
import { usePhotos } from '../../../../features/photos/hooks';
import { PhotoGate } from '../../../../features/photos/PhotoGate';
import { PhotoView } from '../../../../features/photos/PhotoView';
import { POSE_LABEL } from '../../../../features/photos/poses';
import { photoFiles, photoQueue, sharePhoto } from '../../../../features/photos/service';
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
 * Delete (after a confirmation: the bytes leave the bucket, so there is no Undo, ADR 0056).
 */
export default function PhotoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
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
  const remove = async () => {
    if (!photo) return;
    const ok = await dialog.confirm({ title: 'Delete this photo?', message: 'It is deleted from this phone and from your private storage. This can’t be undone.', confirmLabel: 'Delete', tone: 'danger' });
    if (!ok) return;
    if (photo.uploading) await photoQueue(engine).cancel(photo.id);
    else {
      const r = await guarded(() => engine.run('delete_body_photo', { photoId: photo.id }));
      if (!r) return;
      await photoFiles(engine.owner).remove(photo.id);
    }
    router.back();
  };
  return (
    <Screen>
      <PageHeader eyebrow="Progress photo" title={photo ? POSE_LABEL[photo.pose as keyof typeof POSE_LABEL] : 'Photo'} sub={photo ? `${dayTitle(photo.day)} · ${photo.at.slice(11, 16)}` : undefined} />
      <PhotoGate>
        {photo ? (
          <View style={{ gap: t.space.lg }}>
            <PhotoView photo={photo} width={w} height={(w * photo.height) / photo.width} />
            {photo.uploading ? <Label>Waiting to upload (sealed).</Label> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
              <GhostButton label="Compare" tone="accent" onPress={() => router.push({ pathname: '/body/compare', params: { pose: photo.pose, after: photo.id } })} />
              <GhostButton label="Share" glyph="share" onPress={() => void share()} />
              <GhostButton label="Delete" tone="danger" glyph="trash" onPress={() => void remove()} />
            </View>
          </View>
        ) : (
          <Body tone="muted">This photo is gone.</Body>
        )}
      </PhotoGate>
    </Screen>
  );
}
