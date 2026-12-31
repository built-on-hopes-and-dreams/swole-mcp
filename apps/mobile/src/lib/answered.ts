/** `run` with an end: rejects, and aborts it, when it has no answer in time: the phone's HTTP client waits for ever on a connection that went quiet. */
export async function answered<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const c = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(c.signal),
      new Promise<never>((_, no) => {
        timer = setTimeout(() => {
          no(new Error('no answer in time'));
          c.abort();
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
