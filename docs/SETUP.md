# Setup for app developers

For someone working on the mobile app. You don't need Modal, Play Console or Python for this.

## 1. What to install

- Node.js 24 and Git
- Android Studio, with an Android SDK and either an emulator or a phone with USB debugging on
- JDK 17 or newer (the one inside Android Studio works)

## 2. Get the code

Work from `play-swap`. `main` is older.

```bash
git clone https://github.com/vjshriram157/Boring---360-.git
cd Boring---360-
git checkout play-swap
git checkout -b feat/virtual-tours
cd mobile
npm ci
npx tsc --noEmit
```

On Windows, clone into a short path such as `C:\b360`. Long paths break the Android build.

## 3. Run the app

Expo Go does not work, because the app has its own native modules. Build the **Lab** version, which installs beside the real app and needs no private files.

```powershell
$env:APP_VARIANT = 'lab'
$env:EXPO_PUBLIC_APP_VARIANT = 'lab'
npx expo run:android
```

After the first build, `npx expo start` is enough unless you add a native package.

On the first screen, tick the privacy box and choose **Continue as Guest / Offline Demo**.

| Works as a guest | Needs something from Vijay |
|---|---|
| All screens, the Library, the 360° viewer, local storage | Google or email sign-in (`mobile/.env.local`) |
| Building and viewing tours on the phone | Community posts and publishing a tour |
| | Scanning (the address of the test scan server) |

Every scan costs the company money. Ask Vijay for a few finished 360° images to develop with.

## 4. Where things are

| Path | What it is |
|---|---|
| `mobile/App.tsx` | App state and which screen is shown |
| `mobile/src/components/` | Screens and shared UI (`ui.tsx`, `TabBar.tsx`) |
| `mobile/src/components/panoramaViewerHtml.ts` | The WebGL 360° viewer that runs inside a WebView |
| `mobile/src/components/PanoramaViewerModal.tsx` | The screen around the viewer and its messages |
| `mobile/src/services/collectionStorage.ts` | Saved panoramas on the phone |
| `mobile/src/services/community.ts` | Calls to the company server, including image upload |
| `mobile/src/types.ts`, `mobile/src/theme.ts` | Shared types, colours and fonts |
| `app.py`, `ai_stitcher/`, `modal_app.py` | The scan server: not part of app work |

Read `mobile/AGENTS.md` and `mobile/DESIGN.md` before you start. This is Expo SDK 58, so use the docs for that version.

## 5. Rules

- Work on your own branch and open a pull request into `play-swap`. Don't push to `main` or `play-swap`.
- Run `npx tsc --noEmit` before every pull request.
- Never commit passwords, keys, `.env.local`, `google-services.json`, `credentials.json` or a keystore.
- Don't deploy the scan server or upload builds to Play Console. Vijay does both.
- Ask before you change the app id, the version code, the scan screen or anything in `services/api.ts`.
