import { View } from 'react-native';
import { quiet } from '../../../../features/diet/actions';
import { useLifestyleSettings } from '../../../../features/diet/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { CellField } from '../../../../ui/CellField';
import { Drawer } from '../../../../ui/drawer/Drawer';
import { FormGroup } from '../../../../ui/FormGroup';
import { NumberCell } from '../../../../ui/NumberCell';
import { useUserScope } from '../../../../user/UserScope';

/** The steps a day to aim for (ADR 0109), opened from the Steps page. It saves at once. */
export default function StepTargetSheet() {
  const t = useTheme();
  const { engine } = useUserScope();
  const s = useLifestyleSettings();
  return (
    <Drawer heightRatio={t.size.drawer.xs} title="Step target">
      {s ? (
        <View style={{ paddingHorizontal: t.space.lg }}>
          <FormGroup>
            <CellField label="Steps a day">
              <NumberCell si={s.stepTarget ?? undefined} unit={null} locked={false} label="Steps a day" onCommit={(n) => void quiet(engine, 'update_lifestyle_settings', { stepTarget: n != null && n > 0 ? Math.round(n) : null })} />
            </CellField>
          </FormGroup>
        </View>
      ) : null}
    </Drawer>
  );
}
