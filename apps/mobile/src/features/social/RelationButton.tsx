import { View } from 'react-native';
import type { UserCard } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { TextButton } from '../../ui/TextButton';
import { useDialog } from '../../ui/dialog/DialogHost';
import { Label } from '../../ui/Text';
import { useOnline } from '../../lib/useOnline';
import { useAnswerRequest, useCancelRequest, useRemoveFriend, useSendRequest } from './data';
import { RELATION_ACTION, nameOf } from './present';
import { askForFriendPushes } from './push';

/**
 * The one thing to do with a person, by where you stand with them: add, cancel your request,
 * accept theirs, or unfriend (asked first). After you add or accept someone, the app asks once
 * for notifications, since that is when they start to matter. The new state shows at once
 * (optimistic), but for a request, which says it is on its way until the server has it; offline the button says it needs a connection, since it depends on the other person.
 */
export function RelationButton({ user, compact }: { user: Pick<UserCard, 'id' | 'username' | 'displayName' | 'relationship' | 'requestId'>; compact?: boolean }) {
  const t = useTheme();
  const dialog = useDialog();
  const send = useSendRequest();
  const answer = useAnswerRequest();
  const cancel = useCancelRequest();
  const remove = useRemoveFriend();
  const online = useOnline();
  const { label, action } = RELATION_ACTION[user.relationship];
  if (!action) return null;
  const busy = send.isPending || answer.isPending || cancel.isPending || remove.isPending;

  const press = async () => {
    if (action === 'request') send.mutate({ username: user.username, userId: user.id }, { onSuccess: () => void askForFriendPushes() });
    else if (action === 'accept' && user.requestId) answer.mutate({ id: user.requestId, accept: true, userId: user.id }, { onSuccess: () => void askForFriendPushes() });
    else if (action === 'cancel' && user.requestId) {
      const id = user.requestId;
      if (await dialog.confirm({ title: `Cancel your request to ${nameOf(user)}?`, confirmLabel: 'Cancel request', cancelLabel: 'Keep it' })) cancel.mutate({ id, userId: user.id });
    } else if (action === 'remove') {
      if (await dialog.confirm({ title: `Unfriend ${nameOf(user)}?`, message: "You'll stop seeing each other's friends-only posts. They aren't told.", confirmLabel: 'Unfriend', tone: 'danger' }))
        remove.mutate(user.id);
    }
  };

  return (
    <View style={{ alignItems: compact ? 'flex-end' : 'flex-start', gap: t.space.xs }}>
      <TextButton label={send.isPending ? 'Sending…' : label} tone={action === 'remove' || action === 'cancel' ? 'muted' : 'accent'} glyph={action === 'request' ? 'person.add' : undefined} // A request made a moment ago has no id until the server answers: wait for it, as for busy.
        disabled={busy || !online || ((action === 'cancel' || action === 'accept') && !user.requestId)} onPress={() => void press()} />
      {!online ? <Label>Needs a connection</Label> : null}
    </View>
  );
}
