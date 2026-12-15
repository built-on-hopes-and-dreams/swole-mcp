import { useState } from 'react';
import { View } from 'react-native';
import type { UserCard } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { TextButton } from '../../ui/TextButton';
import { useDialog } from '../../ui/dialog/DialogHost';
import { Label } from '../../ui/Text';
import { askForNotifications } from '../notifications/permission';
import { useAnswerRequest, useCancelRequest, useRemoveFriend, useSendRequest } from './data';
import { RELATION_ACTION, nameOf } from './present';

/**
 * The one thing to do with a person, by where you stand with them: add, cancel your request,
 * accept theirs, or unfriend (asked first). After you add or accept someone, the app asks once
 * for notifications, since that is when they start to matter.
 */
export function RelationButton({ user, compact }: { user: Pick<UserCard, 'id' | 'username' | 'displayName' | 'relationship' | 'requestId'>; compact?: boolean }) {
  const t = useTheme();
  const dialog = useDialog();
  const send = useSendRequest();
  const answer = useAnswerRequest();
  const cancel = useCancelRequest();
  const remove = useRemoveFriend();
  const [error, setError] = useState<string | null>(null);
  const { label, action } = RELATION_ACTION[user.relationship];
  if (!action) return null;
  const busy = send.isPending || answer.isPending || cancel.isPending || remove.isPending;
  const fail = (e: Error) => setError(e.message);

  const press = async () => {
    setError(null);
    if (action === 'request') send.mutate(user.username, { onSuccess: () => void askForNotifications(), onError: fail });
    else if (action === 'accept' && user.requestId) answer.mutate({ id: user.requestId, accept: true }, { onSuccess: () => void askForNotifications(), onError: fail });
    else if (action === 'cancel' && user.requestId) {
      const id = user.requestId;
      if (await dialog.confirm({ title: `Cancel your request to ${nameOf(user)}?`, confirmLabel: 'Cancel request', cancelLabel: 'Keep it' })) cancel.mutate(id, { onError: fail });
    } else if (action === 'remove') {
      if (await dialog.confirm({ title: `Unfriend ${nameOf(user)}?`, message: "You'll stop seeing each other's friends-only posts. They aren't told.", confirmLabel: 'Unfriend', tone: 'danger' }))
        remove.mutate(user.id, { onError: fail });
    }
  };

  return (
    <View style={{ alignItems: compact ? 'flex-end' : 'flex-start', gap: t.space.xs }}>
      <TextButton label={busy ? '…' : label} tone={action === 'remove' || action === 'cancel' ? 'muted' : 'accent'} glyph={action === 'request' ? 'person.add' : undefined} disabled={busy} onPress={() => void press()} />
      {error ? <Label tone="danger">{error}</Label> : null}
    </View>
  );
}
