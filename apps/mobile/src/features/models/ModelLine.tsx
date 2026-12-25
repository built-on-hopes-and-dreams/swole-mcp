import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { ProgressBar } from '../../ui/ProgressBar';
import { InfoButton } from '../../ui/InfoButton';
import { Body } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { MODEL_SIZE_MB, useModel, type ModelKind, type ModelState } from './registry';
import { timingLine, useModelTimings } from './timing';

export function stateLine(state: ModelState, sizeMb: number, idle: string): string {
  switch (state.status) {
    case 'absent':
      return idle;
    case 'waiting':
      return state.progress > 0 ? `Paused at ${Math.round(state.progress * 100)}%: carries on when you're on Wi-Fi with the app open` : `Waiting for Wi-Fi (about ${sizeMb} MB)`;
    case 'downloading':
      return `Downloading ${Math.round(state.progress * 100)}% of about ${sizeMb} MB`;
    case 'ready':
      return `On this phone (about ${sizeMb} MB)`;
    case 'failed':
      return `Download stopped at ${Math.round(state.progress * 100)}%: ${state.error}`;
    case 'unusable':
      return "Downloaded, but it couldn't be opened.";
  }
}

/** One quiet settings line for an on-device model: what it does, where its download is, and Remove. */
export function ModelLine({ kind, title, about, idle, startLabel }: { kind: ModelKind; title: string; about?: string; idle: string; startLabel?: string }) {
  const t = useTheme();
  const m = useModel(kind);
  const size = MODEL_SIZE_MB[kind];
  const s = m.state;
  const timings = useModelTimings(kind);
  const timing = s.status === 'ready' ? timingLine(kind, timings) : null;
  return (
    <View style={{ gap: t.space.xs, paddingVertical: t.space.md, borderBottomWidth: 1, borderColor: t.colors.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        <Body weight="700">{title}</Body>
        {about ? <InfoButton title={title} about={[{ text: about }]} /> : null}
      </View>
      <Body tone="muted" accessibilityLiveRegion="polite">{m.available ? stateLine(s, size, idle) : 'Not in this version of the app yet.'}</Body>
      {timing ? <Body tone="muted">{timing}</Body> : null}
      {s.status === 'downloading' || s.status === 'waiting' ? <ProgressBar value={s.progress} accessibilityLabel={`${title} download`} /> : null}
      {m.available ? (
        <View style={{ flexDirection: 'row', gap: t.space.lg }}>
          {s.status === 'unusable' || (startLabel && (s.status === 'absent' || s.status === 'failed')) ? (
            <TextButton label={s.status === 'absent' && startLabel ? startLabel : 'Try again'} glyph="plus" onPress={m.start} />
          ) : null}
          {s.status !== 'absent' ? <TextButton label="Remove" tone="muted" glyph="close" onPress={() => void m.remove()} /> : null}
        </View>
      ) : null}
    </View>
  );
}
