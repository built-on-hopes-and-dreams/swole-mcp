import { router } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { PrimaryButton } from '../../ui/Button';
import { Skeleton } from '../../ui/Skeleton';
import { Body, Label } from '../../ui/Text';
import { useUserScope } from '../../user/UserScope';
import { usePhotoKey, usePhotos } from './hooks';
import { unlockPhotos } from './service';

/**
 * What every photo screen sits behind (lifestyle O-6 (b)): the biometric lock when the user turned it
 * on, then the photo key. A phone with no key either sets one up (the recovery phrase screen) or, when
 * the account already has photos, takes the phrase that restores it.
 */
export function PhotoGate({ children }: { children: ReactNode }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const key = usePhotoKey();
  const photos = usePhotos();
  const [open, setOpen] = useState<boolean | null>(null);
  const unlock = useCallback(() => {
    void unlockPhotos(engine.owner).then(setOpen);
  }, [engine]);
  useEffect(unlock, [unlock]);
  if (open === null || key === undefined) return <Skeleton width="100%" height={t.size.photoTile * 2} />;
  if (!open)
    return (
      <View style={{ gap: t.space.md }}>
        <Body>Progress photos are locked.</Body>
        <PrimaryButton label="Unlock" onPress={unlock} />
      </View>
    );
  if (!key) {
    const restore = photos.length > 0;
    return (
      <View style={{ gap: t.space.md }}>
        <Body>{restore ? 'Your photos are sealed with your photo key, which this phone doesn’t have yet.' : 'Photos are sealed on this phone before they upload, so only you can see them. Nobody at Swole can.'}</Body>
        <Label>{restore ? 'Type the 24-word recovery phrase you saved when you set it up.' : 'First you get a 24-word recovery phrase: without it, a new phone can’t open your photos.'}</Label>
        <PrimaryButton label={restore ? 'Enter recovery phrase' : 'Set up'} onPress={() => router.push({ pathname: '/body/photo-key', params: { mode: restore ? 'restore' : 'new' } })} />
      </View>
    );
  }
  return <>{children}</>;
}
