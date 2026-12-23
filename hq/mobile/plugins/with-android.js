const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins');

// What app.json has no setting for.
const withManifest = (config) =>
  withAndroidManifest(config, (c) => {
    // `orientation` in app.json holds the iPhone in portrait. On Android the app turns with the phone, as Google Play
    // asks of apps that also run on tablets and foldables.
    delete AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults).$['android:screenOrientation'];
    // Asking for the camera would otherwise make one a requirement, and Google Play would hide the app from devices
    // without it. Scanning is one way in; the address is another.
    const m = c.modResults.manifest;
    const names = ['android.hardware.camera', 'android.hardware.camera.autofocus'];
    m['uses-feature'] = [...(m['uses-feature'] ?? []).filter((f) => !names.includes(f.$['android:name'])), ...names.map((n) => ({ $: { 'android:name': n, 'android:required': 'false' } }))];
    return c;
  });

// Android 12 and later can play the splash icon. expo-splash-screen would hand the moving one to every Android, so the
// picture from app.json stays for the older ones and this goes beside it, under the same name.
const withMovingSplash = (config) =>
  withDangerousMod(config, [
    'android',
    async (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/drawable-anydpi-v31');
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.copyFile(path.join(c.modRequest.projectRoot, 'assets/splash-android.xml'), path.join(dir, 'splashscreen_logo.xml'));
      return c;
    },
  ]);

module.exports = (config) => withMovingSplash(withManifest(config));
