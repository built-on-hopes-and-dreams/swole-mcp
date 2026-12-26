import { formatSI, metric, setType, type MetricId, type SetTypeId, type NotificationItem, type NotificationsResponse, type RequestsResponse, type Relationship, type ResolvedUnits, type SharedWorkout, type ShareKind, type UserCard, type Workout, type Audience, type GlyphSlot, type ViewAs } from '@swole/shared';
import { unitFor } from '../workout/format';

/** How a person is named on a card: their display name, else their username. */
export const nameOf = (u: Pick<UserCard, 'displayName' | 'username'>) => u.displayName?.trim() || `@${u.username}`;

/** A shared set's values in the viewer's own units (S16): "80 kg × 5". */
export function setLine(values: Partial<Record<MetricId, number>>, metrics: readonly MetricId[], units: ResolvedUnits): string {
  return metrics
    .flatMap((m) => {
      const v = values[m];
      if (v == null) return [];
      const u = unitFor(m, { display: {} }, units);
      return [u == null ? `${v} ${metric(m).label.toLowerCase()}` : formatSI(u, v, true)];
    })
    .join(' × ');
}

/** "Warm-up" before a set's values, nothing for a working set. */
export const setTypePrefix = (type: string) => (type === 'main' ? '' : `${setType(type as SetTypeId).label} · `);

/** What a post shows, in a few words: "Shared a set", "Shared a workout". */
export const SHARE_KIND_LINES: Record<ShareKind, string> = { set: 'Shared a set', exercise: 'Shared an exercise', workout: 'Shared a workout' };

/** The line under a post's owner: what it is and the workout it came from. */
export function postLine(share: { kind: ShareKind } | null, w: Pick<SharedWorkout, 'name'>): string {
  return share ? `${SHARE_KIND_LINES[share.kind]} from ${w.name}` : `Trained ${w.name}`;
}

/** What a post is about: the workout, or for a shared set or exercise the exercise. */
export const postTitle = (share: { kind: ShareKind } | null, w: Pick<SharedWorkout, 'name' | 'exercises'>) => (share && share.kind !== 'workout' ? (w.exercises[0]?.name ?? w.name) : w.name);

/** What follows the owner's name over that title: "shared a set from Push day"; nothing for a workout that was simply done. */
export function postDid(share: { kind: ShareKind } | null, w: Pick<SharedWorkout, 'name'>): string {
  if (!share) return '';
  const did = SHARE_KIND_LINES[share.kind].toLowerCase();
  return share.kind === 'workout' ? did : `${did} from ${w.name}`;
}

/** The one action a profile or search row offers for a relationship. */
export const RELATION_ACTION: Record<Relationship, { label: string; action: 'request' | 'accept' | 'cancel' | 'remove' | null }> = {
  self: { label: '', action: null },
  none: { label: 'Add friend', action: 'request' },
  requested: { label: 'Requested', action: 'cancel' },
  incoming: { label: 'Accept', action: 'accept' },
  friends: { label: 'Friends', action: 'remove' },
};

const NOTIFICATION_ACTION: Record<NotificationItem['kind'], string> = {
  friend_request: 'sent you a friend request',
  friend_accept: 'accepted your friend request',
  cheer: 'cheered your post',
  comment: 'commented on your post',
  friend_record: 'set a new PR',
  tag: 'tagged you in a workout',
  tag_accept: 'accepted your tag',
};

/** What they did, after their name: "cheered your post". */
export const notificationAction = (n: Pick<NotificationItem, 'kind'>) => NOTIFICATION_ACTION[n.kind];

/** What friends did, without the requests: those wait at the top of the page until they are answered. */
export const activityOf = (items: readonly NotificationItem[]) => items.filter((n) => n.kind !== 'friend_request');

/** What waits behind the heart: requests not answered yet, and whatever else is unread. A request opened but not answered still counts. */
export const waitingCount = (notifications: Pick<NotificationsResponse, 'items' | 'unread'> | undefined, requests: Pick<RequestsResponse, 'incoming'> | undefined) =>
  (notifications ? Math.max(0, notifications.unread - notifications.items.filter((n) => !n.read && n.kind === 'friend_request').length) : 0) + (requests?.incoming.length ?? 0);

/** Where tapping a notification goes. */
export function notificationTarget(n: Pick<NotificationItem, 'kind' | 'actor' | 'item'>): { kind: 'profile'; username: string } | { kind: 'item'; key: string } {
  if (n.item && n.kind !== 'friend_accept') return { kind: 'item', key: n.item };
  return { kind: 'profile', username: n.actor.username };
}

/** A count with its noun: "1 cheer", "3 comments". */
export const countOf = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A shared workout's exercises in the shape the app's own totals and muscle sums read (ADR 0045):
 * a done set counts as done when the workout ended. Nothing the owner hid comes back: the
 * values are the shared ones, with no notes, units or rests.
 */
export function sharedPlan(w: Pick<SharedWorkout, 'exercises' | 'startedAt' | 'endedAt'>): Pick<Workout, 'exercises'> {
  const at = w.endedAt ?? w.startedAt;
  return {
    exercises: w.exercises.map((e) => ({
      id: e.id,
      exerciseId: e.exerciseId,
      name: e.name,
      metrics: e.metrics,
      setTypes: [...new Set(e.sets.map((s) => s.type))],
      display: {},
      note: '',
      templateExerciseId: null,
      supersetId: e.supersetId ?? null,
      progression: null,
      sets: e.sets.map((s) => ({ id: s.id, type: s.type, values: s.values, restSec: null, note: '', doneAt: s.done ? at : null, templateSetId: null, turn: s.turn ?? null })),
    })),
  };
}

/** Each audience's mark (ADR 0039, 0045): wherever a workout's or a section's audience shows. */
export const AUDIENCE_GLYPHS: Record<Audience, GlyphSlot> = { everyone: 'globe', friends: 'friends', only_me: 'lock' };

/** An S7 preview's mark: the audience whose view it shows. */
export const VIEW_AS_GLYPHS: Record<ViewAs, GlyphSlot> = { friend: AUDIENCE_GLYPHS.friends, public: AUDIENCE_GLYPHS.everyone };
