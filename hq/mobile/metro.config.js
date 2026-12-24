const fs = require('fs');
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Seeing the Android look in a browser, for development only: `npm run web:android` draws every `.android` file on the
// web build, with stand-ins from dev/ for what only a phone can draw. Without that variable, and in every app build,
// nothing here does anything.
if (process.env.EXPO_PUBLIC_LOOK === 'android') {
  const src = path.join(__dirname, 'src') + path.sep;
  const dev = path.join(__dirname, 'dev') + path.sep;
  const standIn = { 'expo-router/native-tabs': `${dev}native-tabs.tsx`, 'react-native-safe-area-context': `${dev}safe-area.ts`, '@expo/ui/jetpack-compose': `${dev}compose.tsx` };
  config.resolver.resolveRequest = (context, name, platform) => {
    if (platform === 'web' && standIn[name] && context.originModulePath.startsWith(src)) return { type: 'sourceFile', filePath: standIn[name] };
    const found = context.resolveRequest(context, name, platform);
    if (platform === 'web' && found.type === 'sourceFile' && found.filePath.startsWith(src)) {
      const twin = found.filePath.replace(/(?:\.web)?(\.tsx?)$/, '.android$1');
      if (twin !== found.filePath && fs.existsSync(twin)) return { type: 'sourceFile', filePath: twin };
    }
    return found;
  };
}

module.exports = config;
