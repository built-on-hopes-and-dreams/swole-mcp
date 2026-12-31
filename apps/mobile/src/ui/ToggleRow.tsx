import { AboutName } from './AboutName';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { useTheme } from '../theme/ThemeProvider';
import { Badge } from './Badge';
import { CHECKBOX, Checkbox } from './Checkbox';
import { RowLine, usePlace } from './FormGroup';
import { Lock } from './LockedField';
import { rowHeight, textPad, tuckEnd } from './nest';
import { SWITCH, Switch } from './Switch';
import { Body, Label } from './Text';

interface Named {
  label: string;
  /** Stays in view: what someone must read before agreeing (what an agent may do). */
  detail?: string;
  /** What it means, behind an ⓘ. */
  about?: string;
  /** A thing of theirs to tick (a lift): its icon, as in its other lists. */
  badge?: GlyphSlot;
}

/**
 * One thing that is on or off: its name and a switch. The whole row toggles. `locked` is a setting nobody can change
 * here: the switch as it stands with a lock beside it, the reason on holding that. Something done, or picked out of a
 * list, is a CheckRow (ADR 0090).
 */
export function ToggleRow({ checked, onToggle, locked, ...named }: Named & { checked: boolean; /** Left out while it can't be changed. */ onToggle?: () => void; /** Why it can't be changed. */ locked?: string }) {
  const { label } = named;
  if (locked)
    return (
      <Row
        {...named}
        end={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View accessible accessibilityRole="switch" accessibilityState={{ checked, disabled: true }} accessibilityLabel={label}>
              <Switch on={checked} still />
            </View>
            <Lock what={label} why={locked} />
          </View>
        }
      />
    );
  return <Row {...named} role="switch" checked={checked} onPress={onToggle} tucked={SWITCH} end={<Switch on={checked} still={!onToggle} />} />;
}

/** One thing in a list to tick: done, or picked out of the others. The whole row ticks. */
export function CheckRow({ checked, onToggle, ...named }: Named & { checked: boolean; onToggle: () => void }) {
  return <Row {...named} role="checkbox" checked={checked} onPress={onToggle} tucked={CHECKBOX} end={<Checkbox checked={checked} onPress={onToggle} label={named.label} />} />;
}

/** The row under both. With a role it is the one control a screen reader gets, and `end` its mark, `tucked` high. */
function Row({ label, detail, about, badge, role, checked, onPress, tucked, end }: Named & { role?: 'switch' | 'checkbox'; checked?: boolean; onPress?: () => void; tucked?: number; end: ReactNode }) {
  const t = useTheme();
  const grouped = usePlace() === 'group';
  const row = { flexDirection: 'row', alignItems: 'center', gap: t.space.md, minHeight: grouped ? rowHeight(t) : 48, paddingHorizontal: grouped ? t.space.md : 0 } as const;
  const inside = (
    <>
      {grouped ? <RowLine /> : null}
      {badge ? <Badge glyph={badge} /> : null}
      <View style={{ flex: 1, gap: t.space.xxs, paddingVertical: grouped ? textPad(t) : t.space.sm }}>
        <AboutName name={label} about={about}>
          <Body weight={grouped ? '500' : '700'} style={{ flexShrink: 1 }}>{label}</Body>
        </AboutName>
        {detail ? <Label>{detail}</Label> : null}
      </View>
      {role ? (
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={grouped && tucked ? { marginRight: tuckEnd(t, tucked) } : undefined}>
          {end}
        </View>
      ) : (
        end
      )}
    </>
  );
  if (!role) return <View style={row}>{inside}</View>;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={role}
      accessibilityState={{ checked, disabled: !onPress }}
      accessibilityLabel={[label, detail].filter(Boolean).join(', ')}
      style={({ pressed }) => [row, { backgroundColor: pressed ? t.colors.raised : 'transparent' }]}
    >
      {inside}
    </Pressable>
  );
}
