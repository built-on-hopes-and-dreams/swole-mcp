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
import { PageHeader } from '../../../../ui/PageHeader';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { Skeleton } from '../../../../ui/Skeleton';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { Body, Label } from '../../../../ui/Text';
import { Section } from '../../../../ui/Section';
import { TileGrid } from '../../../../ui/TileGrid';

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
        {q.error != null ? (
          <Body tone="danger">Couldn't load your settings. {q.error}</Body>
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
      <PageHeader eyebrow="Network" title="Privacy" about="Who sees what you train. Agents you connect read only your own training: they never see your friends' data, and they can't post or share for you." />
      {save.isError ? <Body tone="danger">Couldn't save: {save.error.message}</Body> : null}

      <View style={{ gap: t.space.lg }}>
        <ChipChoice
          label="Account"
          about={
            d.minor
              ? 'Accounts under 18 are private: only friends see what you share.'
              : 'Private: only friends see what you share. Your name and picture still show in search. Public: anything set to Everyone can be seen by anyone signed in to Swole.'
          }
          options={(d.minor ? (['private'] as const) : (['private', 'public'] as const)).map((a) => ({ value: a, label: a === 'private' ? 'Private' : 'Public' }))}
          value={s.account}
          onChange={(account) => set({ account })}
        />

        <View>
          <ToggleRow label="Show me in search" about="Off: you don't show in search at all. People can still add you from your QR code or an invite link." checked={s.discoverable} onToggle={() => set({ discoverable: !s.discoverable })} />
          <ToggleRow label="Let friends copy my workouts" about="They get the exercises and sets as a template of their own." checked={s.allowCopy} onToggle={() => set({ allowCopy: !s.allowCopy })} />
          <ToggleRow label="Hide weights on new posts" about="You can still change it on each post." checked={s.hideWeightsByDefault} onToggle={() => set({ hideWeightsByDefault: !s.hideWeightsByDefault })} />
          {d.minor ? null : (
            <ToggleRow label="Weekly friends board" about="Your sessions, sets and volume this week, beside your friends'." checked={s.leaderboard} onToggle={() => set({ leaderboard: !s.leaderboard })} />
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
              // What is chosen for a public account waits behind the ⓘ while the account is private.
              about={
                k === 'body'
                  ? 'Also decides whether friends see figures worked out from your weight, like e1RM on pull-ups.'
                  : !publicOk && s.audiences[k] === 'everyone'
                    ? 'Everyone sees it again when your account is public.'
                    : undefined
              }
              // Everyone is offered once the account is public (never for under-18 accounts).
              options={PRIVACY_KIND_AUDIENCES[k].filter((a) => a !== 'everyone' || publicOk).map((a) => ({ value: a, label: AUDIENCE_LABELS[a] }))}
              value={!publicOk && s.audiences[k] === 'everyone' ? 'friends' : s.audiences[k]}
              onChange={(a) => set({ audiences: { [k]: a } })}
            />
          ))}
        </View>

        <Section title="Notifications" about="Pushes to your phone. Everything still shows in Notifications.">
          {SOCIAL_NOTIFICATION_KINDS.map((k) => (
            <ToggleRow key={k} label={SOCIAL_NOTIFICATION_LABELS[k]} checked={s.notify[k]} onToggle={() => set({ notify: { [k]: !s.notify[k] } })} />
          ))}
        </Section>

        <TileGrid
          tiles={[
            { key: 'friends', glyph: 'friends', title: 'Friends', onPress: () => router.push('/social/friends') },
            { key: 'blocked', glyph: 'close', title: 'Blocked', onPress: () => router.push('/social/blocked') },
            { key: 'agents', glyph: 'agent', title: 'Connected agents', onPress: () => router.push('/profile/agents') },
            ...(admin.data ? [{ key: 'reports', glyph: 'shield' as const, title: `Reports (${admin.data.length})`, onPress: () => router.push('/social/admin') }] : []),
          ]}
        />
      </View>
    </SocialScreen>
  );
}
