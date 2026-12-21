// Dynamic config layered over app.json.
// google-services.json is gitignored, so EAS Build never receives it with the project upload.
// On EAS, it is provided as the `GOOGLE_SERVICES_JSON` file environment variable (secret);
// locally, the existing ./google-services.json from app.json is used.
//
// APP_VARIANT=lab (the "lab" EAS profile) builds "Boring360 Lab": a separate app id, so it installs
// next to the real app instead of replacing it. google-services.json only lists the main package,
// so the lab build ships without it (no push notifications / native Google sign-in; use guest or
// email login there).
const IS_LAB = process.env.APP_VARIANT === 'lab';
const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

// expo-camera's barcode and document scanners (Google ML Kit, ~5.6 MB) are unused. Its config
// plugin only switches off the barcode scanner, and only when expo-camera is built from source
// (package.json expo.autolinking.android.buildFromSource), because the precompiled module ignores
// the switch. This also switches off the document scanner.
const withoutCameraScanners = (cfg) =>
  withGradleProperties(cfg, (c) => {
    const key = 'expo.camera.document-scanner-enabled';
    c.modResults = c.modResults.filter((p) => !(p.type === 'property' && p.key === key));
    c.modResults.push({ type: 'property', key, value: 'false' });
    return c;
  });

// Windows stops at 260 characters in a file path, and the C++ build of the Lab app goes past that
// inside the project folder. Build it in a short folder instead. Lab builds on Windows only.
const withShortWindowsBuildPath = (cfg) => {
  if (!IS_LAB || process.platform !== 'win32') return cfg;
  const withPathLimit = withGradleProperties(cfg, (c) => {
    // Expo raises this to 1024; below 260, CMake shortens the long paths itself.
    const key = 'expo.android.cmakeObjectPathMax';
    c.modResults = c.modResults.filter((p) => !(p.type === 'property' && p.key === key));
    c.modResults.push({ type: 'property', key, value: '240' });
    return c;
  });
  return withAppBuildGradle(withPathLimit, (c) => {
    if (c.modResults.contents.includes('buildStagingDirectory')) return c;
    const patched = c.modResults.contents.replace(
      /^android \{[^\S\n]*\r?\n/m,
      (open) =>
        `${open}    externalNativeBuild {\n        cmake {\n            buildStagingDirectory "C:/b360cx"\n        }\n    }\n`,
    );
    if (patched === c.modResults.contents) throw new Error('No "android {" block in app/build.gradle');
    c.modResults.contents = patched;
    return c;
  });
};

module.exports = ({ config }) =>
  withShortWindowsBuildPath(withoutCameraScanners(buildConfig({ config })));

function buildConfig({ config }) {
  // Black/white theme (the Lab look, used by every build since 2026-12-06; see
  // src/config/variant.ts LAB_UI): pure black splash / window background. The stock splash logo
  // has a see-through "B" (it relied on the green background), so this uses a copy with the B
  // filled in brand dark green, otherwise it would show as a black B on black.
  const plugins = (config.plugins || []).map((p) => {
    if (Array.isArray(p) && p[0] === 'expo-splash-screen') {
      return [p[0], { ...p[1], image: './assets/lab-splash-icon.png', backgroundColor: '#000000' }];
    }
    // HTTPS only in the main app. The Lab build keeps plain HTTP for local test servers
    // entered in its Studio Server URL setting.
    if (IS_LAB && Array.isArray(p) && p[0] === 'expo-build-properties') {
      return [p[0], { ...p[1], android: { ...p[1].android, usesCleartextTraffic: true } }];
    }
    return p;
  });
  if (IS_LAB) {
    const { googleServicesFile: _omit, ...android } = config.android;
    return {
      ...config,
      name: 'Boring360 Lab',
      scheme: ['boring360lab'],
      backgroundColor: '#000000',
      plugins,
      android: {
        ...android,
        package: 'com.vijayshriram.boring360.lab',
        // launcher icon keeps the brand green background so it matches the real logo
      },
      ios: { ...config.ios, bundleIdentifier: 'com.vijayshriram.boring360.lab' },
    };
  }
  return {
    ...config,
    backgroundColor: '#000000',
    plugins,
    android: {
      ...config.android,
      googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? config.android.googleServicesFile,
    },
  };
}
