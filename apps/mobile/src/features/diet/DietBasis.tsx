import { DIET_TYPES, REFERENCE_SETS } from '@swole/shared';
import { FoldGroups } from '../../ui/FoldGroups';
import { LockedField } from '../../ui/LockedField';
import { SelectField } from '../../ui/SelectField';
import { ToggleRow } from '../../ui/ToggleRow';
import { useUserScope } from '../../user/UserScope';
import { useProfile } from '../profile/data';
import { quiet } from './actions';
import { useLifestyleSettings } from './hooks';

const DIET_LABEL: Record<(typeof DIET_TYPES)[number], string> = { vegetarian: 'Vegetarian', eggetarian: 'Eggetarian', vegan: 'Vegan', non_vegetarian: 'Non-vegetarian' };
const REFERENCE_LABEL: Record<(typeof REFERENCE_SETS)[number], string> = { icmr_nin_2020: 'ICMR-NIN 2020 (India)', us_dri: 'US DRI', eu_drv: 'EU DRV' };

/** What the food targets are worked out from (ADR 0109): how you eat and which days are training days, then, folded away, the references and equations few people change. */
export function DietBasis() {
  const { engine } = useUserScope();
  const s = useLifestyleSettings();
  const { profile } = useProfile();
  if (!s) return null;
  const set = (patch: Parameters<typeof quiet<'update_lifestyle_settings'>>[2]) => void quiet(engine, 'update_lifestyle_settings', patch);
  const fromProfile = profile.sex === 'female' || profile.sex === 'male';
  return (
    <FoldGroups
      folds={[
        {
          id: 'diet',
          title: 'Your diet',
          summary: DIET_LABEL[s.dietType as keyof typeof DIET_LABEL],
          render: () => (
            <>
              <SelectField label="Diet type" value={s.dietType ?? 'none'} options={[{ value: 'none', label: 'Not set' }, ...DIET_TYPES.map((d) => ({ value: d, label: DIET_LABEL[d] }))]} onChange={(d) => set({ dietType: DIET_TYPES.find((x) => x === d) ?? null })} />
              <ToggleRow label="Workout marks a training day" checked={s.workoutMakesTrainingDay} onToggle={() => set({ workoutMakesTrainingDay: !s.workoutMakesTrainingDay })} />
            </>
          ),
        },
        {
          id: 'reference',
          title: 'References',
          summary: REFERENCE_LABEL[s.referenceSet],
          render: () => (
            <>
              <SelectField label="Nutrient reference" value={s.referenceSet} options={REFERENCE_SETS.map((r) => ({ value: r, label: REFERENCE_LABEL[r] }))} onChange={(r) => set({ referenceSet: r })} />
              {fromProfile ? (
                <LockedField label="Equations" value={profile.sex === 'female' ? 'Female' : 'Male'} why="Follows the sex in your account." />
              ) : (
                <SelectField label="Equations" value={s.calcBasis ?? null} options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]} onChange={(b) => set({ calcBasis: b })} />
              )}
            </>
          ),
        },
      ]}
    />
  );
}
