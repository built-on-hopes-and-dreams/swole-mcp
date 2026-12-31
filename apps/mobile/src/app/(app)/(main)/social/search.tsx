import { useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { SOCIAL_LIMITS } from '@swole/shared';
import { useFriends, useSearch } from '../../../../features/social/data';
import { RelationButton } from '../../../../features/social/RelationButton';
import { UserRow, UserRowsSkeleton } from '../../../../features/social/UserRow';
import { useDebounced } from '../../../../lib/useDebounced';
import { useTheme } from '../../../../theme/ThemeProvider';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { SearchField } from '../../../../ui/SearchField';
import { Section } from '../../../../ui/Section';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Body } from '../../../../ui/Text';
import { whyFailed } from '../../../../ui/notice/notSaved';

/** Find people by username or name (S3); until you type, your friends. Private accounts show too, unless they turned search off (S6). */
export default function SearchPeople() {
  const t = useTheme();
  const [q, setQ] = useState('');
  const query = useDebounced(q, 250);
  const r = useSearch(query);
  const friends = useFriends();
  const short = query.trim().length < SOCIAL_LIMITS.searchMinChars;

  return (
    <SocialScreen title="Find people">
      <SearchField value={q} onChangeText={setQ} placeholder="Username or name" accessibilityLabel="Search people" autoFocus />
      <View style={{ marginTop: t.space.md }}>
        {short ? (
          <View style={{ gap: t.space.lg }}>
            <NavList>
              <NavRow glyph="qr" title="Scan a QR code" onPress={() => router.push('/social/qr')} />
            </NavList>
            {friends.data === undefined ? (
              friends.isError ? <Body tone="danger">Couldn't load your friends. {whyFailed(friends.error)}</Body> : <UserRowsSkeleton />
            ) : friends.data.length ? (
              <Section title="Your friends">
                {friends.data.map((f) => (
                  <UserRow key={f.id} user={f} />
                ))}
              </Section>
            ) : null}
          </View>
        ) : r.data === undefined ? (
          r.isError ? <Body tone="danger">Couldn't search. {whyFailed(r.error)}</Body> : <UserRowsSkeleton />
        ) : r.data.length === 0 ? (
          <Body tone="muted">No one matches “{query.trim()}”</Body>
        ) : (
          <NavList>{r.data.map((u) => <UserRow key={u.id} user={u} right={<RelationButton user={u} compact />} />)}</NavList>
        )}
      </View>
    </SocialScreen>
  );
}
