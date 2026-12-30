import { useState } from 'react';
import { View } from 'react-native';
import { NUTRIENTS, foodReportRequestSchema, toSI, type Food, type NutrientId } from '@swole/shared';
import { z } from 'zod';
import { api, json } from '../../api/client';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Chip } from '../../ui/Chip';
import { ChipWrap } from '../../ui/ChipWrap';
import { SheetTitle } from '../../ui/SheetTitle';
import { Body, Label } from '../../ui/Text';
import { listedText, type DietUnits } from './format';
import { NutrientGroups } from './NutrientGroups';

const reported = z.object({ id: z.string() });
const WHOLE = 'whole';

/**
 * Report a value (D-13): a catalogue food's value looks wrong. It goes to us (POST /v1/foods/reports,
 * insert-only for the user); we fix the seed, and "apply to past entries" then reaches the user's
 * days. Online only: a report needs the server, and the sheet says when it can't reach it.
 */
export function ReportSheet({ food, units, hide, close }: { food: Food; units: DietUnits; hide: boolean; close: (after?: () => void) => void }) {
  const t = useTheme();
  const [nutrient, setNutrient] = useState<NutrientId | typeof WHOLE>('energy_j');
  const [expected, setExpected] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const def = nutrient === WHOLE ? null : NUTRIENTS.find((n) => n.id === nutrient)!;
  const seen = def ? (food.current.values[def.id] ?? null) : null;
  const shownUnit = def?.unit === 'J' ? units.energy : def?.unit === 'ug' ? 'µg' : def?.unit;
  const expectedNum = expected.trim() ? Number(expected.replace(',', '.')) : null;
  const bad = expectedNum != null && !(expectedNum >= 0);
  const send = async () => {
    setState('sending');
    try {
      await api(
        '/v1/foods/reports',
        reported,
        json(
          'POST',
          foodReportRequestSchema.parse({ foodId: food.id, revision: food.current.revision, nutrientId: def?.id ?? null, valueSeen: seen, valueExpected: expectedNum == null ? null : def?.unit === 'J' ? toSI(units.energy, expectedNum) : expectedNum, note }),
        ),
      );
      setState('sent');
    } catch {
      setState('failed');
    }
  };
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle glyph="info" kicker="Report a value" title={food.current.name} />
      {state === 'sent' ? (
        <>
          <Body>Thanks. We check every report and fix the food for everyone; your past days follow when you choose.</Body>
          <GhostButton label="Done" onPress={() => close()} />
        </>
      ) : (
        <>
          <Label>What looks wrong</Label>
          <ChipWrap>
            <Chip label="The food as a whole" active={nutrient === WHOLE} accessibilityState={{ selected: nutrient === WHOLE }} onPress={() => setNutrient(WHOLE)} />
          </ChipWrap>
          <NutrientGroups units={units} picked={[nutrient]} onPick={setNutrient} />
          {def ? <Label>{listedText(def.id, seen, food, units, hide)}</Label> : null}
          {def ? <Field label={`What it should be (${shownUnit})`} value={expected} onChangeText={setExpected} keyboardType="decimal-pad" error={bad ? 'A number, 0 or more' : null} /> : null}
          <Field label="Note" value={note} onChangeText={setNote} maxLength={500} placeholder="Where the right value comes from (a label, a table)" multiline />
          {state === 'failed' ? <Label tone="danger">Couldn't send it. Check the connection and try again.</Label> : null}
          <GhostButton label={state === 'sending' ? 'Sending…' : 'Send report'} tone="accent" solid disabled={state === 'sending' || bad} onPress={() => void send()} />
        </>
      )}
    </View>
  );
}
