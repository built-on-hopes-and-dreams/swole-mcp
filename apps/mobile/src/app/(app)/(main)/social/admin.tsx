import { useState } from 'react';
import { View } from 'react-native';
import { REPORT_REASON_LABELS, REPORT_STATUSES } from '@swole/shared';
import { useAdminReports, useSetReportStatus } from '../../../../features/social/data';
import { nameOf } from '../../../../features/social/present';
import { UserRowsSkeleton } from '../../../../features/social/UserRow';
import { agoLabel } from '../../../../features/agents/present';
import { useNow } from '../../../../lib/useNow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PageHeader } from '../../../../ui/PageHeader';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { Tabs } from '../../../../ui/Tabs';
import { TextButton } from '../../../../ui/TextButton';
import { Body, Label } from '../../../../ui/Text';

type Status = (typeof REPORT_STATUSES)[number];
const STATUS_LABELS: Record<Status, string> = { open: 'Open', actioned: 'Actioned', dismissed: 'Dismissed' };

/** Reports to review (S4), for the people who run Swole only (the server answers no one else). */
export default function AdminReports() {
  const t = useTheme();
  const now = useNow(60_000);
  const [status, setStatus] = useState<Status>('open');
  const q = useAdminReports(status);
  const set = useSetReportStatus();

  return (
    <SocialScreen>
      <PageHeader eyebrow="Admin" title="Reports" />
      <Tabs tabs={REPORT_STATUSES.map((s) => ({ key: s, label: STATUS_LABELS[s] }))} value={status} onChange={setStatus} />
      <View style={{ marginTop: t.space.md }}>
        {q.data === undefined ? (
          q.isError ? <Body tone="danger">Not available.</Body> : <UserRowsSkeleton />
        ) : q.data.length === 0 ? (
          <Body tone="muted">Nothing here.</Body>
        ) : (
          q.data.map((r) => (
            <View key={r.id} style={{ paddingVertical: t.space.sm, borderBottomWidth: 1, borderColor: t.colors.line, gap: 2 }}>
              <Body weight="700">
                {nameOf(r.target)} · {REPORT_REASON_LABELS[r.reason]}
              </Body>
              <Label>
                By {nameOf(r.reporter)} · {agoLabel(r.at, now)}
                {r.item ? ` · ${r.item.kind}` : ''}
              </Label>
              {r.comment ? <Body>“{r.comment}”</Body> : null}
              {r.note ? <Body tone="muted">{r.note}</Body> : null}
              {status === 'open' ? (
                <View style={{ flexDirection: 'row', gap: t.space.md }}>
                  <TextButton label="Mark actioned" onPress={() => set.mutate({ id: r.id, status: 'actioned' })} />
                  <TextButton label="Dismiss" tone="muted" onPress={() => set.mutate({ id: r.id, status: 'dismissed' })} />
                </View>
              ) : null}
            </View>
          ))
        )}
      </View>
    </SocialScreen>
  );
}
