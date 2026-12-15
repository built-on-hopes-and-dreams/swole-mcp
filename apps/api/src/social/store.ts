import { SOCIAL_LIMITS, type AdminReport, type PrivacySettings, type ReportRequest } from '@swole/shared';
import { supabaseAdmin } from '../supabase.js';

/**
 * Friends, privacy and sharing persistence (ADR 0029). Every read of another person's data goes
 * through a security-definer SQL function that takes the viewer's id and applies the one access
 * rule (social_allows); only the server key may call them, and the API names the viewer from a
 * verified first-party token. Injected into the routes so tests run without a database.
 */
export interface SocialStore {
  /** Calls one of the public.social_* functions with named arguments; null when it returns null. */
  call<T>(fn: SocialFn, args: Record<string, unknown>): Promise<T | null>;
  saveSettings(userId: string, settings: PrivacySettings, bio: string | undefined): Promise<void>;
  report(reporterId: string, r: ReportRequest): Promise<void>;
  adminReports(status: AdminReport['status']): Promise<RawReport[]>;
  setReportStatus(id: string, status: AdminReport['status']): Promise<boolean>;
  markRead(userId: string, ids: string[] | null): Promise<void>;
  savePushToken(userId: string, token: string, platform: 'android' | 'ios'): Promise<void>;
  dropPushTokens(tokens: string[]): Promise<void>;
  /** The phone signed this user out: stop sending it their pushes. */
  dropPushToken(userId: string, token: string): Promise<void>;
  bio(userId: string): Promise<string>;
  isMinor(userId: string): Promise<boolean>;
  /** Avatar path or provider picture → URL (profile store's rule). */
  avatarUrl(path: string): string;
}

export type SocialFn =
  | 'social_settings_of'
  | 'social_search'
  | 'social_profile'
  | 'social_relationship'
  | 'social_card'
  | 'social_request'
  | 'social_answer_request'
  | 'social_cancel_request'
  | 'social_remove_friend'
  | 'social_mute'
  | 'social_block'
  | 'social_unblock'
  | 'social_lists'
  | 'social_friends_of'
  | 'social_items'
  | 'social_item'
  | 'social_record_workouts'
  | 'social_stat_workouts'
  | 'social_leaderboard'
  | 'social_copy_source'
  | 'social_body_fractions'
  | 'social_view_flags'
  | 'social_cheer'
  | 'social_cheerers'
  | 'social_remove_cheer'
  | 'social_comments'
  | 'social_comment'
  | 'social_delete_comment'
  | 'social_after_workout'
  | 'social_answer_tag'
  | 'social_notifications_of'
  | 'social_claim_pushes';

export interface RawReport {
  id: string;
  reporter_id: string | null;
  target_id: string;
  item_kind: 'share' | 'workout' | null;
  item_owner: string | null;
  item_id: string | null;
  comment_id: string | null;
  comment: string | null;
  reason: AdminReport['reason'];
  note: string;
  status: AdminReport['status'];
  created_at: string;
}

const check = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
  if (error) throw new Error(error.message);
  return data;
};

export const supabaseSocialStore = (avatarUrl: (path: string) => string): SocialStore => ({
  async call<T>(fn: SocialFn, args: Record<string, unknown>) {
    return (check(await supabaseAdmin().rpc(fn, args)) ?? null) as T | null;
  },
  async saveSettings(userId, settings, bio) {
    const row: Record<string, unknown> = { user_id: userId, settings, updated_at: new Date().toISOString() };
    if (bio !== undefined) row.bio = bio;
    check(await supabaseAdmin().from('social_settings').upsert(row, { onConflict: 'user_id' }));
  },
  async report(reporterId, r) {
    check(
      await supabaseAdmin().from('reports').insert({
        reporter_id: reporterId,
        target_id: r.userId,
        item_kind: r.item?.kind ?? null,
        item_owner: r.item?.ownerId ?? null,
        item_id: r.item?.id ?? null,
        comment_id: r.commentId,
        reason: r.reason,
        note: r.note,
      }),
    );
  },
  async adminReports(status) {
    const rows = check(
      await supabaseAdmin()
        .from('reports')
        .select('id, reporter_id, target_id, item_kind, item_owner, item_id, comment_id, reason, note, status, created_at, comments(body)')
        .eq('status', status)
        .order('created_at', { ascending: false })
        .limit(SOCIAL_LIMITS.adminReportsPage),
    ) as unknown as (Omit<RawReport, 'comment'> & { comments: { body: string } | { body: string }[] | null })[];
    return rows.map(({ comments, ...r }) => ({ ...r, comment: (Array.isArray(comments) ? comments[0]?.body : comments?.body) ?? null }));
  },
  async setReportStatus(id, status) {
    const rows = check(await supabaseAdmin().from('reports').update({ status, reviewed_at: new Date().toISOString() }).eq('id', id).select('id'));
    return (rows ?? []).length > 0;
  },
  async markRead(userId, ids) {
    let q = supabaseAdmin().from('social_notifications').update({ read_at: new Date().toISOString() }).eq('recipient_id', userId).is('read_at', null);
    if (ids) q = q.in('id', ids);
    check(await q);
  },
  async savePushToken(userId, token, platform) {
    check(await supabaseAdmin().from('push_tokens').upsert({ token, user_id: userId, platform, updated_at: new Date().toISOString() }, { onConflict: 'token' }));
  },
  async dropPushToken(userId, token) {
    check(await supabaseAdmin().from('push_tokens').delete().eq('user_id', userId).eq('token', token));
  },
  async dropPushTokens(tokens) {
    if (tokens.length) check(await supabaseAdmin().from('push_tokens').delete().in('token', tokens));
  },
  async bio(userId) {
    const row = check(await supabaseAdmin().from('social_settings').select('bio').eq('user_id', userId).maybeSingle()) as { bio: string } | null;
    return row?.bio ?? '';
  },
  async isMinor(userId) {
    return (check(await supabaseAdmin().rpc('social_is_minor', { uid: userId })) as boolean) ?? true;
  },
  avatarUrl,
});
