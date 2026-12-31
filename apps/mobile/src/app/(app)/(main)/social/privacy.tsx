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
import { LockedField } from '../../../../ui/LockedField';
import { Field } from '../../../../ui/Field';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { Skeleton } from '../../../../ui/Skeleton';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { FormGroup } from '../../../../ui/FormGroup';
import { SelectField } from '../../../../ui/SelectField';
import { Body } from '../../../../ui/Text';
import { Section } from '../../../../ui/Section';
import { TileGrid } from '../../../../ui/TileGrid';
import { whyFailed } from '../../../../ui/notice/notSaved';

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
      <SocialScreen title="Privacy">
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
    <SocialScreen title="Privacy" about="Agents you connect read only your own training. They never see your friends' data, and can't post or share for you.">
      {save.isError ? <Body tone="danger">Couldn't save: {whyFailed(save.error)}</Body> : null}

      <View style={{ gap: t.space.xl }}>
        <FormGroup>
        {d.minor ? (
          <LockedField label="Account" value="Private" why="Accounts under 18 are private: only friends see what you share." />
        ) : (
        <SelectField
          label="Account"
          about="Private: only friends see what you share. Your name and picture still show in search. Public: anything set to Everyone can be seen by anyone signed in to Swole."
          options={(['private', 'public'] as const).map((a) => ({ value: a, label: a === 'private' ? 'Private' : 'Public' }))}
          value={s.account}
          onChange={(account) => set({ account })}
        />
        )}
          <ToggleRow label="Show me in search" about="Off: you don't show in search at all. People can still add you from your QR code or an invite link." checked={s.discoverable} onToggle={() => set({ discoverable: !s.discoverable })} />
          <ToggleRow label="Let friends copy my workouts" checked={s.allowCopy} onToggle={() => set({ allowCopy: !s.allowCopy })} />
          <ToggleRow label="Hide weights on new posts" checked={s.hideWeightsByDefault} onToggle={() => set({ hideWeightsByDefault: !s.hideWeightsByDefault })} />
          {d.minor ? null : (
            <ToggleRow label="Weekly friends board" about="Friends see your sessions, sets and volume this week." checked={s.leaderboard} onToggle={() => set({ leaderboard: !s.leaderboard })} />
          )}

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
        </FormGroup>

        <Section title="Who sees what">
          {PRIVACY_KINDS.map((k) => (
            <SelectField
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
        </Section>

        <Section title="Notifications">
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
