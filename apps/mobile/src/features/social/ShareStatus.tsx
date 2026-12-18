import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { AUDIENCE_LABELS, PRIVACY_KINDS, PRIVACY_KIND_LABELS, effectiveAudience, type Audience, type GlyphSlot, type MyPrivacyResponse, type PrivacyKind } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Skeleton } from '../../ui/Skeleton';
import { Body, Kicker, Label } from '../../ui/Text';
import { usePrivacy } from './data';

/** Each audience's mark, the same three the workout's own choice uses (ADR 0039). */
export const AUDIENCE_GLYPHS: Record<Audience, GlyphSlot> = { everyone: 'globe', friends: 'friends', only_me: 'lock' };

/** The account's own mark and words: a private account shows its profile to friends only. */
export function AccountMark({ account }: { account: 'private' | 'public' }) {
  const t = useTheme();
  const glyph: GlyphSlot = account === 'private' ? 'lock' : 'globe';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }} accessibilityLabel={account === 'private' ? 'Private account' : 'Public account'}>
      <Glyph name={glyph} size={14} color={t.colors.inkMuted} />
      <Label>{account === 'private' ? 'Private' : 'Public'}</Label>
    </View>
  );
}

/** Which sections each audience sees, after a private account (or a minor's) holds Everyone to Friends. */
export function sectionsByAudience(d: MyPrivacyResponse): { audience: Audience; kinds: PrivacyKind[] }[] {
  const owner = { account: d.settings.account, minor: d.minor };
  return (['everyone', 'friends', 'only_me'] as const)
    .map((audience) => ({ audience, kinds: PRIVACY_KINDS.filter((k) => effectiveAudience(d.settings.audiences[k], owner) === audience) }))
    .filter((g) => g.kinds.length > 0);
}

/**
 * Your profile's share status (S3, ADR 0045): one line per audience, its mark and name, then the
 * sections it sees as small tags. Reads the privacy settings, so a change there (or by an agent)
 * shows here at once. The whole block opens the privacy settings.
 */
export function ShareStatus() {
  const t = useTheme();
  const q = usePrivacy();
  const d = q.data;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Who sees what. Opens privacy settings."
      onPress={() => router.push('/social/privacy')}
      style={({ pressed }) => ({
        gap: t.space.sm,
        padding: t.space.md,
        borderRadius: t.radius.sm,
        borderWidth: t.effects.stroke,
        borderColor: t.colors.line,
        backgroundColor: pressed ? t.colors.raised : t.colors.surface,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
        <Kicker style={{ flex: 1 }}>Who sees what</Kicker>
        <Glyph name="arrow.forward" size={16} color={t.colors.accent} />
      </View>
      {d === undefined ? (
        q.isError ? (
          <Body tone="danger">Couldn't load your settings. {q.error.message}</Body>
        ) : (
          <View accessibilityLabel="Loading settings" style={{ gap: t.space.sm }}>
            <Skeleton width="70%" height={18} />
            <Skeleton width="55%" height={18} />
          </View>
        )
      ) : (
        sectionsByAudience(d).map((g) => (
          <View
            key={g.audience}
            accessible
            accessibilityLabel={`${AUDIENCE_LABELS[g.audience]}: ${g.kinds.map((k) => PRIVACY_KIND_LABELS[k]).join(', ')}`}
            style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t.space.sm }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs, width: AUDIENCE_COLUMN, paddingTop: TAG_PAD }}>
              <Glyph name={AUDIENCE_GLYPHS[g.audience]} size={16} color={g.audience === 'only_me' ? t.colors.inkMuted : t.colors.accent} />
              <Label tone="ink">{AUDIENCE_LABELS[g.audience]}</Label>
            </View>
            <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: t.space.xs }}>
              {g.kinds.map((k) => (
                <Label
                  key={k}
                  style={{
                    paddingHorizontal: t.space.sm,
                    paddingVertical: TAG_PAD,
                    borderRadius: t.radius.pill,
                    borderWidth: t.effects.stroke,
                    borderColor: t.colors.line,
                    overflow: 'hidden',
                  }}
                >
                  {PRIVACY_KIND_LABELS[k]}
                </Label>
              ))}
            </View>
          </View>
        ))
      )}
    </Pressable>
  );
}

/** Wide enough for "Everyone" beside its mark, so the tags of every line start at one edge. */
const AUDIENCE_COLUMN = 96;
const TAG_PAD = 2;
