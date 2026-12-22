import AsyncStorage from '@react-native-async-storage/async-storage';
import { PRIVACY_POLICY_URL } from '../config/appInfo';

const SLIDES_KEY = '@boring360/welcome_slides_seen';
const PRIVACY_KEY = '@boring360/privacy_accepted';

/** The welcome slides are for a fresh install only. */
export async function loadSlidesSeen(): Promise<boolean> {
  // When the phone cannot tell, do not stand in the way.
  return AsyncStorage.getItem(SLIDES_KEY).then((v) => v === '1', () => true);
}

export async function saveSlidesSeen(): Promise<void> {
  await AsyncStorage.setItem(SLIDES_KEY, '1').catch(() => {});
}

export async function loadPrivacyAccepted(): Promise<boolean> {
  return AsyncStorage.getItem(PRIVACY_KEY).then((v) => v !== null, () => false);
}

/** Keeps when, and to which policy, the user agreed. */
export async function savePrivacyAccepted(): Promise<void> {
  await AsyncStorage.setItem(
    PRIVACY_KEY,
    JSON.stringify({ policy: PRIVACY_POLICY_URL, at: new Date().toISOString() })
  ).catch(() => {});
}

const TOUR_INTRO_KEY = '@boring360/tour_intro_seen';

/** The cartoon virtual-tour intro plays the first time Virtual tours opens. */
export async function loadTourIntroSeen(): Promise<boolean> {
  return AsyncStorage.getItem(TOUR_INTRO_KEY).then((v) => v === '1', () => true);
}

export async function saveTourIntroSeen(): Promise<void> {
  await AsyncStorage.setItem(TOUR_INTRO_KEY, '1').catch(() => {});
}
