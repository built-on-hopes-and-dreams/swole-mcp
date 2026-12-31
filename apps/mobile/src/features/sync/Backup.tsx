import { useState } from 'react';
import { router } from 'expo-router';
import { draftsTable, type Engine } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { useMoment } from '../../lib/clock';
import { NavRow } from '../../ui/NavRow';
import { Section } from '../../ui/Section';
import { whyFailed } from '../../ui/notice/notSaved';
import { useUserScope } from '../../user/UserScope';
import { MEDIA_JOBS, type MediaJobs } from '../media/queue';
import { QUEUE_DRAFT, type UploadItem } from '../photos/queue';

const TABLES = ['_pending', '_status', '_rejected', draftsTable(QUEUE_DRAFT.kind), draftsTable(MEDIA_JOBS.kind)] as const;

/** Everything on this phone that the account doesn't hold yet. */
function stateOf(engine: Engine) {
  const { pending, rejected, upgradeRequired, syncedAt, fault } = engine.status();
  const photos = engine.drafts.get<UploadItem[]>(QUEUE_DRAFT.kind, QUEUE_DRAFT.id) ?? [];
  const media = Object.values(engine.drafts.get<MediaJobs>(MEDIA_JOBS.kind, MEDIA_JOBS.id) ?? {}).filter((j) => j.goneAt === null && !j.letGo);
  return { changes: pending, files: photos.length + media.length, refused: rejected, upgradeRequired, syncedAt, fault };
}

const counted = (n: number, one: string, more: string) => (n ? [`${n} ${n === 1 ? one : more}`] : []);

/**
 * Whether everything logged on this phone is in the account too (ADR 0103): the one place that says so, for who looks.
 * Sending goes on by itself; when it last got through shows one that is stuck.
 */
export function Backup() {
  const { engine } = useUserScope();
  const moment = useMoment();
  const s = useLocal(engine, TABLES, () => stateOf(engine), [], () => JSON.stringify(stateOf(engine)));
  const [trying, setTrying] = useState(false);
  const [tried, setTried] = useState(false);
  const now = async () => {
    setTrying(true);
    await engine.sync();
    setTried(true);
    setTrying(false);
  };
  const waiting = [...counted(s.changes, 'change', 'changes'), ...counted(s.files, 'photo or video', 'photos and videos')].join(', ');
  const last = s.syncedAt ? `Last backed up ${moment(s.syncedAt)}` : undefined;
  return (
    <Section title="Backup">
      {waiting ? <NavRow glyph="data" title={`${waiting} not backed up yet`} detail={last} end={null} /> : null}
      {s.refused ? <NavRow glyph="info" title={`${counted(s.refused, 'change', 'changes')[0]} didn't save`} onPress={() => router.navigate('/')} /> : null}
      {!waiting && !s.refused ? <NavRow glyph="check" title="Everything is backed up" detail={last} end={null} /> : null}
      {s.upgradeRequired ? (
        <NavRow glyph="download" title="Update Swole to back up" onPress={() => router.push('/profile/updates')} />
      ) : waiting ? (
        <NavRow
          tone="accent"
          title={trying ? 'Backing up…' : 'Back up now'}
          detail={tried && !trying && s.fault ? `Not yet. ${whyFailed({ status: s.fault === 'silent' ? 0 : 500 })}` : undefined}
          onPress={trying ? undefined : () => void now()}
        />
      ) : null}
    </Section>
  );
}
