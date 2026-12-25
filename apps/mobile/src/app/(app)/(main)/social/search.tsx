import { useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { SOCIAL_LIMITS } from '@swole/shared';
import { useSearch } from '../../../../features/social/data';
import { RelationButton } from '../../../../features/social/RelationButton';
import { UserRow, UserRowsSkeleton } from '../../../../features/social/UserRow';
import { useDebounced } from '../../../../lib/useDebounced';
import { useTheme } from '../../../../theme/ThemeProvider';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { SearchField } from '../../../../ui/SearchField';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Body } from '../../../../ui/Text';

/** Find people by username or name (S3). Private accounts show too, unless they turned search off (S6). */
export default function SearchPeople() {
  const t = useTheme();
  const [q, setQ] = useState('');
  const query = useDebounced(q, 250);
  const r = useSearch(query);
  const short = query.trim().length < SOCIAL_LIMITS.searchMinChars;

  return (
    <SocialScreen title="Find people">
      <SearchField value={q} onChangeText={setQ} placeholder="Username or name" accessibilityLabel="Search people" autoFocus />
      <View style={{ marginTop: t.space.md }}>
        {short ? (
          <NavList>
            <NavRow glyph="qr" title="Scan a QR code" onPress={() => router.push('/social/qr')} />
          </NavList>
        ) : r.data === undefined ? (
          r.isError ? <Body tone="danger">Couldn't search. {r.error.message}</Body> : <UserRowsSkeleton />
        ) : r.data.length === 0 ? (
          <Body tone="muted">No one matches “{query.trim()}”</Body>
        ) : (
          <NavList>{r.data.map((u) => <UserRow key={u.id} user={u} right={<RelationButton user={u} compact />} />)}</NavList>
        )}
      </View>
    </SocialScreen>
  );
}
