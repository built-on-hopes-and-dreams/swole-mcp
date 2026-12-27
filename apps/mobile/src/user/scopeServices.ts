/**
 * What a user's scope needs of the phone (user/scopeStores.ts ScopeServices): the live channel over
 * Supabase Realtime, the app's foreground and background, the screen reader, and the services that run
 * while the scope's screens are up.
 */
import { AccessibilityInfo, AppState } from 'react-native';
import { router } from 'expo-router';
import { supabase } from '../auth/supabase';
import { startSync } from '../data/open';
import { appForeground, supabaseLiveTransport } from '../data/liveSupabase';
import { startPhotoQueue } from '../features/photos/service';
import { startMediaQueue } from '../features/media/service';
import { startHealthSync } from '../features/health/service';
import { registerBackgroundTask } from '../features/background/task';
import { endLifestyleSession } from '../features/lifestyle/session';
import type { ScopeServices } from './scopeStores';

export const scopeServices: ScopeServices = {
  live: { transport: supabaseLiveTransport(supabase), foreground: appForeground },
  onBackground: (fn) => {
    const sub = AppState.addEventListener('change', (s) => s !== 'active' && fn());
    return () => sub.remove();
  },
  announce: (text) => AccessibilityInfo.announceForAccessibility(text),
  openRefusals: () => router.navigate('/'),
  start(engine) {
    const stopSync = startSync(engine);
    // Progress photos upload on their own queue, beside the outbox (lifestyle 2.4).
    const stopPhotos = startPhotoQueue(engine);
    // A workout's own photos and videos, once no workout is running (ADR 0088).
    const stopMedia = startMediaQueue(engine);
    // Health Connect or Apple Health: an import on every foreground, writes after changes (lifestyle 2.8).
    const stopHealth = startHealthSync(engine);
    // The OS wakes the app now and then for the signed-in user (stacks, imports, reminders, a sync).
    void registerBackgroundTask().catch((e: unknown) => console.warn('background: register failed', e));
    return () => {
      endLifestyleSession();
      stopHealth();
      stopMedia();
      stopPhotos();
      stopSync();
    };
  },
};
