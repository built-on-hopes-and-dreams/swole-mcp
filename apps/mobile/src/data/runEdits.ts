import type { Engine } from './engine';

/** Runs a saved thing's edits as one change: one transaction on the phone, so a refused part leaves nothing applied. Resolves the outputs, in their order. */
export const runEdits = async (engine: Engine, edits: readonly { command: string; input: unknown }[]): Promise<unknown[]> =>
  (await engine.runAll(edits.map((e) => ({ name: e.command, input: e.input })), { groupId: engine.uuid() })).map((r) => r.output);

/** The id a new one got: of the first output that names it. */
export const idFrom = (outputs: readonly unknown[], what: 'exercise' | 'routine' | 'template'): string | null => {
  for (const o of outputs as { [k in typeof what]?: { id: string } }[]) if (o[what]) return o[what].id;
  return null;
};
