import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import {
  AUDIENCE_LABELS,
  PRIVACY_KINDS,
  PRIVACY_KIND_AUDIENCES,
  PRIVACY_KIND_LABELS,
  SOCIAL_LIMITS,
  SOCIAL_NOTIFICATION_KINDS,
  SOCIAL_NOTIFICATION_LABELS,
  type PrivacyPatch,
} from '@swole/shared';
import { useAdminReports, usePrivacy, useSavePrivacy } from '../../../../features/social/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { ChipChoice } from '../../../../ui/ChipSelect';
import { Field } from '../../../../ui/Field';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { Skeleton } from '../../../../ui/Skeleton';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { Body, Label } from '../../../../ui/Text';

/**
 * Privacy and friends (S5, S6, S8, S9, S14, S15): who sees each part of your training, and what
 * Swole tells you about. Each change saves on its own. Body data never goes beyond friends and
 * your birth date is never shown; accounts under 18 stay private.
 */
export default function Privacy() {
  const t = useTheme();
  const q = usePrivacy();
  const save = useSavePrivacy();
  const admin = useAdminReports('open');
  const d = q.data;
  const [bio, setBio] = useState<string | null>(null);
  useEffect(() => {
    if (d && bio === null) setBio(d.bio);
  }, [d, bio]);

  if (!d)
    return (
      <SocialScreen>
        <PageHeader eyebrow="Network" title="Privacy" />
        {q.isError ? (
          <Body tone="danger">Couldn't load your settings. {q.error.message}</Body>
        ) : (
          <View accessibilityLabel="Loading settings" style={{ gap: t.space.md }}>
            <Skeleton width="60%" height={20} />
            <Skeleton width="90%" height={44} />
            <Skeleton width="90%" height={44} />
          </View>
        )}
      </SocialScreen>
    );

  const s = d.settings;
  const set = (patch: PrivacyPatch) => save.mutate(patch);
  const publicOk = s.account === 'public' && !d.minor;

  return (
    <SocialScreen>
      <PageHeader eyebrow="Network" title="Privacy" sub="Who sees what you train. Each change saves straight away." />
      {save.isError ? <Body tone="danger">Couldn't save: {save.error.message}</Body> : null}

      <View style={{ gap: t.space.lg }}>
        <ChipChoice
          label="Account"
          hint={
            d.minor
              ? 'Accounts under 18 stay private.'
              : s.account === 'private'
                ? 'Private: only friends see what you share. Your name and picture still show in search.'
                : 'Public: anything set to Everyone can be seen by anyone signed in to Swole.'
          }
          options={(d.minor ? (['private'] as const) : (['private', 'public'] as const)).map((a) => ({ value: a, label: a === 'private' ? 'Private' : 'Public' }))}
          value={s.account}
          onChange={(account) => set({ account })}
        />

        <View>
          <ToggleRow label="Show me in search" detail="Off: you don't show in search at all. People can still add you from your QR code or an invite link." checked={s.discoverable} onToggle={() => set({ discoverable: !s.discoverable })} />
          <ToggleRow label="Let friends copy my workouts" detail="They get the exercises and sets as a template of their own." checked={s.allowCopy} onToggle={() => set({ allowCopy: !s.allowCopy })} />
          <ToggleRow label="Hide weights on new posts" detail="You can still change it on each post." checked={s.hideWeightsByDefault} onToggle={() => set({ hideWeightsByDefault: !s.hideWeightsByDefault })} />
          {d.minor ? null : (
            <ToggleRow label="Weekly friends board" detail="Your sessions, sets and volume this week, beside your friends'." checked={s.leaderboard} onToggle={() => set({ leaderboard: !s.leaderboard })} />
          )}
        </View>

        <Field
          label="Bio"
          value={bio ?? ''}
          onChangeText={setBio}
          maxLength={SOCIAL_LIMITS.bioMax}
          multiline
          placeholder="A line about you"
          hint={`${(bio ?? '').length}/${SOCIAL_LIMITS.bioMax}`}
          onBlur={() => bio !== null && bio.trim() !== d.bio && set({ bio: bio.trim() })}
        />

        <View style={{ gap: t.space.md }}>
          <Label>Who sees each part</Label>
          {PRIVACY_KINDS.map((k) => (
            <ChipChoice
              key={k}
              label={PRIVACY_KIND_LABELS[k]}
              hint={
                k === 'body'
                  ? 'Also decides whether friends see figures worked out from your weight, like e1RM on pull-ups.'
                  : !publicOk && PRIVACY_KIND_AUDIENCES[k].includes('everyone')
                    ? s.audiences[k] === 'everyone'
                      ? 'Shows to friends only while your account is private.'
                      : 'Everyone opens up once your account is public.'
                    : undefined
              }
              // Everyone is greyed out while the account is private, and always for under-18 accounts.
              options={PRIVACY_KIND_AUDIENCES[k].map((a) => ({ value: a, label: AUDIENCE_LABELS[a], disabled: a === 'everyone' && !publicOk && s.audiences[k] !== 'everyone' }))}
              value={s.audiences[k]}
              onChange={(a) => set({ audiences: { [k]: a } })}
            />
          ))}
        </View>

        <View>
          <Label>Notifications</Label>
          {SOCIAL_NOTIFICATION_KINDS.map((k) => (
            <ToggleRow key={k} label={SOCIAL_NOTIFICATION_LABELS[k]} checked={s.notify[k]} onToggle={() => set({ notify: { [k]: !s.notify[k] } })} />
          ))}
          <Label style={{ marginTop: t.space.sm }}>These are pushes to your phone. Everything still shows in Notifications.</Label>
        </View>

        <View style={{ gap: t.space.xs }}>
          <Label>Connected agents</Label>
          <Body tone="muted">Agents you connect read only your own training. They never see your friends' data, and they can't post or share for you.</Body>
        </View>

        <NavList>
          <NavRow label="Friends" onPress={() => router.push('/social/friends')} />
          <NavRow label="Connected agents" onPress={() => router.push('/profile/agents')} />
          <NavRow label="Blocked" onPress={() => router.push('/social/blocked')} />
          {admin.data ? <NavRow label="Reports to review" value={String(admin.data.length)} onPress={() => router.push('/social/admin')} /> : null}
        </NavList>
      </View>
    </SocialScreen>
  );
}
