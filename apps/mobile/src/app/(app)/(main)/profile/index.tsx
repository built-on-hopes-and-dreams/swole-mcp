import { router } from 'expo-router';
import { View } from 'react-native';
import { SWOLEGPT_OPEN } from '@swole/shared';
import { signOut } from '../../../../auth/session';
import { useMemberSince, useProfile } from '../../../../features/profile/data';
import { AvatarEditor } from '../../../../features/profile/forms';
import { healthStore } from '../../../../features/health/service';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PersonName } from '../../../../ui/Avatar';
import { Screen } from '../../../../ui/Screen';
import { Label } from '../../../../ui/Text';
import { TileGrid } from '../../../../ui/TileGrid';
import { useDialog } from '../../../../ui/dialog/DialogHost';

/**
 * Profile hub: who you are at a glance, one compact tile per section, an icon and
 * its name (ADR 0073). Each opens its own edit screen with its own Save. The picture saves straight from here.
 */
export default function ProfileHub() {
  const dialog = useDialog();
  const confirmSignOut = async () => {
    const yes = await dialog.confirm({
      title: 'Sign out?',
      message: 'Anything not backed up yet stays on this phone until you sign back in.',
      confirmLabel: 'Sign out',
      cancelLabel: 'Stay signed in',
      tone: 'danger',
    });
    if (yes) signOut();
  };
  const t = useTheme();
  const { profile } = useProfile();
  const since = useMemberSince();
  const store = healthStore();

  return (
    <Screen title="Profile">
      <View style={{ alignItems: 'center', gap: t.space.xs, marginBottom: t.space.lg }}>
        <AvatarEditor />
        <PersonName>{profile.displayName}</PersonName>
        <Label>{`@${profile.username} · since ${since}`}</Label>
      </View>
      <TileGrid
        tiles={[
          { key: 'account', glyph: 'person', title: 'Account', onPress: () => router.push('/profile/account') },
          { key: 'units', glyph: 'ruler', title: 'Units', onPress: () => router.push('/profile/units') },
          { key: 'themes', glyph: 'theme', title: 'Themes', onPress: () => router.push('/profile/themes') },
          { key: 'training', glyph: 'dumbbell', title: 'Training', onPress: () => router.push('/profile/training') },
          { key: 'lifestyle', glyph: 'tab.lifestyle', title: 'Lifestyle', onPress: () => router.push('/profile/lifestyle') },
          ...(store ? [{ key: 'health', glyph: 'heart' as const, title: store.label, onPress: () => router.push('/profile/health') }] : []),
          { key: 'assistant', glyph: 'edit', title: 'Assistant', onPress: () => router.push('/profile/assistant') },
          { key: 'privacy', glyph: 'shield', title: 'Privacy', onPress: () => router.push('/social/privacy') },
          { key: 'public', glyph: 'globe', title: 'Public profile', onPress: () => profile.username && router.push({ pathname: '/social/u/[username]', params: { username: profile.username } }) },
          { key: 'agents', glyph: 'agent', title: 'Connected agents', onPress: () => router.push('/profile/agents') },
          { key: 'data', glyph: 'data', title: 'Your data', onPress: () => router.push('/profile/data') },
          ...(SWOLEGPT_OPEN ? [{ key: 'swolegpt', glyph: 'dumbbell' as const, title: 'SwoleGPT', onPress: () => router.push('/profile/swolegpt') }] : []),
          { key: 'updates', glyph: 'download', title: 'App updates', onPress: () => router.push('/profile/updates') },
          { key: 'attributions', glyph: 'book', title: 'Attributions', onPress: () => router.push('/profile/attributions') },
          { key: 'sign-out', glyph: 'exit', title: 'Sign out', tone: 'danger', onPress: () => void confirmSignOut() },
        ]}
      />
    </Screen>
  );
}
