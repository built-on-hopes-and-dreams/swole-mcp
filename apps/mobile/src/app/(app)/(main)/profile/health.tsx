import { useState } from 'react';
import { View } from 'react-native';
import { CONSENT_NOTICES, DATA_KINDS, IMPORT, IMPORT_KINDS, WRITE_KINDS, rankFor, sourceOrder, type ImportKind, type WriteKind } from '@swole/shared';
import { useLocal } from '../../../../data/hooks';
import { quiet } from '../../../../features/diet/actions';
import { useLifestyleSettings } from '../../../../features/diet/hooks';
import { ConsentNotice } from '../../../../features/health/ConsentNotice';
import { HealthDataGate } from '../../../../features/lifestyle/HealthDataGate';
import { importHistory, runImport } from '../../../../features/health/importer';
import { HEALTH_LINK_TABLE, forgetLink, readLink, readNotImported, readRuns, saveLink } from '../../../../features/health/link';
import { healthStopped, healthStore, syncHealth } from '../../../../features/health/service';
import { useHealthStatus, type HealthStatus } from '../../../../features/health/useHealth';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { Body, Kicker, Label } from '../../../../ui/Text';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { useUserScope } from '../../../../user/UserScope';
import { Heading, Section } from '../../../../ui/Section';

const READ_LABEL: Record<ImportKind, string> = { weight: 'Weight', body_fat: 'Body fat', composition: 'Lean, bone and water mass, BMR', sleep: 'Sleep, with heart rate, HRV, breathing, blood oxygen and skin temperature', steps: 'Steps', cycle: 'Period days' };
const WRITE_LABEL: Record<WriteKind, string> = { food: 'Food you log', water: 'Water', weight: 'Weigh-ins you enter', sleep: 'Sleep you enter' };
const KIND_LABEL: Record<(typeof DATA_KINDS)[number], string> = { sleep: 'Sleep', weight: 'Weight', body_fat: 'Body fat', body_composition: 'Composition', circumference: 'Measurements', steps: 'Steps', cycle: 'Period days' };
/** Where each kind's rows are, to offer only the sources that wrote it. */
const KIND_ROWS: Partial<Record<(typeof DATA_KINDS)[number], { table: string; where?: string }>> = { sleep: { table: 'sleep_sessions' }, weight: { table: 'body_measurements', where: "kind_id = 'weight'" }, body_fat: { table: 'body_fat_readings' }, body_composition: { table: 'body_composition_readings' }, steps: { table: 'step_counts' } };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/**
 * Profile > Health Connect (Apple Health on iPhone), lifestyle 2.10 and 2.8: the consent notice and link,
 * what Swole may read and write, reading in the background and older history, the preferred source per
 * kind ("one truth per day"), the records not imported with their reasons, and the import history.
 * Everything that changes data is a command; the link itself is this phone's (per user).
 */
