import { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Begin } from '../../../../../features/swolegpt/Begin';
import { Refused, Saved, Saving } from '../../../../../features/swolegpt/Ended';
import { Meals } from '../../../../../features/swolegpt/Meals';
import { Review } from '../../../../../features/swolegpt/Review';
import { OnlyIfOpen } from '../../../../../features/swolegpt/access';
import { useImportAccess, useReturned, useSwoleGpt } from '../../../../../features/swolegpt/data';
import { deviceTimeZone } from '../../../../../features/routines/form';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../../ui/Button';
import { PageNote } from '../../../../../ui/PageNote';
import { Screen } from '../../../../../ui/Screen';
import { Skeleton } from '../../../../../ui/Skeleton';
import { whyFailed } from '../../../../../ui/notice/notSaved';

/** Bringing a SwoleGPT account over (docs/features/swolegpt-import.md): the page is whatever the import is at. */
export default function SwoleGptPage() {
  return (
    <OnlyIfOpen>
      <Import />
    </OnlyIfOpen>
  );
}

function Import() {
  const t = useTheme();
  const q = useSwoleGpt();
  const open = useImportAccess().data === 'open';
  const params = useLocalSearchParams<{ zone?: string; state?: string; code?: string; error?: string }>();
  const [again, setAgain] = useState(false);
  // Opened by the sign-in's own link: the phone had closed the app meanwhile.
  const { mutate: finish, ...returned } = useReturned();
  const cold = useRef(!!(params.code || params.error));
  useEffect(() => {
    if (cold.current) finish(params);
    cold.current = false;
  }, [finish, params]);

  const view = q.data;
  // Bringing more over ends with the next import.
  const state = view?.state;
  useEffect(() => {
    if (state && state !== 'saved') setAgain(false);
  }, [state]);
  if (!view || returned.isPending)
    return (
      <Screen title="SwoleGPT">
        {q.isError && !returned.isPending ? (
          <>
            <PageNote>{whyFailed(q.error)}</PageNote>
            <GhostButton label="Try again" onPress={() => void q.refetch()} />
          </>
        ) : (
          <Skeleton width="100%" height={t.size.skeleton.sheet} />
        )}
      </Screen>
    );
  if (view.state === 'start' || (view.state === 'saved' && again && open)) return <Begin zone={params.zone ?? view.timeZone ?? deviceTimeZone()} problem={returned.error ? whyFailed(returned.error) : null} />;
  if (view.state === 'meals') return <Meals view={view} />;
  if (view.state === 'review') return <Review review={view.review} failure={view.failure} />;
  if (view.state === 'refused') return <Refused view={view} />;
  if (view.state === 'saving') return <Saving />;
  return <Saved view={view} onAgain={open ? () => setAgain(true) : null} />;
}
