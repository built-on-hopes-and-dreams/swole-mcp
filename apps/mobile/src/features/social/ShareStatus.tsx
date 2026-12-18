import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { AUDIENCE_LABELS, PRIVACY_KINDS, PRIVACY_KIND_LABELS, effectiveAudience, type Audience, type GlyphSlot, type MyPrivacyResponse, type PrivacyKind } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Skeleton } from '../../ui/Skeleton';
import { Body, Kicker, Label } from '../../ui/Text';
import { usePrivacy } from './data';
import { AUDIENCE_GLYPHS } from './present';

/** The account's own mark and words: a private account shows its profile to friends only. */
export function AccountMark({ account }: { account: 'private' | 'public' }) {
  const t = useTheme();
  const glyph: GlyphSlot = account === 'private' ? AUDIENCE_GLYPHS.only_me : AUDIENCE_GLYPHS.everyone;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }} accessibilityLabel={account === 'private' ? 'Private account' : 'Public account'}>
      <Glyph name={glyph} size={t.type.kickerGlyph} color={t.colors.inkMuted} />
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
        <Glyph name="arrow.forward" size={t.type.kickerGlyph} color={t.colors.accent} />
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
            style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space.xs }}
          >
            {/* The audience leads its line and its sections wrap after it, at any text size. */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs, marginRight: t.space.xs }}>
              <Glyph name={AUDIENCE_GLYPHS[g.audience]} size={t.type.kickerGlyph} color={g.audience === 'only_me' ? t.colors.inkMuted : t.colors.accent} />
              <Label tone="ink">{AUDIENCE_LABELS[g.audience]}</Label>
            </View>
            {g.kinds.map((k) => (
              <Label
                key={k}
                style={{
                  paddingHorizontal: t.space.sm,
                  paddingVertical: t.space.xs / 2,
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
        ))
      )}
    </Pressable>
  );
}
