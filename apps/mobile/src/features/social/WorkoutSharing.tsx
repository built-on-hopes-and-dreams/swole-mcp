import { useCallback, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { AUDIENCE_LABELS, DEFAULT_PRIVACY, SOCIAL_LIMITS, effectiveAudience, type Audience, type GlyphSlot, type MyPrivacyResponse, type UserCard, type Workout, type WorkoutAudience } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { useUserScope } from '../../user/UserScope';
import { GhostButton } from '../../ui/Button';
import { ChipSelect } from '../../ui/ChipSelect';
import { ChoiceGroup } from '../../ui/ChoiceGroup';
import { useDialog } from '../../ui/dialog/DialogHost';
import { TextButton } from '../../ui/TextButton';
import { Body, Display, Label } from '../../ui/Text';
import { useProfile } from '../profile/data';
import { useWorkoutActions } from '../workout/hooks';
import { waitLine } from '../live/waitLine';
import { useFriends, usePrivacy } from './data';
import { AUDIENCE_GLYPHS, SHARE_KIND_LINES, nameOf } from './present';
import { usePostCatalog } from './FeedCard';
import { sharedMediaOf } from '../media/hooks';
import { ShareComposer, type ShareScope } from './ShareComposer';
import { useSharesOf } from './shares';
import { failed } from '../../ui/notice/notSaved';

/**
 * Opens the composer for a part of the user's own finished workout. Until the user's privacy
 * settings have loaded (say, offline on a fresh install) it previews with the defaults and says
 * so; the server applies the real settings when friends read it.
 */
const FALLBACK = { settings: DEFAULT_PRIVACY, minor: false } as const;

export function useShareComposer(w: Workout | null | undefined): ((scope: ShareScope) => void) | undefined {
  const dialog = useDialog();
  const { engine, shares, library } = useUserScope();
  const { profile, units } = useProfile();
  const loaded = usePrivacy().data;
  const privacy = loaded ?? FALLBACK;
  const provisional = !loaded;
  const catalog = usePostCatalog();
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
              <ShareComposer workout={w} scope={scope} settings={privacy.settings} minor={privacy.minor} provisional={provisional} ownerName={ownerName} shares={shares} units={units} bodyFraction={bodyFraction} counted={library.counted()} catalog={catalog} media={(part) => sharedMediaOf(engine, w.id, part)} close={close} />
            )),
    [w, privacy, provisional, ownerName, shares, unitsKey, bodyFraction, catalog, dialog], // eslint-disable-line react-hooks/exhaustive-deps
  );
}

/**
 * Who sees one of the user's workouts, who they trained with (S11) and what they posted from it
 * (ADR 0029). On the recap and in history.
 */
export function WorkoutSharing({ workout: w, onShare, waitFor }: { workout: Workout; onShare?: (scope: ShareScope) => void; waitFor: string | null }) {
  const t = useTheme();
  const dialog = useDialog();
  const actions = useWorkoutActions();
  const { shares: store } = useUserScope();
  const friends = useFriends().data;
  const posts = useSharesOf(w.id);
  const privacy = usePrivacy().data;
  const [error, setError] = useState<string | null>(null);

  const byId = new Map<string, UserCard>((friends ?? []).map((f) => [f.id, f]));

  // Read when a change is made, not when its sheet opened: a sheet opened before the agent started
  // must not save over its change either.
  const agentNow = useRef(waitFor);
  agentNow.current = waitFor;
  const set = (patch: Partial<Pick<Workout, 'audience' | 'companions'>>) => {
    if (agentNow.current) {
      setError(waitLine(agentNow.current));
      return;
    }
    try {
      actions.setSharing(w.id, patch);
      setError(null);
    } catch (e) {
      setError(failed('who sees a workout', e));
    }
  };

  // The sheet saves only over the list it opened with: changed meanwhile (the user's other phone),
  // nothing is saved.
  const companionsNow = useRef(w.companions);
  companionsNow.current = w.companions;
  const tag = () => {
    if (!friends) return;
    const opened = w.companions;
    const done = (ids: string[]) => {
      if (companionsNow.current.join() !== opened.join()) setError('Who trained with you changed while you were choosing. Open it again to see it.');
      else set({ companions: ids });
    };
    dialog.sheet((close) => <TagSheet friends={friends} value={opened} onDone={(ids) => close(() => done(ids))} onCancel={() => close()} />);
  };

  return (
    <View style={{ gap: t.space.md }}>
      <Label>Sharing</Label>
      {waitFor ? <Label tone="accent">{waitLine(waitFor)}</Label> : null}
      <AudienceChoice workout={w} privacy={privacy} disabled={!!waitFor} onChange={(audience) => set({ audience })} />
      <View style={{ gap: t.space.xs }}>
        <Body weight="700">Trained with</Body>
        <Label>
          {w.companions.length
            ? w.companions.map((id) => (byId.get(id) ? nameOf(byId.get(id)!) : 'A friend')).join(', ')
            : 'Tag friends who trained with you. It shows on their profile once they accept.'}
        </Label>
        <TextButton label={w.companions.length ? 'Change' : 'Tag friends'} glyph="person.add" disabled={!friends?.length || !!waitFor} onPress={tag} />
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
      {onShare ? <GhostButton label="Share workout" glyph="share" disabled={!!waitFor} onPress={() => onShare({ kind: 'workout', exerciseInstanceId: null, setId: null })} /> : null}
    </View>
  );
}

/** What each audience means, said plainly where a workout is saved (ADR 0039). */
const AUDIENCE_CHOICES: Record<Audience, { glyph: GlyphSlot; detail: string }> = {
  only_me: { glyph: AUDIENCE_GLYPHS.only_me, detail: 'Private. Nobody else can see it.' },
  friends: { glyph: AUDIENCE_GLYPHS.friends, detail: 'Only your friends can see it.' },
  everyone: { glyph: AUDIENCE_GLYPHS.everyone, detail: 'Public. Anyone on Swole can see it.' },
};

/**
 * Who sees one workout, as radio tiles: Only me, Friends, and Everyone where the account may share
 * with everyone. A workout on `default` shows the account's Workouts setting as chosen; picking a tile
 * sets the workout's own audience. In the end-workout sheet and on the recap. `privacy` is the account's settings: sheets
 * render outside the user scope, so it comes in as a prop.
 */
export function AudienceChoice({
  workout: w,
  privacy,
  disabled = false,
  onChange,
}: {
  workout: Workout;
  privacy: MyPrivacyResponse | null | undefined;
  disabled?: boolean;
  onChange: (a: WorkoutAudience) => void;
}) {
  const settings = privacy?.settings;
  const everyone = settings ? effectiveAudience('everyone', { account: settings.account, minor: privacy.minor }) === 'everyone' : false;
  const audiences: Audience[] = ['only_me', 'friends', ...(everyone || w.audience === 'everyone' ? (['everyone'] as const) : [])];
  const fallsBack = settings?.audiences.workouts ?? null;
  const chosen = w.audience === 'default' ? fallsBack : w.audience;
  return (
    <ChoiceGroup<Audience>
      label="Who sees this workout"
      value={chosen}
      choices={audiences.map((a) => ({
        value: a,
        label: AUDIENCE_LABELS[a],
        ...AUDIENCE_CHOICES[a],
      }))}
      disabled={disabled}
      onChange={(a) => a !== chosen && onChange(a)}
    />
  );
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
