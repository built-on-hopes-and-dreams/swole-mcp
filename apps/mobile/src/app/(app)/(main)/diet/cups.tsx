import { View } from 'react-native';
import { UNITS } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { useDietUnits, useLifestyleSettings } from '../../../../features/diet/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { CellField } from '../../../../ui/CellField';
import { Drawer } from '../../../../ui/drawer/Drawer';
import { FormGroup } from '../../../../ui/FormGroup';
import { NumberCell } from '../../../../ui/NumberCell';
import { useUserScope } from '../../../../user/UserScope';

const CUPS = [
  { key: 'glassM3', label: 'Glass' },
  { key: 'bottleM3', label: 'Bottle' },
] as const;

/** The sizes behind the water buttons (ADR 0109), opened from beside them. Each saves at once; one without a size has no button. */
export default function CupsSheet() {
  const t = useTheme();
  const { engine } = useUserScope();
  const s = useLifestyleSettings();
  const fluid = useDietUnits().fluid === 'fl_oz' ? 'fl_oz' : 'ml';
  return (
    <Drawer heightRatio={t.size.drawer.xs} title="Water sizes">
      {s ? (
        <View style={{ paddingHorizontal: t.space.lg }}>
          <FormGroup>
            {CUPS.map(({ key, label }, order) => (
              <CellField key={key} label={`${label} (${UNITS[fluid].symbol})`}>
                <NumberCell si={s[key] ?? undefined} unit={fluid} locked={false} label={`${label} size`} group="water" order={order} onCommit={(si) => void quiet(engine, 'update_lifestyle_settings', { [key]: si && si > 0 ? si : null })} />
              </CellField>
            ))}
          </FormGroup>
        </View>
      ) : null}
    </Drawer>
  );
}
