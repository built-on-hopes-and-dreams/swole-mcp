import { router } from 'expo-router';
import { View } from 'react-native';
import { useState } from 'react';
import { LEADERBOARD_BY, LEADERBOARD_BY_LABELS, UNITS, fromSI, placesOf, type LeaderboardBy } from '@swole/shared';
import { useProfile } from '../../../../features/profile/data';
import { useLeaderboard } from '../../../../features/social/data';
import { UserRow, UserRowsSkeleton } from '../../../../features/social/UserRow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PageNote } from '../../../../ui/PageNote';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { Segmented } from '../../../../ui/Segmented';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Body, Figure, Label } from '../../../../ui/Text';
import { whyFailed } from '../../../../ui/notice/notSaved';
import { dayDate } from '../../../../lib/dates';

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
  const places = d ? placesOf(d.rows, by) : [];
  const load = (kg: number) => Math.round(fromSI(units.load, kg)).toLocaleString('en');
  const unit = UNITS[units.load].symbol;

  return (
    <SocialScreen title="This week">
      <PageNote>{d ? `Since ${dayDate(d.weekStart)}` : undefined}</PageNote>
      <View style={{ marginBottom: t.space.lg }}>
        <Segmented label="Rank by" options={LEADERBOARD_BY.map((v) => ({ value: v, label: LEADERBOARD_BY_LABELS[v] }))} value={by} onChange={setBy} />
      </View>
      {d === undefined ? (
        q.isError ? <Body tone="danger">Couldn't load the board. {whyFailed(q.error)}</Body> : <UserRowsSkeleton rows={4} />
      ) : (
        <View style={{ gap: t.space.md }}>
          {!d.joined ? (
            <NavList>
              <NavRow glyph="shield" title="Join the board" onPress={() => router.push('/social/privacy')} />
            </NavList>
          ) : null}
          {d.rows.length === 0 ? (
            <Body tone="muted">No one on the board yet</Body>
          ) : (
            <NavList>
            {d.rows.map((r, i) => {
              const noun = r.sessions === 1 ? 'workout' : 'workouts';
              return (
                <UserRow
                  key={r.user.id}
                  user={r.user}
                  detail={`${by === 'sessions' ? `${load(r.volumeKg)} ${unit}` : `${r.sessions} ${noun}`} · ${r.sets} sets`}
                  lead={
                    <Figure size={t.type.section} tone={places[i] === 1 ? 'accent' : 'muted'} style={{ minWidth: t.space.lg, textAlign: 'center' }}>
                      {String(places[i])}
                    </Figure>
                  }
                  right={
                    <View style={{ alignItems: 'flex-end' }}>
                      <Figure size={t.type.section}>{by === 'sessions' ? String(r.sessions) : load(r.volumeKg)}</Figure>
                      <Label>{by === 'sessions' ? noun : unit}</Label>
                    </View>
                  }
                />
              );
            })}
            </NavList>
          )}
        </View>
      )}
    </SocialScreen>
  );
}
