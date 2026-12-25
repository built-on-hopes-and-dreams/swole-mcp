import { router } from 'expo-router';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { useUserScope } from '../../user/UserScope';
import { Card, CardTitle } from '../../ui/Card';
import { Skeleton } from '../../ui/Skeleton';
import { Label } from '../../ui/Text';
import { useLeaderboard } from './data';
import { Standing } from './Standing';

/** This week's board at a glance, first on Network: who leads, and where you stand (S14, ADR 0076). Opens the whole board. */
export function WeekCard() {
  const t = useTheme();
  const { userId } = useUserScope();
  const q = useLeaderboard('sessions');
  return (
    <Card gap="md" hint="Opens this week's board" onPress={() => router.push('/social/leaderboard')}>
      <CardTitle title="This week" aside={<Glyph name="chevron.forward" size={16} color={t.colors.inkMuted} />} />
      {q.data ? <Standing board={q.data} userId={userId} /> : q.isError ? <Label tone="danger">Couldn't load the board</Label> : <Skeleton width="100%" height={t.size.skeleton.form} />}
    </Card>
  );
}
