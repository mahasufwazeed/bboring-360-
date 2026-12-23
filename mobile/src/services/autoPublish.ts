import AsyncStorage from '@react-native-async-storage/async-storage';
import { getFirebaseAuthInstance } from '../config/firebase';
import type { SavedPanoramaItem } from '../types';
import { canPublish } from './community';
import { loadPreferences, setPreference } from './preferences';

// Settings > Manage account > New panoramas. "Everyone" offers each finished scan for the community,
// asking for its place and category first.

const DONE_KEY = '@boring360/auto_published_v1';
const DONE_LIMIT = 100;

/** The choice belongs to the account, so the next person to sign in on this phone starts private. */
export async function setAutoPublish(uid: string, everyone: boolean): Promise<void> {
  await setPreference('autoPublishUid', everyone ? uid : null);
}

/** Remember the scan before posting it, so no scan is ever posted twice. False when already done. */
async function claim(jobId: string): Promise<boolean> {
  let done: string[] = [];
  try {
    const parsed: unknown = JSON.parse((await AsyncStorage.getItem(DONE_KEY)) ?? '[]');
    if (Array.isArray(parsed)) done = parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    // Unreadable list: start a new one.
  }
  if (done.includes(jobId)) return false;
  await AsyncStorage.setItem(DONE_KEY, JSON.stringify([jobId, ...done].slice(0, DONE_LIMIT)));
  return true;
}

/**
 * Shows the publish sheet for a new scan, so the user adds its place and category, and resolves
 * once the sheet closes. The app registers it; without one, new scans stay in the Library.
 */
type NewScanPrompt = (item: SavedPanoramaItem) => Promise<void>;

let prompt: NewScanPrompt | null = null;

export function setNewScanPrompt(next: NewScanPrompt | null): void {
  prompt = next;
}

let queue: Promise<void> = Promise.resolve();

/**
 * Offer newly finished scans for posting when the signed-in user chose "Everyone", one sheet at a
 * time. Each scan is offered once: "Not now" leaves it in the Library. Never throws.
 */
export function autoPublish(items: SavedPanoramaItem[]): Promise<void> {
  queue = queue
    .then(async () => {
      const { autoPublishUid } = await loadPreferences();
      for (const item of items) {
        const uid = getFirebaseAuthInstance()?.currentUser?.uid;
        const show = prompt;
        if (!show || !uid || uid !== autoPublishUid || !canPublish(item)) continue;
        try {
          if (!(await claim(item.jobId))) continue;
          await show(item);
        } catch {
          // The sheet shows its own errors; a scan it never showed is still in the Library.
        }
      }
    })
    .catch(() => {});
  return queue;
}
