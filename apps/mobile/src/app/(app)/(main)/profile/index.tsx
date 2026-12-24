import { router } from 'expo-router';
import { useMutationState } from '@tanstack/react-query';
import { View } from 'react-native';
import { ageOnDay, deviceDay, formatSI } from '@swole/shared';
import { signOut } from '../../../../auth/session';
import { profileMutationKey, useProfile } from '../../../../features/profile/data';
import { useAgents } from '../../../../features/agents/data';
import { useModel } from '../../../../features/models/registry';
import { AvatarEditor } from '../../../../features/profile/forms';
import { healthStore } from '../../../../features/health/service';
import { useTheme } from '../../../../theme/ThemeProvider';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body } from '../../../../ui/Text';
import { useDialog } from '../../../../ui/dialog/DialogHost';

const SYSTEM_LABEL = { metric: 'Metric', imperial: 'Imperial', custom: 'Custom' } as const;

/**
 * Profile hub: who you are at a glance, one row per section. Each row opens its own edit screen
 * (account / body / units) with its own Save. The picture saves straight from here.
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
  const { me, profile, units } = useProfile();
  const agents = useAgents().data;
  const assistant = useModel('assistant').state.status;
  const searchLine = assistant === 'ready' ? 'Assistant on' : assistant === 'downloading' || assistant === 'waiting' ? 'Assistant downloading' : 'Assistant off';
  // Edit screens navigate back before the save lands (ADR 0003); a failure is reported here.
  const last = useMutationState({ filters: { mutationKey: profileMutationKey }, select: (m) => m.state }).at(-1);

  const body = [
    profile.statureM !== null ? formatSI(units.stature, profile.statureM) : null,
    profile.bodyMassKg !== null ? formatSI(units.body_mass, profile.bodyMassKg) : null,
    profile.birthDate ? `${ageOnDay(profile.birthDate, deviceDay(new Date()))} yrs` : null,
  ].filter(Boolean).join(' · ');

  return (
    <Screen>
      <PageHeader
        lead={<AvatarEditor />}
        eyebrow="Profile"
        title={profile.displayName ?? ''}
        sub={`@${profile.username} · since ${new Date(me.createdAt).getFullYear()}`}
      />
      {last?.status === 'error' ? (
        <Body tone="danger" accessibilityLiveRegion="polite" style={{ marginBottom: t.space.md }}>
          Your last change did not save and was undone. {last.error?.message}
        </Body>
      ) : null}
      <NavList>
        <NavRow label="Account" value={profile.displayName ?? '—'} onPress={() => router.push('/profile/account')} />
        <NavRow label="Body" value={body || '—'} onPress={() => router.push('/profile/body')} />
        <NavRow label="Units" value={SYSTEM_LABEL[profile.units?.system ?? 'metric']} onPress={() => router.push('/profile/units')} />
        <NavRow label="Training" value="Sets that count, timers" onPress={() => router.push('/profile/training')} />
        <NavRow label="Lifestyle" value="Meals, water, targets, hide numbers" onPress={() => router.push('/profile/lifestyle')} />
        {healthStore() ? <NavRow label={healthStore()!.label} value="Scale, watch and apps" onPress={() => router.push('/profile/health')} /> : null}
        <NavRow label="Search" value={searchLine} onPress={() => router.push('/profile/search')} />
        <NavRow label="Privacy and friends" value="Who sees what" onPress={() => router.push('/social/privacy')} />
        <NavRow label="Your public profile" value={profile.username ? `@${profile.username}` : '—'} onPress={() => profile.username && router.push({ pathname: '/social/u/[username]', params: { username: profile.username } })} />
        <NavRow
          label="Connected agents"
          value={agents === undefined ? '—' : agents.length === 0 ? 'None' : agents.map((a) => a.name).join(', ')}
          onPress={() => router.push('/profile/agents')}
        />
        <NavRow label="Your data" value="Export or delete" onPress={() => router.push('/profile/data')} />
        <NavRow label="Attributions" value="Food data and references" onPress={() => router.push('/profile/attributions')} />
      </NavList>
      <View style={{ marginTop: t.space.xl }}>
        <NavList>
          <NavRow label="Sign out" tone="danger" onPress={confirmSignOut} />
        </NavList>
      </View>
    </Screen>
  );
}
