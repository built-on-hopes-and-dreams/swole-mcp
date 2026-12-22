import { router } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { PrimaryButton } from '../../ui/Button';
import { Skeleton } from '../../ui/Skeleton';
import { Body, Label } from '../../ui/Text';
import { useUserScope } from '../../user/UserScope';
import { useRows } from '../../data/hooks';
import { usePhotoKey } from './hooks';
import { photoKeyStep } from './store';
import { unlockPhotos } from './service';

/** The key the account names, or null. */
export const useAccountPhotoKey = (): string | null => {
  const { engine } = useUserScope();
  const row = useRows(engine, 'photo_keys')[0];
  return row ? String(row.key_id) : null;
};

/**
 * What every photo screen sits behind (lifestyle O-6 (b)): the biometric lock when the user turned it
 * on, then the photo key. A phone with no key sets one up (the recovery phrase screen) when the
 * account has none, else takes the phrase that restores the account's.
 */
export function PhotoGate({ children }: { children: ReactNode }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const key = usePhotoKey();
  const account = useAccountPhotoKey();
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
  const step = photoKeyStep(key?.keyId ?? null, account);
  if (step === 'waiting')
    return (
      <View style={{ gap: t.space.md }}>
        <Body>Your photo key is saved. Photos open once this phone has synced with your account.</Body>
        <PrimaryButton label="Sync now" onPress={() => void engine.sync()} />
      </View>
    );
  if (step !== 'open') {
    const restore = step === 'restore';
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
