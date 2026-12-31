import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { CommandInput } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { useLifestyleSettings } from '../../../../features/diet/hooks';
import { ConsentSettings } from '../../../../features/lifestyle/ConsentSettings';
import { photoLockOn, setPhotoLock } from '../../../../features/photos/service';
import { useTheme } from '../../../../theme/ThemeProvider';
import { FormGroup } from '../../../../ui/FormGroup';
import { NavRow } from '../../../../ui/NavRow';
import { Screen } from '../../../../ui/Screen';
import { Section } from '../../../../ui/Section';
import { Skeleton } from '../../../../ui/Skeleton';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Profile > Lifestyle: only what is about privacy or the whole app (ADR 0109): hide numbers (X-6), cycle markers, the photo lock and its
 * recovery phrase, and the health-data consent (DPDP: read the notice, withdraw or agree). Every target, size, schedule and reminder is on
 * the page of what it is about. The photo lock is this phone's own: it lives in secure storage beside the photo key.
 */
export default function LifestyleSettingsScreen() {
  const t = useTheme();
  const { engine } = useUserScope();
  const s = useLifestyleSettings();
  const set = (patch: CommandInput<'update_lifestyle_settings'>) => void quiet(engine, 'update_lifestyle_settings', patch);
  return (
    <Screen title="Lifestyle">
      {!s ? (
        <Skeleton width="100%" height={t.size.skeleton.page} />
      ) : (
        <View style={{ gap: t.space.xl }}>
          <FormGroup>
            <ToggleRow label="Hide numbers" about="Hides calories, body weight and figures that reveal them." checked={s.hideNumbers} onToggle={() => set({ hideNumbers: !s.hideNumbers })} />
            <ToggleRow label="Cycle markers" about="Never shared, never seen by an agent." checked={s.cycleMarkersEnabled} onToggle={() => set({ cycleMarkersEnabled: !s.cycleMarkersEnabled })} />
          </FormGroup>
          <PhotoSettings />
          <ConsentSettings />
        </View>
      )}
    </Screen>
  );
}

/** The photo lock (O-6, this phone) and the recovery phrase. */
function PhotoSettings() {
  const { engine } = useUserScope();
  const [lock, setLock] = useState<boolean | null>(null);
  useEffect(() => void photoLockOn(engine.owner).then(setLock), [engine]);
  return (
    <Section title="Progress photos">
      <ToggleRow
        label="Photo lock"
        checked={!!lock}
        onToggle={() => void setPhotoLock(engine.owner, !lock).then(setLock)}
      />
      <NavRow plain="reading" title="Photo recovery" onPress={() => router.push({ pathname: '/body/photo-key', params: { mode: 'show' } })} />
    </Section>
  );
}
