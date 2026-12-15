// Friend pushes on Android (ADR 0029). Expo's push service hands Android notifications to Firebase
// Cloud Messaging, which needs the Firebase project's google-services.json in the native build.
// The file is the owner's to download (Firebase console > Project settings > Your apps); until it
// is in apps/mobile, builds still work and the phone just gets no push token (the in-app list stays).
// Set on build: needs a native rebuild (npm run android:local -- --clean).
const fs = require('fs');
const path = require('path');

const FILE = './google-services.json';

module.exports = function withFirebaseMessaging(config) {
  const root = config._internal?.projectRoot ?? process.cwd();
  if (!fs.existsSync(path.join(root, FILE))) return config;
  return { ...config, android: { ...config.android, googleServicesFile: FILE } };
};
