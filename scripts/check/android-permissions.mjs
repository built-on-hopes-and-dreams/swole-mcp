/**
 * What the app's Android manifest asks for (ADR 0059), read from the manifest Expo's prebuild writes
 * (`expo config --type introspect`: the Expo template's manifest with every config plugin applied),
 * so the check sees what `npm run android:local` and an EAS build compile, not what app.json seems
 * to say.
 *
 * - The release manifest asks for no overlay (SYSTEM_ALERT_WINDOW). The Expo template's main
 *   manifest declares it for React Native's dev tools (the perf monitor and the dev menu draw over
 *   other apps), which run only in debug builds; the template's src/debug manifest declares it
 *   again, and a debug manifest outranks main in the manifest merger, so debug keeps it. The app
 *   never draws over other apps.
 * - No permission a feature of the app needs is blocked. A plugin option such as expo-image-picker's
 *   `cameraPermission: false` blocks the permission for every library (tools:node="remove" outranks a
 *   library's own manifest), which took CAMERA from expo-camera: scans and photos could never ask.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

/** Not in the release manifest, and why. */
export const BLOCKED = {
  'android.permission.SYSTEM_ALERT_WINDOW': 'only React Native’s and the Expo dev menu’s debug tools draw over other apps; the debug manifest keeps it for them',
};

/** Never blocked: the features that ask for them at run time. */
export const NEEDED = {
  'android.permission.CAMERA': 'expo-camera: food barcode and label scans, progress photos, a friend’s QR code',
  'android.permission.INTERNET': 'the API, Supabase and the catalogue',
};

/** The uses-permission entries of an introspected manifest: what it asks for and what it removes. */
export function manifestPermissions(manifest) {
  const entries = manifest?.manifest?.['uses-permission'] ?? [];
  const asked = new Set();
  const removed = new Set();
  for (const e of entries) {
    const name = e.$?.['android:name'];
    if (!name) continue;
    (e.$['tools:node'] === 'remove' ? removed : asked).add(name);
  }
  for (const name of removed) asked.delete(name);
  return { asked, removed };
}

/** What breaks the rules above, in words; empty when none. */
export function permissionProblems({ asked, removed }) {
  const problems = [];
  for (const [name, why] of Object.entries(BLOCKED)) {
    if (asked.has(name) || !removed.has(name)) problems.push(`${name} must be blocked in the release manifest (android.blockedPermissions in app.json): ${why}`);
  }
  for (const [name, why] of Object.entries(NEEDED)) {
    if (removed.has(name)) problems.push(`${name} is blocked, but ${why} need it: find the plugin option that blocks it (tools:node="remove")`);
    else if (!asked.has(name)) problems.push(`${name} is not asked for, but ${why} need it`);
  }
  return problems;
}

/** The app's manifest as Expo's prebuild writes it. */
export function appManifest(root) {
  const app = join(root, 'apps/mobile');
  const expo = join(root, 'node_modules/expo/bin/cli');
  const out = execFileSync(process.execPath, [expo, 'config', '--type', 'introspect', '--json'], { cwd: app, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1' } });
  return JSON.parse(out)._internal.modResults.android.manifest;
}