export default function HealthScreen() {
  const t = useTheme();
  const { engine } = useUserScope();
  const store = healthStore();
  const link = useLocal(engine, [HEALTH_LINK_TABLE], () => readLink(engine));
  const status = useHealthStatus(store, link);
  const [busy, setBusy] = useState(false);
  const title = store?.label ?? 'Health data';
  if (!store)
    return (
      <Screen>
        <PageHeader eyebrow="Profile" title={title} sub="This device has no health store." />
      </Screen>
    );
  const linkNow = async () => {
    setBusy(true);
    try {
      const ok = await quiet(engine, 'give_consent', { purpose: 'health_connect', noticeVersion: CONSENT_NOTICES.health_connect.version });
      if (!ok) return;
      const cycle = !!engine.aggregate('lifestyle_settings', {})?.value.cycleMarkersEnabled;
      await store.request({ read: IMPORT_KINDS.filter((k) => k !== 'cycle' || cycle), write: [], background: await store.backgroundSupported(), history: false });
      saveLink(engine, { platform: store.platform, linkedAt: engine.now().toISOString(), tokens: {}, writes: [], historyReadAt: null, lastRunAt: null, lastError: null });
      await syncHealth(engine);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <PageHeader eyebrow="Profile" title={title} about="Weigh-ins, sleep and steps from your scale, watch and apps." />
      {status === null ? (
        <Skeleton width="100%" height={t.size.chart} />
      ) : status.availability !== 'available' ? (
        <View style={{ gap: t.space.md }}>
          <Body>{status.availability === 'update_required' ? `${title} needs an update before Swole can use it.` : `${title} isn't on this phone.`}</Body>
          <GhostButton label={`Open ${title}`} onPress={() => store.openSettings()} />
        </View>
      ) : !link ? (
        // Linking stores what it reads as lifestyle data: the health-data notice comes first, then the store's own.
        <HealthDataGate>
          <ConsentNotice purpose="health_connect" agreeLabel={`Agree and link ${title}`} busy={busy} onAgree={() => void linkNow()} />
        </HealthDataGate>
      ) : (
        <Linked status={status} title={title} />
      )}
    </Screen>
  );
}

function Linked({ status, title }: { status: HealthStatus; title: string }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const dialog = useDialog();
  const store = healthStore()!;
  const link = useLocal(engine, [HEALTH_LINK_TABLE], () => readLink(engine))!;
  const notImported = useLocal(engine, [HEALTH_LINK_TABLE], () => readNotImported(engine));
  const runs = useLocal(engine, [HEALTH_LINK_TABLE], () => readRuns(engine));
  const [busy, setBusy] = useState<string | null>(null);
  const work = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(what);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };
  const ask = (write: WriteKind[], extra: { history?: boolean } = {}) =>
    store.request({ read: status.grants.read.length ? status.grants.read : [...IMPORT_KINDS], write, background: status.grants.background, history: extra.history ?? status.grants.history });
  const toggleWrite = (k: WriteKind) =>
    work('write', async () => {
      const on = link.writes.includes(k);
      if (!on && !status.grants.write.includes(k)) await ask([...status.grants.write, k]);
      saveLink(engine, { ...readLink(engine)!, writes: on ? link.writes.filter((x) => x !== k) : [...link.writes, k] });
      await syncHealth(engine);
    });
  const unlink = async () => {
    const yes = await dialog.confirm({
      title: `Unlink ${title}?`,
      message: `Swole stops reading and writing ${title} on this phone and withdraws your consent. What it imported stays until you delete it. To take back the access itself, open ${title}.`,
      confirmLabel: 'Unlink',
      cancelLabel: 'Keep linked',
      tone: 'danger',
    });
    if (!yes) return;
    forgetLink(engine);
    await quiet(engine, 'withdraw_consent', { purpose: 'health_connect' });
  };
  return (
    <View style={{ gap: t.space.xl }}>
      <View style={{ gap: t.space.sm }}>
        <Body>{link.lastRunAt ? `Last read ${when(link.lastRunAt)}.` : 'Not read yet.'}</Body>
        {link.lastError ? <Body tone="danger">{`The last read stopped: ${link.lastError}`}</Body> : null}
        <View style={{ flexDirection: 'row', gap: t.space.sm }}>
          <GhostButton label={busy === 'read' ? 'Reading…' : 'Read now'} tone="accent" disabled={!!busy} onPress={() => void work('read', () => runImport(engine, store, { stopped: healthStopped(engine) }))} />
          <GhostButton label={`Open ${title}`} onPress={() => store.openSettings()} />
        </View>
      </View>
      <View style={{ gap: t.space.sm }}>
        <Kicker>Reading</Kicker>
        {IMPORT_KINDS.map((k) => (
          <ToggleRow key={k} label={READ_LABEL[k]} checked={status.grants.read.includes(k)} locked={`Set in ${title}.`} />
        ))}
        <ToggleRow label="In the background" about="Reads while Swole is closed, when the phone allows it." checked={status.grants.background} locked={status.backgroundSupported || status.grants.background ? `Set in ${title}.` : 'This phone can\'t read in the background.'} />
        <GhostButton label="Ask again" disabled={!!busy} onPress={() => void work('ask', () => ask(status.grants.write))} />
      </View>
      <View style={{ gap: t.space.sm }}>
        <Kicker>Older history</Kicker>
        <Body tone="muted">{link.historyReadAt ? `Read ${when(link.historyReadAt)}.` : `Swole reads the last ${IMPORT.firstReadDays} days when you link. Older records come in only when you ask.`}</Body>
        <GhostButton
          label={busy === 'history' ? 'Reading…' : 'Read older history'}
          disabled={!!busy}
          onPress={() =>
            void work('history', async () => {
              if (!status.grants.history) await ask(status.grants.write, { history: true });
              await importHistory(engine, store);
            })
          }
        />
      </View>
      <PreferredSources />
      <Section title={`Write to ${title}`} about="Each is off until you turn it on. Entries from your agents and your other phones are written too, and deletions follow.">
        {WRITE_KINDS.map((k) => (
          <ToggleRow key={k} label={WRITE_LABEL[k]} checked={link.writes.includes(k)} onToggle={busy ? undefined : () => void toggleWrite(k)} />
        ))}
      </Section>
      <View style={{ gap: t.space.sm }}>
        <Kicker>Not imported</Kicker>
        {notImported.length === 0 ? (
          <Body tone="muted">Every record so far met Swole's rules.</Body>
        ) : (
          notImported.map((n) => (
            <View key={`${n.kind}|${n.origin}|${n.externalId ?? n.when}`} style={{ gap: t.space.xs, paddingVertical: t.space.sm, borderBottomWidth: t.effects.hairline, borderColor: t.colors.line }}>
              <Body weight="500">{`${READ_LABEL[n.kind].split(',')[0]} · ${n.when.slice(0, 10)}`}</Body>
              <Label>{`${n.reason} · from ${n.origin}`}</Label>
            </View>
          ))
        )}
      </View>
      <View style={{ gap: t.space.sm }}>
        <Kicker>History</Kicker>
        {runs.length === 0 ? (
          <Body tone="muted">No reads yet.</Body>
        ) : (
          runs.map((r) => (
            <Label key={r.at} tone={r.error ? 'danger' : 'muted'}>
              {`${when(r.at)}${r.background ? ' · background' : ''} · ${r.inserted} new, ${r.updated} changed, ${r.deleted} removed${r.notImported ? `, ${r.notImported} not imported` : ''}${r.error ? ` · ${r.error}` : ''}`}
            </Label>
          ))
        )}
      </View>
      <GhostButton label="Unlink" tone="danger" onPress={() => void unlink()} />
    </View>
  );
}

