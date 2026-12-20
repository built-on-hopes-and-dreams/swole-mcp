import { router } from 'expo-router';
import { View } from 'react-native';
import { UNITS, type CommandOutput } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { Body, Kicker, Label } from '../../ui/Text';
import { useDialog } from '../../ui/dialog/DialogHost';
import { AgentRow } from '../live/AgentRow';
import { useUserScope } from '../../user/UserScope';
import { quiet } from './actions';
import { energyNumber, grams, type DietUnits } from './format';

type Plan = CommandOutput<'get_nutrition_plan'>['proposed'][number];

/** Why a plan waits for the user (X-6), in plain words: never failure language. */
export function guardReasons(p: Plan, units: DietUnits, hide: boolean): string[] {
  const out: string[] = [];
  const low = Math.min(p.targets.training!.energyJ, p.targets.rest!.energyJ);
  if (low < p.guard.energyFloorJ) out.push(hide ? 'Energy is under the floor for unsupervised diets' : `Energy goes to ${energyNumber(low, units.energy, false)} ${UNITS[units.energy].symbol}, under the floor of ${energyNumber(p.guard.energyFloorJ, units.energy, false)} for unsupervised diets`);
  if (-p.rateKgPerWeek > p.guard.lossLineKgPerWeek) out.push(hide ? 'The loss rate is faster than 1% of body weight a week' : `It loses ${Math.abs(p.rateKgPerWeek).toFixed(2)} kg a week, faster than 1% of your body weight (${p.guard.lossLineKgPerWeek.toFixed(2)} kg)`);
  return out;
}

/**
 * Plans an agent (or the user) proposed that wait for the user in the app (X-6, lifestyle 2.6): each
 * shows what it sets and why it needs a look, with Confirm and Edit. A plan past the guardrail asks
 * once more before it takes effect; Edit opens it in the targets editor. Live: an agent's new
 * proposal glows here as it lands.
 */
export function ProposedPlans({ plans, units, hide }: { plans: readonly Plan[]; units: DietUnits; hide: boolean }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const dialog = useDialog();
  if (!plans.length) return null;
  const confirm = async (p: Plan) => {
    const reasons = guardReasons(p, units, hide);
    if (reasons.length) {
      const yes = await dialog.confirm({
        title: 'Confirm this plan?',
        message: `${reasons.join('. ')}. Plans like this are best followed with care; you can change it at any time.`,
        confirmLabel: 'Confirm plan',
      });
      if (!yes) return;
    }
    await quiet(engine, 'confirm_nutrition_plan', { planId: p.id });
  };
  return (
    <View style={{ gap: t.space.md }}>
      {plans.map((p) => {
        const d = p.targets.training!;
        const reasons = guardReasons(p, units, hide);
        return (
          <AgentRow key={p.id} root="nutrition_plans" id={p.id} radius={t.radius.md}>
            <View style={{ gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.md, borderWidth: t.effects.stroke, borderColor: t.colors.accent, backgroundColor: t.colors.surface }}>
              <Kicker>{p.proposedBy ? `Proposed by ${p.proposedBy}` : 'Proposed plan'}</Kicker>
              <Body weight="700">{`${p.phase === 'cut' ? 'Cut' : p.phase === 'gain' ? 'Gain' : 'Maintain'} from ${p.effectiveFrom}`}</Body>
              <Label tone="ink">{`Training day ${hide ? '' : `${energyNumber(d.energyJ, units.energy, false)} ${UNITS[units.energy].symbol} · `}protein ${grams(d.proteinG)} · carbohydrate ${grams(d.carbohydrateG)} · fat ${grams(d.fatG)}`}</Label>
              {reasons.map((r) => (
                <Label key={r}>{r}</Label>
              ))}
              <View style={{ flexDirection: 'row', gap: t.space.sm }}>
                <GhostButton label="Confirm" tone="accent" solid style={{ flex: 1 }} onPress={() => void confirm(p)} />
                <GhostButton label="Edit" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/diet/targets', params: { edit: p.id } })} />
              </View>
            </View>
          </AgentRow>
        );
      })}
    </View>
  );
}
