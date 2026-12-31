import { useStore } from 'zustand';
import type { WhatsNewEntry } from '@swole/shared';
import { PrimaryButton } from '../../ui/Button';
import { GroupRow } from '../../ui/FormGroup';
import { notSavedAs } from '../../ui/notice/notSaved';
import { ProgressBar } from '../../ui/ProgressBar';
import { Section } from '../../ui/Section';
import { Body } from '../../ui/Text';
import { installer } from './phoneInstaller';
import { updater, useRestart } from './phone';
import type { Offer } from './updater';
import { byDay } from './whatsNew';
import { actionOf } from './words';
import { yearDate } from '../../lib/dates';

/** The one button for what there is to do: look, restart, or install the new build. */
export function UpdateButton({ offer }: { offer: Offer | null }) {
  const workout = useStore(updater, (s) => s.workout);
  const checking = useStore(updater, (s) => s.checking);
  const install = useStore(installer);
  const restart = useRestart();
  const { label, off } = actionOf(offer, workout, install);
  const act = () => {
    if (!offer) return void updater.look();
    if (offer.kind === 'restart') return void restart().catch(notSavedAs('restart into an update'));
    if (offer.kind === 'install') void installer.start(offer.release);
  };
  return <PrimaryButton label={label} disabled={off} busy={offer ? offer.kind === 'downloading' || install.step === 'downloading' || install.step === 'installing' : checking} onPress={act} />;
}

/** How far a new build's download is, or why it stopped. */
export function InstallLine() {
  const s = useStore(installer);
  if (s.step === 'downloading') return <ProgressBar value={s.progress} accessibilityLabel="Downloading the new version" />;
  return s.step === 'failed' ? <Body tone="danger" accessibilityLiveRegion="polite">{s.why}</Body> : null;
}

/** What each update brought, newest first, a day at a time. */
export function News({ entries }: { entries: readonly WhatsNewEntry[] }) {
  return byDay(entries).map((e) => (
    <Section key={e.id} title={yearDate(e.date)}>
      {e.items.map((item) => (
        <GroupRow key={item}>
          <Body>{item}</Body>
        </GroupRow>
      ))}
    </Section>
  ));
}
