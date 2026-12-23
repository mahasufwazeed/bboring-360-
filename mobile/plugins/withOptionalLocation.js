// Asking for the approximate location ("Use my location" when posting) makes Google Play assume
// the app needs location hardware, which hides it from a few devices without any. Location is
// optional in Boring360: the place can always be typed. Declare that so no device drops out.
const { withAndroidManifest } = require('expo/config-plugins');

const OPTIONAL_FEATURES = ['android.hardware.location', 'android.hardware.location.network'];

module.exports = function withOptionalLocation(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const features = (manifest['uses-feature'] = manifest['uses-feature'] || []);
    for (const name of OPTIONAL_FEATURES) {
      const existing = features.find((f) => f.$['android:name'] === name);
      if (existing) existing.$['android:required'] = 'false';
      else features.push({ $: { 'android:name': name, 'android:required': 'false' } });
    }
    return cfg;
  });
};
