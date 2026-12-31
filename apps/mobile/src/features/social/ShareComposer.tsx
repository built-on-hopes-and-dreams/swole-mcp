import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { type CountedSets,
  AUDIENCE_LABELS,
  SOCIAL_LIMITS,
  allows,
  effectiveAudience,
  scopeCopy,
  viewerCopy,
  type PrivacySettings,
  type ResolvedUnits,
  type Share,
  type ShareKind,
  type Workout,
} from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { ChipChoice } from '../../ui/ChipSelect';
import { Field } from '../../ui/Field';
import { ToggleRow } from '../../ui/ToggleRow';
import { Body, Display, Label } from '../../ui/Text';
import { postDid } from './present';
import { PostMedia } from '../media/MediaStrip';
import type { MediaItem } from '../media/hooks';
import { COVER_IN_FEED, PostCover, type PostCatalog } from './FeedCard';
import type { ShareStore } from './shares';
import { failed } from '../../ui/notice/notSaved';
import { dayDate } from '../../lib/dates';

export interface ShareScope {
  kind: ShareKind;
  exerciseInstanceId: string | null;
  setId: string | null;
}

const TITLES: Record<ShareKind, string> = { set: 'Share a set', exercise: 'Share an exercise', workout: 'Share this workout' };

/**
 * The post composer (S1, S8, S13). The preview is the very copy friends get (the shared
 * `viewerCopy` the server also runs), so what the user sees here is what goes out. A sheet: it
 * renders at the app root, so its data comes in as props.
 */
export function ShareComposer({
  workout: w,
  scope,
  settings,
  minor,
  provisional = false,
  ownerName,
  shares,
  units,
  bodyFraction,
  counted,
  catalog,
  media,
  close,
}: {
  workout: Workout;
  scope: ShareScope;
  settings: PrivacySettings;
  minor: boolean;
  /** The privacy settings haven't loaded: the preview uses the defaults. */
  provisional?: boolean;
  ownerName: string;
  shares: ShareStore;
  units: ResolvedUnits;
  bodyFraction: (exerciseId: string) => number;
  counted: CountedSets;
  /** The library the preview's cover reads (from the scope the sheet was opened in). */
  catalog: PostCatalog;
  /** Its photos and videos, those kept to the user left out. */
  media: (scope: ShareScope) => MediaItem[];
  close: (after?: () => void) => void;
}) {
  const t = useTheme();
  const everyoneAllowed = effectiveAudience('everyone', { account: settings.account, minor }) === 'everyone';
  const [audience, setAudience] = useState<Share['audience']>('friends');
  const [caption, setCaption] = useState('');
  const [hideWeights, setHideWeights] = useState(settings.hideWeightsByDefault);
  const [includeNote, setIncludeNote] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const card = useRef<ComponentRef<typeof View>>(null);

  // As a friend sees it: body figures and PRs follow the owner's own settings for friends, and a
  // workout kept to Only me never shows its PRs (the same rule the server reads by).
  const preview = useMemo(() => {
    const copy = viewerCopy(w, {
      includeNote: scope.kind === 'workout' && includeNote,
      hideWeights,
      showBody: allows(settings.audiences.body, 'friend'),
      showRecords: allows(settings.audiences.records, 'friend') && w.audience !== 'only_me',
      bodyFraction,
      counted,
    });
    return scopeCopy(copy, scope);
  }, [w, scope, includeNote, hideWeights, settings, bodyFraction, counted]);

  const shown = useMemo(() => media(scope), [media, scope]);

  const post = async () => {
    try {
      await shares.create({ ...scope, workoutId: w.id, caption: caption.trim(), audience, includeNote: scope.kind === 'workout' && includeNote, hideWeights });
      close();
    } catch (e) {
      setError(failed('sharing', e));
    }
  };

  // S13: the same card as a picture, for other apps. Nothing is posted to friends.
  const shareImage = async () => {
    if (!card.current) return;
    setImageBusy(true);
    try {
      const uri = await captureRef(card, { format: 'png', quality: 1 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: w.name });
      else setError("This phone can't share pictures from Swole");
    } catch {
      setError("Couldn't make the picture");
    } finally {
      setImageBusy(false);
    }
  };

  return (
    <View style={{ gap: t.space.md }}>
      <Display size={24}>{TITLES[scope.kind]}</Display>
      {preview ? (
        <View ref={card} collapsable={false} style={{ backgroundColor: t.colors.surface, padding: t.space.md, gap: t.space.md, borderRadius: t.radius.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Body weight="700" numberOfLines={1}>
                {ownerName}
              </Body>
              <Label numberOfLines={1}>
                {[postDid(scope, w), dayDate(w.startedAt)].join(' · ')}
              </Label>
            </View>
            <Glyph name="brand.mark" size={20} color={t.colors.accent} />
          </View>
          <PostCover workout={preview} share={scope} units={units} catalog={catalog} caption={caption.trim() || undefined} parts={COVER_IN_FEED} />
          <PostMedia items={shown} still />
        </View>
      ) : (
        <Body tone="danger">This part of the workout is no longer there.</Body>
      )}
      <Label>{provisional ? "How friends see it with the default privacy settings (yours haven't loaded yet)" : 'How friends see it'}</Label>

      <ChipChoice
        label="Who sees it"
        hint={everyoneAllowed ? undefined : minor ? 'Accounts under 18 share with friends only.' : 'Make your account public to share with everyone.'}
        options={(everyoneAllowed ? (['friends', 'everyone'] as const) : (['friends'] as const)).map((a) => ({ value: a, label: AUDIENCE_LABELS[a] }))}
        value={audience}
        onChange={setAudience}
      />
      <Field label="Caption" value={caption} onChangeText={setCaption} maxLength={SOCIAL_LIMITS.captionMax} multiline placeholder="Say something about it" />
      <View>
        <ToggleRow label="Hide weights" detail="Friends see sets and reps, not the load." checked={hideWeights} onToggle={() => setHideWeights((v) => !v)} />
        {scope.kind === 'workout' && w.note ? (
          <ToggleRow label="Include the workout note" detail="Set and exercise notes are never shared." checked={includeNote} onToggle={() => setIncludeNote((v) => !v)} />
        ) : null}
      </View>
      {error ? <Body tone="danger">{error}</Body> : null}
      <GhostButton label="Share" tone="accent" solid glyph="share" disabled={!preview} onPress={post} />
      <GhostButton label={imageBusy ? 'Making the picture…' : 'Share as a picture'} disabled={!preview || imageBusy} onPress={() => void shareImage()} />
      <GhostButton label="Cancel" onPress={() => close()} />
    </View>
  );
}
