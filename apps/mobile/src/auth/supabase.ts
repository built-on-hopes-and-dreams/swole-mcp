import 'react-native-url-polyfill/auto';
import '../lib/crypto-polyfill';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import Storage from 'expo-sqlite/kv-store';
import { createClient } from '@supabase/supabase-js';
import { onReconnect } from '../lib/connection';
import { env } from '../lib/env';
import { renewalFetch, renewOnReconnect } from './renewal';
import { createSessionStore, type SecureSlot } from './sessionStore';
import { verdictFetch } from './verdict';

/** Session lives in the OS keystore (device-level, not per-user: it *decides* the user). */
export const SESSION_STORAGE_KEY = 'swole.auth';

const slot = (key: string, options?: SecureStore.SecureStoreOptions): SecureSlot => ({
  get: () => SecureStore.getItem(key, options),
  set: (value) => SecureStore.setItem(key, value, options),
  remove: () => SecureStore.deleteItemAsync(key, options),
});

export const sessionStore = createSessionStore({
  key: SESSION_STORAGE_KEY,
  slots: [slot(SESSION_STORAGE_KEY), slot(`${SESSION_STORAGE_KEY}.copy`, { keychainService: 'swole.auth.copy' })],
  probe: slot('swole.auth.probe', { keychainService: 'swole.auth.probe' }),
  other: slot,
  plain: Storage,
});

export const supabase = createClient(env.supabaseUrl, env.supabasePublishableKey, {
  global: { fetch: verdictFetch(renewalFetch((input, init) => fetch(input, init), onReconnect)) },
  auth: {
    storage: sessionStore,
    storageKey: SESSION_STORAGE_KEY,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // OAuth returns ?code=… which we exchange on-device (https://supabase.com/docs/guides/auth/sessions/pkce-flow).
    flowType: 'pkce',
  },
});

renewOnReconnect(supabase.auth, onReconnect);

// Refresh tokens only while foregrounded (https://supabase.com/docs/reference/javascript/auth-startautorefresh).
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
