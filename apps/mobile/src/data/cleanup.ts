/**
 * Work with a step that must follow it (close a connection, roll a transaction back, detach a file)
 * without one failure hiding another: when both fail, both are thrown, as one AggregateError whose
 * first error is the work's.
 */

/** `work`, then `after` whether it failed or not. */
export function finallyBoth<T>(work: () => T, after: () => void, message: string): T {
  let out: T;
  try {
    out = work();
  } catch (e) {
    try {
      after();
    } catch (c) {
      throw new AggregateError([e, c], message);
    }
    throw e;
  }
  after();
  return out;
}

/** `work`, then `after` whether it failed or not (async). */
export async function finallyBothAsync<T>(work: () => Promise<T>, after: () => Promise<void>, message: string): Promise<T> {
  let out: T;
  try {
    out = await work();
  } catch (e) {
    try {
      await after();
    } catch (c) {
      throw new AggregateError([e, c], message);
    }
    throw e;
  }
  await after();
  return out;
}

/** `work`, and `undo` only when it failed. */
export function undoOnFailure<T>(work: () => T, undo: () => void, message: string): T {
  try {
    return work();
  } catch (e) {
    try {
      undo();
    } catch (c) {
      throw new AggregateError([e, c], message);
    }
    throw e;
  }
}

/** `work`, and `undo` only when it failed (async). */
export async function undoOnFailureAsync<T>(work: () => Promise<T>, undo: () => Promise<void>, message: string): Promise<T> {
  try {
    return await work();
  } catch (e) {
    try {
      await undo();
    } catch (c) {
      throw new AggregateError([e, c], message);
    }
    throw e;
  }
}
