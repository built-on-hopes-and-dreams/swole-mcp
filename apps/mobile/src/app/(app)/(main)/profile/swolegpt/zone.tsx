import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useSwoleGpt } from '../../../../../features/swolegpt/data';
import { zoneWords } from '../../../../../features/swolegpt/words';
import { deviceTimeZone } from '../../../../../features/routines/form';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { NavRow } from '../../../../../ui/NavRow';
import { PageList } from '../../../../../ui/PageList';
import { Screen } from '../../../../../ui/Screen';
import { SearchField } from '../../../../../ui/SearchField';
import { Radio } from '../../../../../ui/Radio';

const NONE: string[] = [];

/** The time zone they trained in, found by its city. The phone's own comes first. */
export default function ZonePage() {
  const t = useTheme();
  const { zone } = useLocalSearchParams<{ zone: string }>();
  const view = useSwoleGpt().data;
  const [query, setQuery] = useState('');
  const known = view && 'zones' in view ? view.zones : NONE;
  const mine = deviceTimeZone();
  const words = query.trim().toLowerCase();
  const byCity = useMemo(() => known.filter((z) => z !== mine).sort((a, b) => zoneWords(a).localeCompare(zoneWords(b))), [known, mine]);
  const found = [mine, ...byCity].filter((z) => zoneWords(z).toLowerCase().includes(words));
  return (
    <Screen title="Time zone" scroll={false}>
      <SearchField value={query} onChangeText={setQuery} placeholder="City" accessibilityLabel="Search time zones" />
      <PageList
        style={{ marginTop: t.space.md }}
        contentContainerStyle={{ paddingHorizontal: t.space.md }}
        of={words}
        data={found}
        keyExtractor={(z) => z}
        renderItem={({ item: z }) => <NavRow plain="choice" title={zoneWords(z)} end={<Radio on={z === zone} />} onPress={() => router.dismissTo({ pathname: '/profile/swolegpt', params: { zone: z } })} />}
      />
    </Screen>
  );
}
