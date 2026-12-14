import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { ProgressBar } from '../../ui/ProgressBar';
import { Body, Label } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import type { DownloadState } from './download';
import { MODEL_SIZE_MB, useModel, type ModelKind } from './registry';

export function stateLine(state: DownloadState, sizeMb: number, idle: string): string {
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
  }
}

/** One quiet settings line for an on-device model: what it does, where its download is, and Remove. */
export function ModelLine({ kind, title, about, idle, startLabel }: { kind: ModelKind; title: string; about: string; idle: string; startLabel?: string }) {
  const t = useTheme();
  const m = useModel(kind);
  const size = MODEL_SIZE_MB[kind];
  const s = m.state;
  return (
    <View style={{ gap: t.space.xs, paddingVertical: t.space.md, borderBottomWidth: 1, borderColor: t.colors.line }}>
      <Label>{title}</Label>
      <Body tone="muted">{about}</Body>
      <Body accessibilityLiveRegion="polite">{m.available ? stateLine(s, size, idle) : 'Not in this version of the app yet.'}</Body>
      {s.status === 'downloading' || s.status === 'waiting' ? <ProgressBar value={s.progress} accessibilityLabel={`${title} download`} /> : null}
      {m.available ? (
        <View style={{ flexDirection: 'row', gap: t.space.lg }}>
          {startLabel && (s.status === 'absent' || s.status === 'failed') ? (
            <TextButton label={s.status === 'failed' ? 'Try again' : startLabel} glyph="plus" onPress={m.start} />
          ) : null}
          {s.status !== 'absent' ? <TextButton label="Remove" tone="muted" glyph="close" onPress={() => void m.remove()} /> : null}
        </View>
      ) : null}
    </View>
  );
}
