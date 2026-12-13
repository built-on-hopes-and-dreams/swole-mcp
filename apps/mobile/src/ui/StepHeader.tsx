import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Body, Display, Label } from './Text';

/** "Step 02 / 03" + segmented progress rule + poster title. Shared by every multi-step flow. */
export function StepHeader({ step, total, kicker, title, lede }: { step: number; total: number; kicker: string; title: string; lede?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md, marginTop: t.space.lg, marginBottom: t.space.xl }}>
      <View style={{ flexDirection: 'row', gap: t.space.xs }} accessibilityLabel={`Step ${step} of ${total}`}>
        {Array.from({ length: total }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 3, backgroundColor: i < step ? t.colors.accent : t.colors.line }} />
        ))}
      </View>
      <Label>
        {String(step).padStart(2, '0')} / {String(total).padStart(2, '0')} · {kicker}
      </Label>
      <Display size={68}>{title}</Display>
      {lede ? <Body tone="muted" style={{ maxWidth: 320 }}>{lede}</Body> : null}
    </View>
  );
}
