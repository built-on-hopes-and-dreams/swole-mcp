import type { ReactNode } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { UserCard } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Avatar } from '../../ui/Avatar';
import { rowHeight, textPad } from '../../ui/nest';
import { RowLine, usePlace } from '../../ui/FormGroup';
import { Skeleton } from '../../ui/Skeleton';
import { Body, Display, Label } from '../../ui/Text';
import { nameOf } from './present';

/** A person in a list: picture, name, username; tap opens their profile. `right` holds an action. */
export function UserRow({ user, detail, right, lead, focus, onPress }: { user: Pick<UserCard, 'username' | 'displayName' | 'avatarUrl'>; detail?: string; right?: ReactNode; /** Before the picture: a place on a board. */ lead?: ReactNode; /** The person is what the card is about: their name as a heading. */ focus?: boolean; onPress?: () => void }) {
  const t = useTheme();
  const grouped = usePlace() === 'group';
  const open = onPress ?? (() => router.push({ pathname: '/social/u/[username]', params: { username: user.username } }));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md, minHeight: rowHeight(t), paddingVertical: grouped ? textPad(t) - t.space.xs : t.space.sm, paddingHorizontal: grouped ? t.space.md : 0 }}>
      {grouped ? <RowLine /> : null}
      <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`${nameOf(user)}, open profile`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
        {lead}
        <Avatar uri={user.avatarUrl} size={focus ? 48 : 40} />
        <View style={{ flex: 1 }}>
          {focus ? (
            <Display size={t.type.section} numberOfLines={1}>
              {nameOf(user)}
            </Display>
          ) : (
            <Body weight={lead ? '700' : '500'} numberOfLines={1}>
              {nameOf(user)}
            </Body>
          )}
          <Label numberOfLines={1}>{detail ?? `@${user.username}`}</Label>
        </View>
      </Pressable>
      {right}
    </View>
  );
}

/** Stand-in rows while a list loads (ADR 0003). */
export function UserRowsSkeleton({ rows = 3 }: { rows?: number }) {
  const t = useTheme();
  return (
    <View accessibilityLabel="Loading" style={{ gap: t.space.md }}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: t.space.md, alignItems: 'center' }}>
          <Skeleton width={40} height={40} style={{ borderRadius: 20 }} />
          <View style={{ flex: 1, gap: 6 }}>
            <Skeleton width="50%" height={14} />
            <Skeleton width="30%" height={12} />
          </View>
        </View>
      ))}
    </View>
  );
}
