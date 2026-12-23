/**
 * The native root view paints behind every screen (launch, fades, a frame with nothing drawn), so it
 * follows the active theme's canvas (https://docs.expo.dev/versions/latest/sdk/system-ui/; app.json
 * sets the same colour natively for the moment before JavaScript runs).
 *
 * That view belongs to the Android Activity, which exists only while the app is in the foreground.
 * After Back sends the app to the launcher, React can mount again before the new Activity is
 * resumed, and expo-system-ui then rejects with "The current activity is no longer available"
 * (smoke test 2, ADR 0059). So the colour is set when the app is active: at once if it is, else on
 * its next turn to active. A failure then is a real one and is reported, never dropped.
 */
export interface AppStateLike {
  /** React Native's AppState: null or undefined until native has said. */
  currentState: string | null | undefined;
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
}

export function followRootBackground(color: string, o: { appState: AppStateLike; set: (color: string) => Promise<void>; report: (e: unknown) => void }): () => void {
  const apply = () => {
    o.set(color).catch(o.report);
  };
  if (o.appState.currentState === 'active') {
    apply();
    return () => {};
  }
  const sub = o.appState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    sub.remove();
    apply();
  });
  return () => sub.remove();
}
