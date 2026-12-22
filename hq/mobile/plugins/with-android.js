const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

// What app.json has no setting for.
module.exports = (config) =>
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
