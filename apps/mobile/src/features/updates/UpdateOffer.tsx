import { Linking } from 'react-native';
import { useStore } from 'zustand';
import type { WhatsNewEntry } from '@swole/shared';
import { PrimaryButton } from '../../ui/Button';
import { GroupRow } from '../../ui/FormGroup';
import { notSavedAs } from '../../ui/notice/notSaved';
import { Section } from '../../ui/Section';
import { Body } from '../../ui/Text';
import { updater, useRestart } from './phone';
import type { Offer } from './updater';
import { byDay } from './whatsNew';
import { actionOf, dayText } from './words';

/** The one button for what there is to do: look, restart, or get the new build from its link. */
export function UpdateButton({ offer }: { offer: Offer | null }) {
  const workout = useStore(updater, (s) => s.workout);
  const checking = useStore(updater, (s) => s.checking);
  const restart = useRestart();
  const { label, off } = actionOf(offer, workout);
  const act = () => {
    if (!offer) return void updater.look();
    if (offer.kind === 'restart') return void restart().catch(notSavedAs('restart into an update'));
    if (offer.kind === 'install') void Linking.openURL(offer.release.apk.url).catch(notSavedAs('open the new build'));
  };
  return <PrimaryButton label={label} disabled={off} busy={offer ? offer.kind === 'downloading' : checking} onPress={act} />;
}

/** What each update brought, newest first, a day at a time. */
export function News({ entries }: { entries: readonly WhatsNewEntry[] }) {
  return byDay(entries).map((e) => (
    <Section key={e.id} title={dayText(e.date)}>
      {e.items.map((item) => (
        <GroupRow key={item}>
          <Body>{item}</Body>
        </GroupRow>
      ))}
    </Section>
  ));
}
