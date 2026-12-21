import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Platform, ToastAndroid } from 'react-native';
import { getFirebaseAuthInstance } from '../config/firebase';
import type { SavedPanoramaItem } from '../types';
import { canPublish, publishPanorama } from './community';
import { loadPreferences, setPreference } from './preferences';

// Settings > Manage account > New panoramas. "Everyone" posts each finished scan to the community.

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

let queue: Promise<void> = Promise.resolve();

/** Post newly finished scans when the signed-in user chose "Everyone". Never throws. */
export function autoPublish(items: SavedPanoramaItem[]): Promise<void> {
  queue = queue.then(async () => {
    const { autoPublishUid } = await loadPreferences();
    for (const item of items) {
      const uid = getFirebaseAuthInstance()?.currentUser?.uid;
      if (!uid || uid !== autoPublishUid || !canPublish(item)) continue;
      try {
        if (!(await claim(item.jobId))) continue;
        await publishPanorama(item, { title: item.title, description: '', category: 'all' });
        if (Platform.OS === 'android') ToastAndroid.show('Posted to the community', ToastAndroid.LONG);
      } catch {
        Alert.alert(
          'Not posted to the community',
          'Your new 360° is saved in your Library. To post it, open its menu there and choose Publish to Community.'
        );
      }
    }
  }).catch(() => {});
  return queue;
}
