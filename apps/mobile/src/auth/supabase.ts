import 'react-native-url-polyfill/auto';
import '../lib/crypto-polyfill';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createClient, type SupportedStorage } from '@supabase/supabase-js';
import { env } from '../lib/env';

/** Session lives in the OS keystore (device-level, not per-user: it *decides* the user). */
export const SESSION_STORAGE_KEY = 'swole.auth';

const secureStorage: SupportedStorage = {
  getItem: (key) => SecureStore.getItem(key),
  setItem: (key, value) => SecureStore.setItem(key, value),
  removeItem: (key) => SecureStore.deleteItemAsync(key),
};

export const supabase = createClient(env.supabaseUrl, env.supabasePublishableKey, {
  auth: {
    storage: secureStorage,
    storageKey: SESSION_STORAGE_KEY,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // OAuth returns ?code=… which we exchange on-device (https://supabase.com/docs/guides/auth/sessions/pkce-flow).
    flowType: 'pkce',
  },
});

// Refresh tokens only while foregrounded (https://supabase.com/docs/reference/javascript/auth-startautorefresh).
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