/** One truth per day (principle 8): which source a kind shows when two report the same weigh-in, night or day. */
function PreferredSources() {
  const t = useTheme();
  const { engine } = useUserScope();
  const settings = useLifestyleSettings();
  const sources = useLocal(engine, ['data_sources'], () => engine.read('data_sources', {}, [['seq', 'asc']]).map((s) => ({ id: String(s.id), kind: String(s.kind), label: String(s.label) })));
  const tables = Object.values(KIND_ROWS).map((r) => r.table);
  const writers = useLocal(engine, tables, () =>
    Object.fromEntries(Object.entries(KIND_ROWS).map(([k, r]) => [k, new Set(engine.sql.getAllSync<{ s: string }>(`SELECT DISTINCT source_id AS s FROM main."${r.table}"${r.where ? ` WHERE ${r.where}` : ''}`).map((x) => x.s))])),
  );
  if (!settings) return null;
  const kinds = (Object.keys(KIND_ROWS) as (keyof typeof KIND_ROWS)[]).filter((k) => (writers[k]?.size ?? 0) > 1);
  return (
    <View style={{ gap: t.space.sm }}>
      <Heading title="Preferred source" about="When two sources report the same weigh-in, night or day's steps, the one you pick is shown." />
      {kinds.length === 0 ? (
        <Body tone="muted">One source so far.</Body>
      ) : (
        kinds.map((k) => {
          const rank = rankFor(k, settings.sourcePreferences, sources);
          const order = sourceOrder(rank);
          const mine = sources.filter((s) => writers[k]!.has(s.id)).sort((a, b) => order(a.id) - order(b.id));
          return (
            <View key={k} style={{ gap: t.space.xs }}>
              <Label tone="ink">{KIND_LABEL[k]}</Label>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
                {mine.map((s, i) => (
                  <Chip
                    key={s.id}
                    label={s.label}
                    active={i === 0}
                    onPress={() => void quiet(engine, 'update_lifestyle_settings', { sourcePreferences: [...settings.sourcePreferences.filter((p) => p.dataKind !== k), { dataKind: k, sourceId: s.id }] })}
                  />
                ))}
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}
