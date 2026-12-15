import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { AUDIENCE_LABELS, DEFAULT_PRIVACY, SOCIAL_LIMITS, WORKOUT_AUDIENCE_LABELS, effectiveAudience, type UserCard, type Workout, type WorkoutAudience } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { useUserScope } from '../../user/UserScope';
import { GhostButton } from '../../ui/Button';
import { ChipChoice, ChipSelect } from '../../ui/ChipSelect';
import { useDialog } from '../../ui/dialog/DialogHost';
import { TextButton } from '../../ui/TextButton';
import { Body, Display, Label } from '../../ui/Text';
import { useProfile } from '../profile/data';
import { useWorkoutActions } from '../workout/hooks';
import { useFriends, usePrivacy } from './data';
import { SHARE_KIND_LINES, nameOf } from './present';
import { ShareComposer, type ShareScope } from './ShareComposer';
import { useSharesOf } from './shares';

/**
 * Opens the composer for a part of the user's own finished workout. Until the user's privacy
 * settings have loaded (say, offline on a fresh install) it previews with the defaults and says
 * so; the server applies the real settings when friends read it.
 */
const FALLBACK = { settings: DEFAULT_PRIVACY, minor: false } as const;

export function useShareComposer(w: Workout | null | undefined): ((scope: ShareScope) => void) | undefined {
  const dialog = useDialog();
  const { shares, library } = useUserScope();
  const { profile, units } = useProfile();
  const loaded = usePrivacy().data;
  const privacy = loaded ?? FALLBACK;
  const provisional = !loaded;
  const bodyFraction = useCallback((id: string) => library.get(id)?.bodyFraction ?? 0, [library]);
  const ownerName = profile.displayName?.trim() || `@${profile.username ?? ''}`;
  const unitsKey = JSON.stringify(units);
  // Stable while nothing it shows changes, so the cards that take it don't redraw.
  return useMemo(
    () =>
      !w || !w.endedAt
        ? undefined
        : (scope: ShareScope) =>
            dialog.sheet((close) => (
              <ShareComposer workout={w} scope={scope} settings={privacy.settings} minor={privacy.minor} provisional={provisional} ownerName={ownerName} shares={shares} units={units} bodyFraction={bodyFraction} close={close} />
            )),
    [w, privacy, provisional, ownerName, shares, unitsKey, bodyFraction, dialog], // eslint-disable-line react-hooks/exhaustive-deps
  );
}

/**
 * Who sees one of the user's workouts, who they trained with (S11) and what they posted from it
 * (ADR 0029). On the recap and in history.
 */
export function WorkoutSharing({ workout: w, onShare }: { workout: Workout; onShare?: (scope: ShareScope) => void }) {
  const t = useTheme();
  const dialog = useDialog();
  const actions = useWorkoutActions();
  const { shares: store } = useUserScope();
  const friends = useFriends().data;
  const posts = useSharesOf(w.id);
  const [error, setError] = useState<string | null>(null);

  const byId = new Map<string, UserCard>((friends ?? []).map((f) => [f.id, f]));

  const set = (patch: Partial<Pick<Workout, 'audience' | 'companions'>>) => {
    try {
      actions.setSharing(w.id, patch);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that");
    }
  };

  const tag = () => {
    if (!friends) return;
    dialog.sheet((close) => <TagSheet friends={friends} value={w.companions} onDone={(ids) => close(() => set({ companions: ids }))} onCancel={() => close()} />);
  };

  return (
    <View style={{ gap: t.space.md }}>
      <Label>Sharing</Label>
      <AudienceChoice workout={w} onChange={(audience) => set({ audience })} />
      <View style={{ gap: t.space.xs }}>
        <Body weight="700">Trained with</Body>
        <Label>
          {w.companions.length
            ? w.companions.map((id) => (byId.get(id) ? nameOf(byId.get(id)!) : 'A friend')).join(', ')
            : 'Tag friends who trained with you. It shows on their profile once they accept.'}
        </Label>
        <TextButton label={w.companions.length ? 'Change' : 'Tag friends'} glyph="person.add" disabled={!friends?.length} onPress={tag} />
        {friends && !friends.length ? <Label>Add friends to tag them.</Label> : null}
      </View>
      {posts.length ? (
        <View style={{ gap: t.space.xs }}>
          <Body weight="700">Your posts from it</Body>
          {posts.map((p) => (
            <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
              <Label style={{ flex: 1 }} numberOfLines={1}>
                {SHARE_KIND_LINES[p.kind]} · {AUDIENCE_LABELS[p.audience]}
                {p.caption ? ` · ${p.caption}` : ''}
              </Label>
              <TextButton label="Unshare" tone="muted" onPress={() => store.remove(p.id)} />
            </View>
          ))}
        </View>
      ) : null}
      {error ? <Body tone="danger">{error}</Body> : null}
      {onShare ? <GhostButton label="Share workout" glyph="share" onPress={() => onShare({ kind: 'workout', exerciseInstanceId: null, setId: null })} /> : null}
    </View>
  );
}

/**
 * Who sees one workout: Default (the account's setting, named), Only me, Friends, and Everyone
 * where the account may share with everyone. In the live workout's editor and on the recap.
 */
export function AudienceChoice({ workout: w, onChange }: { workout: Workout; onChange: (a: WorkoutAudience) => void }) {
  const privacy = usePrivacy().data;
  const settings = privacy?.settings;
  const everyone = settings ? effectiveAudience('everyone', { account: settings.account, minor: privacy.minor }) === 'everyone' : false;
  const audiences: WorkoutAudience[] = ['default', 'only_me', 'friends', ...(everyone || w.audience === 'everyone' ? (['everyone'] as const) : [])];
  const label = (a: WorkoutAudience) => (a === 'default' && settings ? `Default (${AUDIENCE_LABELS[settings.audiences.workouts]})` : WORKOUT_AUDIENCE_LABELS[a]);
  return <ChipChoice label="Who sees this workout" options={audiences.map((a) => ({ value: a, label: label(a) }))} value={w.audience} onChange={onChange} />;
}

function TagSheet({ friends, value, onDone, onCancel }: { friends: readonly UserCard[]; value: readonly string[]; onDone: (ids: string[]) => void; onCancel: () => void }) {
  const t = useTheme();
  const [ids, setIds] = useState<string[]>([...value]);
  return (
    <View style={{ gap: t.space.md }}>
      <Display size={24}>Trained with</Display>
      <ChipSelect
        label="Friends"
        hint={`Up to ${SOCIAL_LIMITS.companionsMax}. Each one is asked before it shows on their profile.`}
        error={ids.length > SOCIAL_LIMITS.companionsMax ? `Pick up to ${SOCIAL_LIMITS.companionsMax}` : null}
        options={friends.map((f) => ({ value: f.id, label: nameOf(f) }))}
        value={ids}
        onChange={setIds}
      />
      <GhostButton label="Save" tone="accent" solid disabled={ids.length > SOCIAL_LIMITS.companionsMax} onPress={() => onDone(ids)} />
      <GhostButton label="Cancel" onPress={onCancel} />
    </View>
  );
}
