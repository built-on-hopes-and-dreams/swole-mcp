import { useBlocks, useUnblock } from '../../../../features/social/data';
import { UserRow, UserRowsSkeleton } from '../../../../features/social/UserRow';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { TextButton } from '../../../../ui/TextButton';
import { NavList } from '../../../../ui/NavRow';
import { Body } from '../../../../ui/Text';
import { whyFailed } from '../../../../ui/notice/notSaved';

/** People you blocked (S4). Unblocking doesn't make you friends again. */
export default function Blocked() {
  const r = useBlocks();
  const unblock = useUnblock();
  return (
    <SocialScreen title="Blocked people">
      {r.data === undefined ? (
        r.isError ? <Body tone="danger">Couldn't load. {whyFailed(r.error)}</Body> : <UserRowsSkeleton />
      ) : r.data.length === 0 ? (
        <Body tone="muted">No one blocked</Body>
      ) : (
        <NavList>
          {r.data.map((b) => <UserRow key={b.id} user={b} onPress={() => {}} right={<TextButton label="Unblock" disabled={unblock.isPending} onPress={() => unblock.mutate(b.id)} />} />)}
        </NavList>
      )}
    </SocialScreen>
  );
}
