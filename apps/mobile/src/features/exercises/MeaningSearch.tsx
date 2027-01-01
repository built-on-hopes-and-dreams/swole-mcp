import { createContext, use, useCallback, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { vectorPackSchema, type VectorPack } from '@swole/shared';
import { useUserScope } from '../../user/UserScope';
import { useExercises } from './catalog';
import type { LibraryExercise } from './library';
import { checkAgreement, createMeaningStore, embedOwnExercises, embedSaved, type Embedder, type MeaningIndex, type MeaningStore } from './meaning';
import { embedOwnFoods } from '../../data/foodMeaning';

/** The catalogue vectors built into the app (scripts/catalog/vectors.ts). Read once, on first use; a bad pack throws. */
let bundled: VectorPack | undefined;
export function loadBundledVectors(): VectorPack {
  if (bundled === undefined) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    bundled = vectorPackSchema.parse(require('./catalog-vectors.json'));
  }
  return bundled;
}

interface Meaning {
  store: MeaningStore;
  /** Set once the model has loaded and gives the server's vectors for the probes. */
  embedder: Embedder | null;
}

const MeaningContext = createContext<Meaning | null>(null);

/**
 * The meaning model for the signed-in user (form fill, own foods; exercise search needs none, ADR 0118). `embedder` is it
 * once it is ready, or null (not downloaded, not supported). The model is
 * used only after it agrees with the server's vectors on the shipped probes; meanwhile and on
 * disagreement, nothing waits for it.
 */
export function MeaningProvider({ embedder, children }: PropsWithChildren<{ embedder: Embedder | null }>) {
  const { engine } = useUserScope();
  const pack = loadBundledVectors();
  const store = useMemo(() => createMeaningStore(engine), [engine]);
  const [agreed, setAgreed] = useState<Embedder | null>(null);
  const all = useExercises();

  useEffect(() => {
    setAgreed(null);
    if (!embedder || !pack) return;
    let live = true;
    checkAgreement(pack, embedder)
      .then((bad) => {
        if (!live) return;
        if (bad.length) console.warn('[meaning] phone model disagrees with the shipped vectors; meaning search off:', bad);
        else setAgreed(embedder);
      })
      .catch((e: unknown) => console.warn('[meaning] agreement check failed; meaning search off:', e));
    return () => {
      live = false;
    };
  }, [embedder, pack]);

  // Own exercises are embedded as they are saved (useEmbedOnSave); this pass catches any that
  // came from another phone or were saved before the model was ready.
  useEffect(() => {
    if (!agreed) return;
    const ac = new AbortController();
    embedOwnExercises(store, all, agreed, ac.signal).catch((e: unknown) => console.warn('[meaning] embedding own exercises failed:', e));
    return () => ac.abort();
  }, [agreed, store, all]);

  const value = useMemo(() => ({ store, embedder: agreed }), [store, agreed]);
  return (
    <MeaningContext value={value}>
      <OwnFoodVectors />
      {children}
    </MeaningContext>
  );
}

/** The user's own foods kept embedded with the agreed model, so food search finds them by meaning too (lifestyle 2.5 layer 2). */
function OwnFoodVectors() {
  useOwnFoodVectors();
  return null;
}

/** The phone's MiniLM once it agrees with the shipped vectors, or null: meaning search beyond exercises (foods) embeds with it. */
export function useAgreedEmbedder(): Embedder | null {
  return use(MeaningContext)?.embedder ?? null;
}

/** The meaning index over the library and the agreed model, for jobs beyond search (the form fill). */
export function useMeaningTools(): { index: MeaningIndex | null; embedder: Embedder | null } {
  const meaning = use(MeaningContext);
  const all = useExercises();
  const embedder = meaning?.embedder ?? null;
  const index = useMemo(() => (embedder && meaning ? meaning.store.index(all) : null), [embedder, meaning, all]);
  return { index, embedder };
}

/**
 * Embeds an own exercise right after it is saved. Never awaited by the screen (navigation doesn't
 * wait, ADR 0003); with no model yet it does nothing and the background pass embeds it later.
 */
export function useEmbedOnSave(): (exercise: LibraryExercise) => void {
  const meaning = use(MeaningContext);
  return useCallback(
    (exercise: LibraryExercise) => {
      if (!meaning?.embedder) return;
      const { store, embedder } = meaning;
      // After navigation (ADR 0003): the store read waits until the JS thread is idle, past router.back().
      requestIdleCallback(() => {
        embedSaved(store, exercise, embedder).catch((e: unknown) => console.warn('[meaning] embedding the saved exercise failed:', e));
      });
    },
    [meaning],
  );
}

/** The tables whose change can leave an own food without a current vector. */
const OWN_FOOD_TABLES = ['foods', 'food_revisions'] as const;

/**
 * Keeps the user's own foods embedded (lifestyle 2.5 layer 2 covers them too): once the model agreed,
 * and again whenever a food is saved, renamed or arrives from another phone or an agent, the foods
 * without a current vector are embedded with the query's model. One pass at a time; stops with the
 * model or the session.
 */
function useOwnFoodVectors(): void {
  const { engine } = useUserScope();
  const embedder = useAgreedEmbedder();
  useEffect(() => {
    if (!embedder) return;
    const ac = new AbortController();
    let running: Promise<unknown> | null = null;
    let again = false;
    const pass = () => {
      if (ac.signal.aborted) return;
      if (running) {
        again = true;
        return;
      }
      running = embedOwnFoods(engine.sql, engine.owner, embedder, ac.signal)
        .catch((e: unknown) => console.warn('[meaning] embedding own foods failed:', e))
        .finally(() => {
          running = null;
          if (again) {
            again = false;
            pass();
          }
        });
    };
    pass();
    const off = engine.subscribe(OWN_FOOD_TABLES, pass);
    return () => {
      ac.abort();
      off();
    };
  }, [engine, embedder]);
}
