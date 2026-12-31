import { useState } from 'react';
import { router } from 'expo-router';
import { useLocal } from '../../data/hooks';
import { useMoment } from '../../lib/clock';
import { NavRow } from '../../ui/NavRow';
import { Section } from '../../ui/Section';
import { whyFailed } from '../../ui/notice/notSaved';
import { useUserScope } from '../../user/UserScope';

/**
 * Whether everything logged on this phone is in the account too (ADR 0103): the one place that says so, for who looks.
 * Sending goes on by itself; since when the oldest change waits shows one that is stuck.
 */
export function Backup() {
  const { engine } = useUserScope();
  const moment = useMoment();
  const s = useLocal(engine, ['_pending', '_status'], () => engine.status(), [], () => {
    const { pending, waitingSince, upgradeRequired } = engine.status();
    return `${pending}|${waitingSince}|${upgradeRequired}`;
  });
  const [trying, setTrying] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const now = async () => {
    setTrying(true);
    await engine.sync();
    const { fault } = engine.status();
    setFailed(fault ? whyFailed({ status: fault === 'silent' ? 0 : 500 }) : null);
    setTrying(false);
  };
  if (!s.pending)
    return (
      <Section title="Backup">
        <NavRow glyph="check" title="Everything is backed up" end={null} />
      </Section>
    );
  return (
    <Section title="Backup">
      <NavRow glyph="data" title={`${s.pending} ${s.pending === 1 ? 'change' : 'changes'} not backed up yet`} detail={failed ?? `Since ${moment(s.waitingSince!)}`} end={null} />
      {s.upgradeRequired ? (
        <NavRow glyph="download" title="Update Swole to back up" onPress={() => router.push('/profile/updates')} />
      ) : (
        <NavRow tone="accent" title={trying ? 'Backing up…' : 'Back up now'} onPress={trying ? undefined : () => void now()} />
      )}
    </Section>
  );
}
