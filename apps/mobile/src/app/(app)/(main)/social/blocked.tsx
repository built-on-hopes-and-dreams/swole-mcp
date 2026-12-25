import { useBlocks, useUnblock } from '../../../../features/social/data';
import { UserRow, UserRowsSkeleton } from '../../../../features/social/UserRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { TextButton } from '../../../../ui/TextButton';
import { Body } from '../../../../ui/Text';

/** People you blocked (S4). Unblocking doesn't make you friends again. */
export default function Blocked() {
  const r = useBlocks();
  const unblock = useUnblock();
  return (
    <SocialScreen>
      <PageHeader eyebrow="Privacy" title="Blocked" about="Blocked people can't find you, see anything of yours or send you requests." />
      {r.data === undefined ? (
        r.isError ? <Body tone="danger">Couldn't load. {r.error.message}</Body> : <UserRowsSkeleton />
      ) : r.data.length === 0 ? (
        <Body tone="muted">You haven't blocked anyone.</Body>
      ) : (
        r.data.map((b) => <UserRow key={b.id} user={b} onPress={() => {}} right={<TextButton label="Unblock" disabled={unblock.isPending} onPress={() => unblock.mutate(b.id)} />} />)
      )}
    </SocialScreen>
  );
}
