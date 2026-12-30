import type { useDialog } from '../../ui/dialog/DialogHost';

/** Asks before a plan past the guardrail takes effect (X-6), with why. `later`: what "Not now" leaves. */
export const confirmPlan = (dialog: ReturnType<typeof useDialog>, reasons: readonly string[], later?: string) =>
  dialog.confirm({
    title: 'Confirm this plan?',
    message: `${reasons.join('. ')}. Plans like this are best followed with care; you can change it at any time.${later ? ` ${later}` : ''}`,
    confirmLabel: 'Confirm plan',
    ...(later ? { cancelLabel: 'Not now' } : {}),
  });
