import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { guarded } from '../../../../features/diet/actions';
import { keyIdOf, newPhotoKey } from '../../../../features/photos/crypto';
import { usePhotoKey } from '../../../../features/photos/hooks';
import { checkKeySetup, discardUnkeptNaming, nameNewPhotoKey, otherKeyNamed, restorePhotoKey, type KeySetup } from '../../../../features/photos/keySetup';
import { useAccountPhotoKey } from '../../../../features/photos/PhotoGate';
import { keyOfPhrase, phraseOf, PHRASE_WORDS } from '../../../../features/photos/phrase';
import { savePhotoKey, unlockPhotos } from '../../../../features/photos/service';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Field } from '../../../../ui/Field';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Display, Label } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';

/** Words the user types back before a new key is kept, so the phrase was really written down. */
const CHECK_WORDS = 2;

/**
 * The photo key's recovery phrase (lifestyle O-6 (b)). `new`: a key is made, its 24 words are shown,
 * and it is kept only once the user types back two of them. `restore`: the phrase typed in (whole
 * words or their first four letters) gives the key back on a new phone; it must be the key the account
 * names. A key is made only once a pull shows the account naming none (never offline), and a key is
 * kept only once a sync shows the account naming it (features/photos/keySetup.ts); leaving after an
 * offline "I've saved it" takes that naming back (an app killed on the screen can't: it stays queued). `show`: this phone's phrase again, behind the photo lock.
 */
export default function PhotoKeyScreen() {
  const { mode } = useLocalSearchParams<{ mode: 'new' | 'restore' | 'show' }>();
  return (
    <Screen>
      {mode === 'restore' ? <Restore /> : mode === 'show' ? <Show /> : <Create />}
    </Screen>
  );
}

function Words({ words }: { words: readonly string[] }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.space.sm }} accessibilityLabel={`Recovery phrase: ${words.join(' ')}`}>
      {words.map((w, i) => (
        <View key={i} style={{ width: t.size.columns.three, flexDirection: 'row', gap: t.space.xs }}>
          <Label>{`${i + 1}.`}</Label>
          <Body weight="500">{w}</Body>
        </View>
      ))}
    </View>
  );
}

function Create() {
  const t = useTheme();
  const { engine } = useUserScope();
  const key = useMemo(newPhotoKey, []);
  const words = useMemo(() => phraseOf(key), [key]);
  // Two positions to type back, picked once.
  const ask = useMemo(() => {
    const a = new Set<number>();
    const r = newPhotoKey();
    for (let i = 0; a.size < CHECK_WORDS; i++) a.add(r[i]! % PHRASE_WORDS);
    return [...a].sort((x, y) => x - y);
  }, []);
  const [typed, setTyped] = useState<string[]>(ask.map(() => ''));
  const account = useAccountPhotoKey();
  const [setup, setSetup] = useState<KeySetup>({ kind: 'checking' });
  // A naming an offline "I've saved it" queued, its key not kept yet: taken back if the user leaves (the next visit makes another key).
  const naming = useRef<string | null>(null);
  const left = useRef(false);
  const takeBack = useCallback(() => {
    const id = naming.current;
    naming.current = null;
    if (id) void guarded(() => discardUnkeptNaming(engine, id));
  }, [engine]);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      takeBack();
    };
  }, [takeBack]);
  // Pull first, so a key another phone already named is known before a second one is made; offline, no key is made.
  const check = useCallback(() => {
    setSetup({ kind: 'checking' });
    void checkKeySetup(engine, keyIdOf(key)).then((s) => {
      if (s.kind === 'taken') naming.current = null;
      setSetup(s);
    });
  }, [engine, key]);
  useEffect(check, [check]);
  const ok = ask.every((pos, i) => typed[i]!.trim().toLowerCase() === words[pos]);
  const keep = async () => {
    // The account names the key first (refused when it already names another); this phone keeps it once a sync shows that.
    const r = await guarded(() => nameNewPhotoKey(engine, key, (k) => savePhotoKey(engine.owner, k)));
    if (!r) return;
    naming.current = r.kind === 'offline' ? (r.naming ?? naming.current) : null;
    // Left while it ran: nothing on screen to finish it with.
    if (left.current) return takeBack();
    if (r.kind === 'kept') router.back();
    else setSetup(r);
  };
  if (otherKeyNamed(account, keyIdOf(key), setup))
    return (
      <View style={{ gap: t.space.lg }}>
        <PageHeader eyebrow="Progress photos" title="Recovery phrase" />
        <Body>Your account already has a photo key. Type its recovery phrase on this phone to open your photos.</Body>
        <PrimaryButton label="Enter recovery phrase" onPress={() => router.replace({ pathname: '/body/photo-key', params: { mode: 'restore' } })} />
      </View>
    );
  return (
    <View style={{ gap: t.space.lg }}>
      <PageHeader eyebrow="Progress photos" title="Recovery phrase" sub="Write these 24 words down, in order, and keep them somewhere safe." />
      <Words words={words} />
      <Label>Anyone with these words can open your photos; without them, a new phone can’t. Swole doesn’t keep a copy.</Label>
      {ask.map((pos, i) => (
        <Field key={pos} label={`Word ${pos + 1}`} value={typed[i]} onChangeText={(v) => setTyped(typed.map((x, j) => (j === i ? v : x)))} autoCapitalize="none" autoCorrect={false} />
      ))}
      {setup.kind === 'offline' && <Body tone="muted">{setup.reason}</Body>}
      {setup.kind === 'offline' ? (
        <PrimaryButton label="Try again" onPress={check} />
      ) : (
        <PrimaryButton label="I’ve saved it" disabled={!ok || setup.kind !== 'ready'} onPress={() => void keep()} />
      )}
    </View>
  );
}

function Restore() {
  const t = useTheme();
  const { engine } = useUserScope();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const restore = async () => {
    const r = keyOfPhrase(text);
    if (!r.ok) return setError(r.reason);
    // Kept once a sync shows the account naming this key.
    const kept = await guarded(() => restorePhotoKey(engine, r.key, (k) => savePhotoKey(engine.owner, k)));
    if (!kept) return;
    if (kept.kind === 'offline') return setError(kept.reason);
    if (kept.kind === 'other') return setError('That phrase is a real one, but it isn’t the key your photos were sealed with.');
    router.back();
  };
  return (
    <View style={{ gap: t.space.lg }}>
      <PageHeader eyebrow="Progress photos" title="Recovery phrase" sub="Type your 24 words, in order. The first four letters of each are enough." />
      <Field label="Recovery phrase" value={text} onChangeText={(v) => (setText(v), setError(null))} multiline autoCapitalize="none" autoCorrect={false} error={error} />
      <PrimaryButton label="Open my photos" disabled={!text.trim()} onPress={() => void restore()} />
    </View>
  );
}

function Show() {
  const t = useTheme();
  const { engine } = useUserScope();
  const key = usePhotoKey();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: t.space.lg }}>
      <PageHeader eyebrow="Progress photos" title="Recovery phrase" />
      {!key ? (
        <Body tone="muted">This phone has no photo key yet.</Body>
      ) : open ? (
        <>
          <Words words={phraseOf(key.key)} />
          <Display size={t.type.detail}>{`Key ${key.keyId}`}</Display>
        </>
      ) : (
        <PrimaryButton label="Show the phrase" onPress={() => void unlockPhotos(engine.owner).then(setOpen)} />
      )}
    </View>
  );
}
