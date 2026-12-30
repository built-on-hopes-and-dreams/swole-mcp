import type { ComponentProps } from 'react';
import { DayHeader } from './DayHeader';
import { ProposedPlans } from './ProposedPlans';

/** What a page about a day opens with: the day, and the plans that wait for a yes. */
export function DayTop({ day, plans, ...how }: { day: string; plans: { proposed: ComponentProps<typeof ProposedPlans>['plans'] } | null | undefined } & Omit<ComponentProps<typeof ProposedPlans>, 'plans'>) {
  return (
    <>
      <DayHeader day={day} />
      {plans ? <ProposedPlans plans={plans.proposed} {...how} /> : null}
    </>
  );
}
