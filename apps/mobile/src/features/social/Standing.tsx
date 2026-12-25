import { View } from 'react-native';
import { placesOf, type LeaderboardResponse } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Avatar } from '../../ui/Avatar';
import type { MedalRank } from '../../ui/Medal';
import { Podium } from '../../ui/Podium';
import { Body, Figure, Label } from '../../ui/Text';
import { nameOf } from './present';

const workouts = (n: number) => (n === 1 ? 'workout' : 'workouts');

/** Who leads this week's board and where you stand on it: the first three on their steps, and you under them when you are further down. */
export function Standing({ board: { rows, joined }, userId }: { board: LeaderboardResponse; userId: string }) {
  const t = useTheme();
  if (rows.length === 0) return <Body tone="muted">No one on the board yet</Body>;
  // Until someone trains there is no first place to show, only who is in.
  if (rows.every((r) => r.sessions === 0))
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
        <View style={{ flexDirection: 'row', gap: t.space.xs }}>
          {rows.slice(0, 4).map((r) => (
            <Avatar key={r.user.id} uri={r.user.avatarUrl} size={36} />
          ))}
        </View>
        <Body tone="muted" style={{ flex: 1 }}>No workouts yet</Body>
      </View>
    );
  const places = placesOf(rows, 'sessions');
  const named = rows.map((r, i) => ({ ...r, place: places[i]!, name: r.user.id === userId ? 'You' : nameOf(r.user) }));
  const you = named.findIndex((r) => r.user.id === userId);
  const mine = you > 2 ? named[you] : undefined;
  return (
    <>
      <Podium places={named.slice(0, 3).map((r) => ({ key: r.user.id, name: r.name, picture: r.user.avatarUrl, place: r.place as MedalRank, value: String(r.sessions), unit: workouts(r.sessions) }))} />
      {mine ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
          <Figure size={t.type.section} tone="accent">{String(mine.place)}</Figure>
          <Avatar uri={mine.user.avatarUrl} size={28} />
          <Body weight="700" style={{ flex: 1 }}>You</Body>
          <Label>{`${mine.sessions} ${workouts(mine.sessions)}`}</Label>
        </View>
      ) : joined ? null : (
        <Label>You're not on the board</Label>
      )}
    </>
  );
}
