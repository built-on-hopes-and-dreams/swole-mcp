import { useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { SUPERSET_MAX, UNITS, blockOf, memberLetter, metric, roundOrder, setLabels, setName, type Block, type ResolvedUnits, type UnitId, type WorkoutExercise } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { ChipChoice } from '../../ui/ChipSelect';
import { NavList, NavRow } from '../../ui/NavRow';
import { NoteField } from '../../ui/NoteField';
import { SheetTitle } from '../../ui/SheetTitle';
import { TextButton } from '../../ui/TextButton';
import { rowHeight } from '../../ui/nest';
import { FormGroup, RowLine } from '../../ui/FormGroup';
import { Body, Label } from '../../ui/Text';
import { SortableRows } from '../../ui/reorder/SortableRows';
import { MemberBadge } from './MemberBadge';
import { setValuesLine, setsLabel, unitChoices, unitFor } from './format';
import type { PlanActions } from './planEdits';

/**
 * The superset's sheets (ADR 0070). They render at the app root (DialogHost), so the plan and its actions
 * come in as props.
 */
type Close = (after?: () => void) => void;

/** Who is in the superset: tick exercises in the order they are done, and each takes the next letter. */
export function SupersetSheet({ exercises, from, actions: a, onAddNew, close }: { exercises: readonly WorkoutExercise[]; /** The exercise it was opened on. */ from: string; actions: PlanActions; onAddNew: () => void; close: Close }) {
  const t = useTheme();
  const own = blockOf(exercises, from);
  const before = own?.exercises.map((e) => e.id) ?? [from];
  const [picked, setPicked] = useState<readonly string[]>(before);
  const changed = picked.join() !== before.join();
  const save = () => {
    if (changed && picked.length > 1) a.setSuperset(picked, undefined, from);
  };
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Superset" glyph="link" title={own?.superset ? 'Exercises in it' : 'Do it together with'} />
      <FormGroup>
        {exercises.map((e) => {
          const at = picked.indexOf(e.id);
          const other = blockOf(exercises, e.id);
          const elsewhere = other?.superset && other.key !== own?.key ? `In a superset with ${other.exercises.filter((x) => x.id !== e.id).map((x) => x.name).join(', ')}` : null;
          const full = at < 0 && picked.length >= SUPERSET_MAX;
          return (
            <Pressable
              key={e.id}
              disabled={full}
              onPress={() => setPicked(at < 0 ? [...picked, e.id] : picked.filter((id) => id !== e.id))}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: at >= 0, disabled: full }}
              accessibilityLabel={[e.name, at >= 0 ? `${memberLetter(at)} in the superset` : elsewhere].filter(Boolean).join(', ')}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: t.space.md,
                minHeight: rowHeight(t),
                paddingVertical: t.space.sm,
                paddingHorizontal: t.space.md,
                opacity: full ? t.effects.faded : 1,
                backgroundColor: pressed ? t.colors.raised : 'transparent',
              })}
            >
              <RowLine />
              <MemberBadge member={at < 0 ? null : at} size={28} />
              <View style={{ flex: 1, gap: t.space.xxs }}>
                <Body weight="500" numberOfLines={2}>{e.name}</Body>
                <Label>{elsewhere ?? setsLabel(e.sets)}</Label>
              </View>
            </Pressable>
          );
        })}
      </FormGroup>
      <TextButton
        label="Add another exercise"
        glyph="plus"
        disabled={picked.length >= SUPERSET_MAX}
        onPress={() =>
          close(() => {
            save();
            onAddNew();
          })
        }
      />
      <GhostButton label={own?.superset ? 'Save' : 'Make superset'} tone="accent" solid={picked.length > 1} disabled={picked.length < 2} onPress={() => close(save)} />
    </View>
  );
}

