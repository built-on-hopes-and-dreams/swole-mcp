import type { ReactNode } from 'react';
import { Redirect, router } from 'expo-router';
import { useTheme } from '../../theme/ThemeProvider';
import { Screen } from '../../ui/Screen';
import { Skeleton } from '../../ui/Skeleton';
import type { TileItem } from '../../ui/TileGrid';
import { useImportAccess } from './data';

/** The import's tile on Profile, or none: it is there only once the server has said that they may (ADR 0117). */
export function useImportTile(): TileItem[] {
  const access = useImportAccess().data;
  if (access !== 'open' && access !== 'undo') return [];
  return [{ key: 'swolegpt', glyph: 'dumbbell', title: 'SwoleGPT', onPress: () => router.push('/profile/swolegpt') }];
}

/** The import's page for those it is open to. Anyone else a link brought here goes Home, and the wait for the answer doesn't name it. */
export function OnlyIfOpen({ children }: { children: ReactNode }) {
  const t = useTheme();
  const { data: access, isError, isPaused } = useImportAccess();
  if (access === 'open' || access === 'undo') return children;
  if (access === 'none' || isError || isPaused) return <Redirect href="/" />;
  return (
    <Screen>
      <Skeleton width="100%" height={t.size.skeleton.sheet} />
    </Screen>
  );
}
