/** Does a job in parts of a few milliseconds with room for a frame between them, until `more` says it is done; stops with the returned function. */
export function inParts(more: (ms: number) => boolean): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const part = () => {
    if (!more(6)) timer = setTimeout(part, 10);
  };
  timer = setTimeout(part, 0);
  return () => clearTimeout(timer);
}