/** The order the superset's sets are done in, moved by their grips. */
export function OrderSheet({ block, units, actions: a, close }: { block: Block; units: ResolvedUnits; actions: PlanActions; close: Close }) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const first = block.turns.map((x) => x.set.id);
  const [order, setOrder] = useState(first);
  const usual = roundOrder(block.exercises).map((s) => s.id);
  const turns = new Map(block.turns.map((x) => [x.set.id, x]));
  const ids = block.exercises.map((e) => e.id);
  // Numbered as they will be done, so a set moved before another of its exercise takes its number.
  const names = new Map(
    block.exercises.flatMap((e) => {
      const sets = order.map((id) => turns.get(id)!).filter((x) => x.exercise.id === e.id).map((x) => x.set);
      const labels = setLabels(sets);
      return sets.map((s, i) => [s.id, setName(s.type, labels[i]!)] as const);
    }),
  );
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Superset" glyph="order" title="Order of the sets" />
      <SortableRows
        maxHeight={height * 0.55}
        onOrder={setOrder}
        rows={order.map((id) => {
          const { exercise: e, member, set } = turns.get(id)!;
          const values = setValuesLine(e, set.values, units);
          return {
            key: id,
            label: `${memberLetter(member)}, ${e.name}, ${names.get(id)}${values ? `, ${values}` : ''}${set.doneAt ? ', done' : ''}`,
            body: (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                <MemberBadge member={member} />
                <View style={{ flex: 1 }}>
                  <Body weight="700" numberOfLines={1} tone={set.doneAt ? 'muted' : 'ink'}>{e.name}</Body>
                  <Label numberOfLines={1}>{[names.get(id), values, set.doneAt ? 'done' : null].filter(Boolean).join(' · ')}</Label>
                </View>
              </View>
            ),
          };
        })}
      />
      <Label>You rest at the end of each round: where the next set goes back to an earlier letter.</Label>
      <View style={{ flexDirection: 'row', gap: t.space.sm }}>
        <GhostButton label="Round by round" disabled={order.join() === usual.join()} onPress={() => setOrder(usual)} style={{ flex: 1 }} />
        <GhostButton label="Done" tone="accent" solid onPress={() => close(() => order.join() !== first.join() && a.setSuperset(ids, order))} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

/** One exercise of a superset: what its own card would hold in its row of actions. */
export function MemberSheet({
  block,
  member,
  units,
  actions: a,
  close,
  onAbout,
  onReplace,
  onRule,
  onRemove,
}: {
  block: Block;
  member: number;
  units: ResolvedUnits;
  actions: PlanActions;
  close: Close;
  onAbout: () => void;
  onReplace: () => void;
  /** Its progression rule. */
  onRule: () => void;
  onRemove: () => void;
}) {
  const t = useTheme();
  const e = block.exercises[member]!;
  const [display, setDisplay] = useState(e.display);
  const others = block.exercises.filter((x) => x.id !== e.id).map((x) => x.id);
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Superset" glyph="link" title={e.name} lead={<MemberBadge member={member} size={28} />} />
      <View style={{ gap: t.space.sm }}>
        <Label>Note</Label>
        <NoteField value={e.note} onType={(n) => a.typeNote(e.id, n)} onCommit={(n) => a.setNote(e.id, n)} placeholder="Seat height 4, slow negatives…" />
      </View>
      {e.metrics.map((m) => {
        const choices = unitChoices(m);
        const unit = unitFor(m, { display }, units);
        if (choices.length < 2 || !unit) return null;
        return (
          <ChipChoice<UnitId>
            key={m}
            label={`${metric(m).label} in`}
            options={choices.map((u) => ({ value: u, label: UNITS[u].label }))}
            value={unit}
            onChange={(u) => {
              setDisplay({ ...display, [m]: u });
              a.setDisplayUnit(e.id, m, u);
            }}
          />
        );
      })}
      <NavList>
        <NavRow glyph="trend" title="Progression" onPress={() => close(onRule)} />
        <NavRow glyph="info" title="About this exercise" onPress={() => close(onAbout)} />
        <NavRow glyph="swap" title="Replace it" onPress={() => close(onReplace)} />
        <NavRow glyph="unlink" title="Take it out of the superset" onPress={() => close(() => (others.length > 1 ? a.setSuperset(others) : a.splitSuperset(e.id)))} />
        <NavRow glyph="trash" title="Remove it" tone="danger" onPress={() => close(onRemove)} />
      </NavList>
      <GhostButton label="Done" tone="accent" solid onPress={() => close()} />
    </View>
  );
}

/** "A Bench press + B Row": a superset in one line (its row while it is dragged). */
export const supersetName = (b: Block) => b.exercises.map((e, i) => `${memberLetter(i)} ${e.name}`).join(' + ');
