import AsyncStorage from '@react-native-async-storage/async-storage';

/** User-facing app settings shown on the Profile tab. */
export interface AppPreferences {
  /** Vibrate when a shot is taken (and on the "outside the box" warning). */
  hapticCues: boolean;
  /** Short instruction line under the capture box. */
  captureHints: boolean;
  /** The account that posts every new scan to the community, if any. See autoPublish.ts. */
  autoPublishUid: string | null;
  /** The animated "How to scan" steps were played before a scan. */
  scanGuideSeen: boolean;
  /** One fact or scanning tip a day as a notification. See dailyTips.ts. */
  dailyTips: boolean;
}

const STORAGE_KEY = '@boring360/preferences';

const DEFAULTS: AppPreferences = {
  hapticCues: true,
  captureHints: true,
  autoPublishUid: null,
  scanGuideSeen: false,
  dailyTips: true,
};

// Kept in memory so the capture screen can read it synchronously on every shot.
let current: AppPreferences = { ...DEFAULTS };
const listeners = new Set<(prefs: AppPreferences) => void>();

export function getPreferences(): AppPreferences {
  return current;
}

export async function loadPreferences(): Promise<AppPreferences> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) current = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<AppPreferences>) };
  } catch {
    current = { ...DEFAULTS };
  }
  listeners.forEach((fn) => fn(current));
  return current;
}

export async function setPreference<K extends keyof AppPreferences>(
  key: K,
  value: AppPreferences[K]
): Promise<AppPreferences> {
  current = { ...current, [key]: value };
  listeners.forEach((fn) => fn(current));
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(current)).catch(() => {});
  return current;
}

export function subscribePreferences(fn: (prefs: AppPreferences) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
