import type { LeaderboardBy, ViewAs } from '@swole/shared';

/** The cached social reads (data.ts); their own file so the user scope can refresh them without the API client. */
export const socialKeys = {
  all: ['social'] as const,
  me: ['social', 'me'] as const,
  feed: ['social', 'feed'] as const,
  search: (q: string) => ['social', 'search', q] as const,
  // `as` is the S7 preview of your own profile (null: as yourself).
  profile: (u: string, as: ViewAs | null = null) => ['social', 'profile', u, as] as const,
  items: (u: string, as: ViewAs | null = null) => ['social', 'profile', u, as, 'items'] as const,
  records: (u: string, as: ViewAs | null = null) => ['social', 'profile', u, as, 'records'] as const,
  achievements: (u: string, as: ViewAs | null = null) => ['social', 'profile', u, as, 'achievements'] as const,
  friendsOf: (u: string, as: ViewAs | null = null) => ['social', 'profile', u, as, 'friends'] as const,
  compare: (u: string, ex: string) => ['social', 'profile', u, null, 'compare', ex] as const,
  requests: ['social', 'requests'] as const,
  friends: ['social', 'friends'] as const,
  blocks: ['social', 'blocks'] as const,
  item: (key: string) => ['social', 'item', key] as const,
  comments: (key: string) => ['social', 'item', key, 'comments'] as const,
  cheerers: (key: string) => ['social', 'item', key, 'cheerers'] as const,
  notifications: ['social', 'notifications'] as const,
  leaderboard: (by: LeaderboardBy) => ['social', 'leaderboard', by] as const,
  adminReports: (status: string) => ['social', 'admin', 'reports', status] as const,
};
