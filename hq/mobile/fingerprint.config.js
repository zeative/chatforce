// What makes an installed app too old for an update, so that it needs a new APK (scripts/release.mjs). Expo's own list,
// less what only the JavaScript reads and what no build depends on.
/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  sourceSkips: [
    'ExpoConfigVersions',
    'ExpoConfigRuntimeVersionIfString',
    'ExpoConfigExtraSection',
    'EasJson',
    'Easignore',
    'AutolinkingConfigPaths',
    'GitIgnore',
    'PackageJsonScriptsAll',
  ],
  // plugins/with-android.js copies it into the app.
  extraSources: [{ type: 'file', filePath: 'assets/splash-android.xml', reasons: ['splash'] }],
};
