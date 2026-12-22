import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { accentFill } from './energy';
import { Body, Display, Kicker } from './Text';

/** "Step 02 / 03" + segmented progress rule + poster title. Shared by every multi-step flow. */
export function StepHeader({ step, total, kicker, title, lede }: { step: number; total: number; kicker: string; title: string; lede?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md, marginTop: t.space.lg, marginBottom: t.space.xl }}>
      <View style={{ flexDirection: 'row', gap: t.space.xs }} accessibilityLabel={`Step ${step} of ${total}`}>
        {Array.from({ length: total }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 3, borderRadius: t.radius.pill, ...(i < step ? accentFill(t) : { backgroundColor: t.colors.raised }) }} />
        ))}
      </View>
      <Kicker>
        {String(step).padStart(2, '0')} / {String(total).padStart(2, '0')} · {kicker}
      </Kicker>
      <Display size={t.type.page}>{title}</Display>
      {lede ? <Body tone="muted" style={{ maxWidth: 320 }}>{lede}</Body> : null}
    </View>
  );
}
