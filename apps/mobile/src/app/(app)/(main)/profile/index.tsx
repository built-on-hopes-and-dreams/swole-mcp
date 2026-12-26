import { router } from 'expo-router';
import { View } from 'react-native';
import { useMutationState } from '@tanstack/react-query';
import { signOut } from '../../../../auth/session';
import { profileMutationKey, useMemberSince, useProfile } from '../../../../features/profile/data';
import { AvatarEditor } from '../../../../features/profile/forms';
import { healthStore } from '../../../../features/health/service';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PersonName } from '../../../../ui/Avatar';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';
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
      message: 'Workouts not yet synced stay on this phone and upload when you sign back in.',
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
  // Edit screens navigate back before the save lands (ADR 0003); a failure is reported here.
  const last = useMutationState({ filters: { mutationKey: profileMutationKey }, select: (m) => m.state }).at(-1);

  return (
    <Screen title="Profile">
      <View style={{ alignItems: 'center', gap: t.space.xs, marginBottom: t.space.lg }}>
        <AvatarEditor />
        <PersonName>{profile.displayName}</PersonName>
        <Label>{`@${profile.username} · since ${since}`}</Label>
      </View>
      {last?.status === 'error' ? (
        <Body tone="danger" accessibilityLiveRegion="polite" style={{ marginBottom: t.space.md }}>
          Your last change did not save and was undone. {last.error?.message}
        </Body>
      ) : null}
      <TileGrid
        tiles={[
          { key: 'account', glyph: 'person', title: 'Account', onPress: () => router.push('/profile/account') },
          { key: 'units', glyph: 'ruler', title: 'Units', onPress: () => router.push('/profile/units') },
          { key: 'themes', glyph: 'theme', title: 'Themes', onPress: () => router.push('/profile/themes') },
          { key: 'training', glyph: 'dumbbell', title: 'Training', onPress: () => router.push('/profile/training') },
          { key: 'lifestyle', glyph: 'tab.lifestyle', title: 'Lifestyle', onPress: () => router.push('/profile/lifestyle') },
          ...(store ? [{ key: 'health', glyph: 'heart' as const, title: store.label, onPress: () => router.push('/profile/health') }] : []),
          { key: 'search', glyph: 'search', title: 'Search', onPress: () => router.push('/profile/search') },
          { key: 'privacy', glyph: 'shield', title: 'Privacy', onPress: () => router.push('/social/privacy') },
          { key: 'public', glyph: 'globe', title: 'Public profile', onPress: () => profile.username && router.push({ pathname: '/social/u/[username]', params: { username: profile.username } }) },
          { key: 'agents', glyph: 'agent', title: 'Connected agents', onPress: () => router.push('/profile/agents') },
          { key: 'data', glyph: 'data', title: 'Your data', onPress: () => router.push('/profile/data') },
          { key: 'attributions', glyph: 'book', title: 'Attributions', onPress: () => router.push('/profile/attributions') },
          { key: 'sign-out', glyph: 'exit', title: 'Sign out', tone: 'danger', onPress: () => void confirmSignOut() },
        ]}
      />
    </Screen>
  );
}
