// Expo's own configuration, and one more kind of file bundled as it is: the 3D body (ADR 0067).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('bin');
module.exports = config;
