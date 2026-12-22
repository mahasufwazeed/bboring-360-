import { Alert, Platform } from 'react-native';
import { getBuildNumber } from 'react-native-device-info';
import SpInAppUpdates, { IAUUpdateKind } from 'sp-react-native-in-app-updates';

// When Google Play has a newer version of the app, say so every time the app is opened (started or
// brought back to the screen) until the user updates, with an Update button that runs Play's own
// updater inside the app. The user's choice of 21 Dec 2026: before that it was at most once a day.
// Play answers this only for copies installed from Play (internal testing included), so sideloaded
// test builds never see the popup, and Play offers a new release some time after it is published
// (usually within the hour).

/** Play reports the version code (for example 18); the library compares versions as x.y.z. */
const asVersion = (code: string | number) => `${Number(code) || 0}.0.0`;

let busy = false; // a check running or the popup on screen: never two at once

/** Check now and show the popup if Play has a newer version. Never throws. */
export async function promptForUpdate(): Promise<void> {
  if (Platform.OS !== 'android' || busy) return;
  busy = true;
  try {
    const updates = new SpInAppUpdates(false);
    const result = await updates.checkNeedsUpdate({
      curVersion: asVersion(getBuildNumber()),
      toSemverConverter: asVersion,
    });
    if (!result.shouldUpdate) {
      busy = false;
      return;
    }
    Alert.alert(
      'Update available',
      'A new version of Boring360 is ready, with fixes and new features. Update now? It takes about a minute.',
      [
        { text: 'Later', style: 'cancel', onPress: () => { busy = false; } },
        {
          text: 'Update',
          onPress: () => {
            busy = false;
            updates.startUpdate({ updateType: IAUUpdateKind.IMMEDIATE }).catch(() => {});
          },
        },
      ],
      { cancelable: true, onDismiss: () => { busy = false; } }
    );
  } catch {
    // No Play Store, no network, or not installed from Play: try again next time the app opens.
    busy = false;
  }
}
