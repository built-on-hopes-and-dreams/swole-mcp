import { useState } from 'react';
import { View } from 'react-native';
import { REPORT_REASONS, REPORT_REASON_LABELS, SOCIAL_LIMITS, type ReportRequest } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { ChoiceGroup } from '../../ui/ChoiceGroup';
import { Field } from '../../ui/Field';
import { ToggleRow } from '../../ui/ToggleRow';
import { Body, Display } from '../../ui/Text';
import { failed } from '../../ui/notice/notSaved';

type Reason = ReportRequest['reason'];

/**
 * Report a person, a post or a comment (S4). Goes to the people who run Swole, never to the person
 * reported. A sheet: the screen passes in what to send.
 */
export function ReportSheet({ who, what, onSend, close }: { who: string; what: string; onSend: (r: { reason: Reason; note: string; block: boolean }) => Promise<unknown>; close: (after?: () => void) => void }) {
  const t = useTheme();
  const [reason, setReason] = useState<Reason | null>(null);
  const [note, setNote] = useState('');
  const [block, setBlock] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | string>('idle');

  if (state === 'sent')
    return (
      <View style={{ gap: t.space.md }}>
        <Display size={24}>Thanks for telling us</Display>
        <Body>We'll look at it. {who} isn't told who reported them.</Body>
        <GhostButton label="Done" tone="accent" solid onPress={() => close()} />
      </View>
    );

  const send = async () => {
    if (!reason) return;
    setState('busy');
    try {
      await onSend({ reason, note: note.trim(), block });
      setState('sent');
    } catch (e) {
      setState(failed('sending a report', e));
    }
  };

  return (
    <View style={{ gap: t.space.md }}>
      <Display size={24}>Report {what}</Display>
      <ChoiceGroup label="What's wrong" value={reason} choices={REPORT_REASONS.map((r) => ({ value: r, label: REPORT_REASON_LABELS[r] }))} onChange={setReason} />
      <Field label="Anything else (optional)" value={note} onChangeText={setNote} maxLength={SOCIAL_LIMITS.reportNoteMax} multiline />
      <ToggleRow label={`Also block ${who}`} detail="You won't see each other anywhere in Swole." checked={block} onToggle={() => setBlock((v) => !v)} />
      {state !== 'idle' && state !== 'busy' ? <Body tone="danger">{state}</Body> : null}
      <GhostButton label={state === 'busy' ? 'Sending…' : 'Send report'} tone="danger" solid disabled={!reason || state === 'busy'} onPress={() => void send()} />
      <GhostButton label="Cancel" onPress={() => close()} />
    </View>
  );
}
