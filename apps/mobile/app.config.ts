import type { ConfigContext, ExpoConfig } from 'expo/config';

// Extends app.json with values CI injects (see docs/ci-cd.md).
export default ({ config }: ConfigContext): ExpoConfig => {
  const projectId = process.env.EXPO_PROJECT_ID?.trim();
  const buildNumber = Number(process.env.APP_BUILD_NUMBER);
  return {
    ...config,
    name: config.name ?? 'Swole',
    slug: config.slug ?? 'swole-mcp',
    // Native fingerprint decides whether an OTA update is compatible with an installed build.
    runtimeVersion: { policy: 'fingerprint' },
    android: {
      ...config.android,
      versionCode: Number.isInteger(buildNumber) && buildNumber > 0 ? buildNumber : 1,
    },
    ...(projectId && {
      updates: { url: `https://u.expo.dev/${projectId}` },
      extra: { ...config.extra, eas: { projectId } },
    }),
  };
};
