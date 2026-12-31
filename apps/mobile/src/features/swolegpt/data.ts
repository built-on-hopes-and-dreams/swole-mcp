import { useEffect, useRef } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { z } from 'zod';
import { SWOLEGPT_APP_LINK, SWOLEGPT_CLOSED, swoleGptAccessSchema, swoleGptChangesSchema, swoleGptStartedSchema, swoleGptViewSchema, type SwoleGptMeal, type SwoleGptSave, type SwoleGptView } from '@swole/shared';
import { api, json } from '../../api/client';
import { ApiError } from '../../api/request';
import { useUserScope } from '../../user/UserScope';

/**
 * Bringing a SwoleGPT account over (docs/features/swolegpt-import.md). Everything about it lives on the server: the
 * app reads where it is, and each step answers with that or is refused with a reason to show.
 */
const KEY = ['swolegpt'] as const;
const CHANGES = ['swolegpt-changes'] as const;
const ACCESS = ['swolegpt-access'] as const;
const SAVING_MS = 2000;
/** What a save or an undo answers: it goes on, and the view tells when it is over. */
const underWay = z.object({ state: z.literal('saving') });

/** What they may do here, as the server last said: it is kept with what the app has read, and nothing until it has answered once. */
export const useImportAccess = () => useQuery({ queryKey: ACCESS, queryFn: async () => (await api('/v1/swolegpt/access', swoleGptAccessSchema)).access, refetchOnMount: 'always' });

export function useSwoleGpt() {
  const { engine } = useUserScope();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: () => api('/v1/swolegpt', swoleGptViewSchema), refetchOnMount: 'always', refetchInterval: (query) => (query.state.data?.state === 'saving' ? SAVING_MS : false) });
  // Saved or undone: their training and food are read again at once.
  const state = q.data?.state;
  const was = useRef(state);
  useEffect(() => {
    if (was.current === 'saving' && state !== 'saving') void engine.sync();
    was.current = state;
  }, [state, engine]);
  // No longer open to them, or nothing left to undo: what they may do is asked again, and the page goes by it.
  const shut = q.error instanceof ApiError && q.error.code === SWOLEGPT_CLOSED;
  useEffect(() => {
    if (shut) void qc.invalidateQueries({ queryKey: ACCESS });
  }, [shut, qc]);
  return q;
}

/** What SwoleGPT's sign-in came back with: `state` and `code`, or why there is none. */
export interface Returned {
  state?: string;
  code?: string;
  error?: string;
}
export const returnedBy = (url: string): Returned => {
  const q = Linking.parse(url).queryParams ?? {};
  const word = (v: unknown) => (typeof v === 'string' ? v : undefined);
  return { state: word(q.state), code: word(q.code), error: word(q.error) };
};

const finish = async (back: Returned): Promise<SwoleGptView> => {
  if (back.error === 'access_denied') throw new ApiError(409, 'SwoleGPT wasn’t allowed to share your records, so nothing was read.');
  if (!back.state || !back.code) throw new ApiError(409, 'SwoleGPT’s sign-in didn’t finish. Try again.');
  return api('/v1/swolegpt/finish', swoleGptViewSchema, json('POST', { state: back.state, code: back.code }));
};

/** One step of the import; where it is afterwards is shown at once. Null: they closed it, and nothing changed. */
const useStep = <V>(run: (v: V) => Promise<SwoleGptView | null>) => {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['swolegpt', 'step'],
    mutationFn: async (v: V) => {
      const next = await run(v);
      if (!next) return;
      await qc.cancelQueries({ queryKey: KEY });
      qc.removeQueries({ queryKey: CHANGES });
      qc.setQueryData<SwoleGptView>(KEY, next);
    },
    // A refusal can mean that it moved on elsewhere (another phone, a save under way).
    onError: () => Promise.all([KEY, ACCESS].map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
};

/** Signs in to SwoleGPT in the browser, and reads the account. */
export function useSignIn() {
  const { engine } = useUserScope();
  return useStep(async (timeZone: string) => {
    // An agreement given just now has to be there first.
    await engine.sync();
    const { url } = await api('/v1/swolegpt/start', swoleGptStartedSchema, json('POST', { timeZone }));
    const back = await WebBrowser.openAuthSessionAsync(url, SWOLEGPT_APP_LINK);
    return back.type === 'success' ? finish(returnedBy(back.url)) : null;
  });
}
/** The same, when the phone closed Swole while the browser was open and the link opened it again. */
export const useReturned = () => useStep(finish);
export const usePickMeals = () => useStep((meals: Partial<Record<SwoleGptMeal, string>>) => api('/v1/swolegpt/meals', swoleGptViewSchema, json('PUT', { meals })));
export const useSaveImport = () => useStep((choices: SwoleGptSave) => api('/v1/swolegpt/save', underWay, json('POST', choices)));
export const useUndoImport = () => useStep(() => api('/v1/swolegpt/undo', underWay, { method: 'POST' }));
export const useGiveUp = () => useStep(() => api('/v1/swolegpt', swoleGptViewSchema, { method: 'DELETE' }));

/** Each place a rule was used, a page at a time. */
export const useChanges = (rule: string) =>
  useInfiniteQuery({
    queryKey: [...CHANGES, rule],
    queryFn: ({ pageParam }) => api(`/v1/swolegpt/changes?rule=${encodeURIComponent(rule)}&from=${pageParam}`, swoleGptChangesSchema),
    initialPageParam: 0,
    getNextPageParam: (page) => page.next ?? undefined,
  });
