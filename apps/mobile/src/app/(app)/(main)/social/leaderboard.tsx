import { router } from 'expo-router';
import { View } from 'react-native';
import { useState } from 'react';
import { LEADERBOARD_BY, LEADERBOARD_BY_LABELS, UNITS, fromSI, type LeaderboardBy } from '@swole/shared';
import { useProfile } from '../../../../features/profile/data';
import { useLeaderboard } from '../../../../features/social/data';
import { UserRow, UserRowsSkeleton } from '../../../../features/social/UserRow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PageHeader } from '../../../../ui/PageHeader';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { ChipChoice } from '../../../../ui/ChipSelect';
import { TextButton } from '../../../../ui/TextButton';
import { Body, Label } from '../../../../ui/Text';

/**
 * This week among friends who joined (S14), ranked by sessions or by volume, as you choose. Only
 * people who turned it on are on it; volume is logged weight × reps, never body weight.
 */
export default function Leaderboard() {
  const t = useTheme();
  const { units } = useProfile();
  const [by, setBy] = useState<LeaderboardBy>('sessions');
  const q = useLeaderboard(by);
  const d = q.data;
  const vol = (kg: number) => `${Math.round(fromSI(units.load, kg)).toLocaleString('en')} ${UNITS[units.load].symbol}`;

  return (
    <SocialScreen>
      <PageHeader eyebrow="Network" title="This week" sub={d ? `Since ${new Date(d.weekStart).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'short' })}` : undefined} />
      <ChipChoice label="Rank by" options={LEADERBOARD_BY.map((v) => ({ value: v, label: LEADERBOARD_BY_LABELS[v] }))} value={by} onChange={setBy} />
      {d === undefined ? (
        q.isError ? <Body tone="danger">Couldn't load the board. {q.error.message}</Body> : <UserRowsSkeleton rows={4} />
      ) : (
        <View style={{ gap: t.space.md }}>
          {!d.joined ? (
            <View style={{ gap: t.space.xs }}>
              <Body tone="muted">You're not on the board. Join to see yourself beside your friends.</Body>
              <TextButton label="Join in Privacy" glyph="arrow.forward" onPress={() => router.push('/social/privacy')} />
            </View>
          ) : null}
          {d.rows.length === 0 ? (
            <Body tone="muted">No friends on the board yet this week.</Body>
          ) : (
            d.rows.map((r, i) => (
              <UserRow key={r.user.id} user={r.user} detail={`${i + 1}. ${r.sessions} ${r.sessions === 1 ? 'workout' : 'workouts'} · ${r.sets} sets · ${vol(r.volumeKg)}`} />
            ))
          )}
          <Label>Only friends who turned on the weekly board show here.</Label>
        </View>
      )}
    </SocialScreen>
  );
}
