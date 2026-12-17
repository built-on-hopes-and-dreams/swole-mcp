/**
 * Why a control on a finished workout waits (ADR 0030): a change made now would be pushed whole and
 * could overwrite the agent's change before the phone has it (last write wins), so it waits for it.
 */
export const waitLine = (by: string) => `${by} is editing this workout. This opens again once the change lands.`;
