import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { radarAxisOf, radarOf, type MuscleSlug, type SideWork } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Body, Kicker } from '../../ui/Text';
import { MuscleBody } from './MuscleBody';
import { MuscleRadar } from './MuscleRadar';
import { MuscleReadout } from './MuscleReadout';
import { groupOf, type Selection } from './selection';

/** Height of the body on Home, px. */
const HEIGHT = 400;

/**
 * Home, under the calendar (ADR 0067): the 3D body with every muscle trained in the chosen days, and how
 * that work divides over the body as a radar. The corner of the muscle chosen on the body lights up.
 */
export function MusclesTrained({ days, work }: { days: number; work: ReadonlyMap<MuscleSlug, SideWork> }) {
  const t = useTheme();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [width, setWidth] = useState(0);
  const radar = useMemo(() => radarOf(work), [work]);
  const top = useMemo(() => radar.filter((r) => r.share > 0).sort((a, b) => b.share - a.share).slice(0, 3), [radar]);
  return (
    <View style={{ gap: t.space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        <Glyph name="muscle" size={t.type.kickerGlyph} color={t.colors.accent} />
        <Kicker style={{ flex: 1 }}>{`Muscles trained · ${days} days`}</Kicker>
      </View>
      <View style={{ backgroundColor: t.colors.surface, borderRadius: t.radius.md, borderWidth: t.effects.hairline, borderColor: t.colors.line, padding: t.space.md, gap: t.space.md }}>
        <MuscleBody
          work={work}
          selection={selection}
          onSelect={setSelection}
          height={HEIGHT}
          label={top.length ? `3D body, trained most: ${top.map((r) => r.label).join(', ')}.` : `3D body. Nothing trained in the last ${days} days.`}
        />
        <MuscleReadout work={work} selection={selection} onSelect={setSelection} none={`Not trained in ${days} days`} />
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ borderTopWidth: t.effects.hairline, borderColor: t.colors.line, paddingTop: t.space.md }}>
          {top.length === 0 ? (
            <Body tone="muted">{`No workouts in the last ${days} days. Finish one and it shows here.`}</Body>
          ) : width > 0 ? (
            <MuscleRadar values={radar} lit={selection ? radarAxisOf(groupOf(selection.chosen)) : null} width={width} />
          ) : null}
        </View>
      </View>
    </View>
  );
}
