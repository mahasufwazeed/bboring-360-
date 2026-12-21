import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { updateProfile } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { getFirebaseAuthInstance } from '../config/firebase';
import type { CaptureDraft, SavedPanoramaItem } from '../types';
import { renderAndRelease } from '../utils/imageManip';
import { fetchMyPosts, fetchProfileVisibility, forgetCommunitySession } from './community';
import { getPreferences } from './preferences';

export const MAX_NAME_LENGTH = 60;

function signedInUser() {
  const user = getFirebaseAuthInstance()?.currentUser;
  if (!user) throw new Error('You are not signed in. Sign in and try again.');
  return user;
}

/** Change the account name. The community server reads it from the next sign-in token. */
export async function updateDisplayName(name: string): Promise<void> {
  const user = signedInUser();
  await updateProfile(user, { displayName: name.trim() });
  // The name is already saved; a failed refresh only delays it in the community.
  await user.getIdToken(true).catch(() => {});
  forgetCommunitySession();
}

/** When this phone signed in, for "Signed-in devices". */
export function signedInSince(): Date | null {
  const time = getFirebaseAuthInstance()?.currentUser?.metadata.lastSignInTime;
  const date = time ? new Date(time) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

// --- Profile photo: kept on this phone only, there is no server storage for it yet. ---

const PHOTO_SIZE = 512;
const photoListeners = new Set<() => void>();

function photoDir(): Directory {
  return new Directory(Paths.document, 'profile');
}

function photoFiles(uid: string): File[] {
  if (Platform.OS === 'web') return [];
  try {
    const dir = photoDir();
    if (!dir.exists) return [];
    return dir.list().filter((e): e is File => e instanceof File && e.name.startsWith(`${uid}-`));
  } catch {
    return [];
  }
}

export function useProfilePhoto(uid: string | undefined): string | null {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setUri(uid ? (photoFiles(uid)[0]?.uri ?? null) : null);
    read();
    photoListeners.add(read);
    return () => {
      photoListeners.delete(read);
    };
  }, [uid]);
  return uri;
}

export function removeProfilePhoto(uid: string): void {
  photoFiles(uid).forEach((f) => f.delete());
  photoListeners.forEach((fn) => fn());
}

/** Pick and crop a photo. Does nothing when the user backs out. */
export async function chooseProfilePhoto(uid: string): Promise<void> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.9,
  });
  const picked = result.canceled ? null : result.assets?.[0];
  if (!picked) return;
  const saved = await renderAndRelease(
    ImageManipulator.manipulate(picked.uri).resize({ width: PHOTO_SIZE }),
    (rendered) => rendered.saveAsync({ compress: 0.85, format: SaveFormat.JPEG })
  );
  const dir = photoDir();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const previous = photoFiles(uid);
  // A new name each time, so the image cache never shows the old photo.
  await new File(saved.uri).copy(new File(dir, `${uid}-${Date.now()}.jpg`));
  previous.forEach((f) => f.delete());
  photoListeners.forEach((fn) => fn());
}

// --- Download my data ---

/** Build a JSON copy of the user's data and open the share sheet to save it. */
export async function exportMyData(panoramas: SavedPanoramaItem[], drafts: CaptureDraft[]): Promise<void> {
  const user = signedInUser();
  if (!(await Sharing.isAvailableAsync())) throw new Error('This phone cannot save or share files from the app.');
  const iso = (ms: number) => new Date(ms).toISOString();
  const preferences = getPreferences();
  const visibility = await fetchProfileVisibility();
  const posts = await fetchMyPosts(); // fails the export rather than leaving posts out silently
  const data = {
    exportedAt: new Date().toISOString(),
    account: {
      name: user.displayName,
      email: user.email,
      signInMethods: user.providerData.map((p) => p.providerId),
      createdAt: user.metadata.creationTime,
      lastSignInAt: user.metadata.lastSignInTime,
    },
    settings: {
      shutterVibration: preferences.hapticCues,
      captureHints: preferences.captureHints,
      newPanoramas: preferences.autoPublishUid === user.uid ? 'everyone' : 'only me',
      profileVisibility: visibility,
    },
    savedPanoramas: panoramas.map((p) => ({
      title: p.title,
      createdAt: iso(p.createdAt),
      shots: p.frameCount,
      width: p.width,
      height: p.height,
    })),
    unfinishedCaptures: drafts.map((d) => ({ createdAt: iso(d.createdAt), shots: d.frames.length })),
    communityPosts: posts.map((p) => ({
      title: p.title,
      description: p.description,
      category: p.category,
      tags: p.tags,
      createdAt: p.created_at,
      likes: p.likes_count,
      comments: p.comments_count,
    })),
  };
  const file = new File(Paths.cache, 'boring360-my-data.json');
  if (file.exists) file.delete();
  file.create();
  await file.write(JSON.stringify(data, null, 2));
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Save your Boring360 data' });
}
