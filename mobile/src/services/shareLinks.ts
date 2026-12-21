import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';
import type { AiQualityPreset } from '../types';
import { createShareLink, getServerUrl, requestShareVideo, revokeShareLink } from './api';

/**
 * Shared 360° links created from this device, keyed by job id. The revoke token only lives here
 * (the server stores its hash), so "Stop sharing" works only from the phone that shared.
 */
const SHARE_LINKS_STORAGE_KEY = '@boring360/share_links_v1';

export interface ShareLinkRecord {
  jobId: string;
  shareId: string;
  url: string;
  revokeToken: string;
  /** Unix ms. */
  expiresAt: number;
  createdAt: number;
  serverUrl: string;
}

export interface SharePanoramaInput {
  jobId: string;
  title: string;
  haov?: number;
  vaov?: number;
  /** True for an 8K scan: the sheet then offers 8K or 4K. */
  has8k?: boolean;
  /** The size to share when `has8k`. */
  quality?: AiQualityPreset;
  /** On-device JPEG (GPano XMP intact) in that size. */
  getLocalFileUri: (quality?: AiQualityPreset) => Promise<string>;
}

/** One link per size: the 4K link of an 8K scan is stored apart from its 8K link. */
export function shareLinkKey(input: Pick<SharePanoramaInput, 'jobId' | 'has8k' | 'quality'>): string {
  return input.has8k && input.quality === '4k' ? `${input.jobId}:4k` : input.jobId;
}

async function readAll(): Promise<Record<string, ShareLinkRecord>> {
  try {
    const raw = await AsyncStorage.getItem(SHARE_LINKS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, ShareLinkRecord>) : {};
  } catch {
    return {};
  }
}

async function writeAll(map: Record<string, ShareLinkRecord>): Promise<void> {
  await AsyncStorage.setItem(SHARE_LINKS_STORAGE_KEY, JSON.stringify(map));
}

function isLive(rec: ShareLinkRecord | undefined): rec is ShareLinkRecord {
  // Treat links in their last hour as expired so we never hand out one about to die.
  return Boolean(rec && rec.expiresAt - Date.now() > 60 * 60 * 1000);
}

/** The live share link for this panorama, if one exists on this device and server. */
export async function getActiveShareLink(key: string): Promise<ShareLinkRecord | null> {
  const rec = (await readAll())[key];
  return isLive(rec) && rec.serverUrl === getServerUrl() ? rec : null;
}

/** Reuse the panorama's live link, or create one (uploading the JPEG if the server lost it). */
export async function getOrCreateShareLink(input: SharePanoramaInput): Promise<ShareLinkRecord> {
  const existing = await getActiveShareLink(shareLinkKey(input));
  if (existing) return existing;
  const serverUrl = getServerUrl();
  const resp = await createShareLink(input.jobId, {
    title: input.title,
    haov: input.haov,
    vaov: input.vaov,
    resolution: input.has8k ? input.quality ?? '8k' : undefined,
    localFileUri: () => input.getLocalFileUri(input.quality),
    serverUrl,
  });
  const rec: ShareLinkRecord = {
    jobId: input.jobId,
    shareId: resp.share_id,
    url: resp.url,
    revokeToken: resp.revoke_token,
    expiresAt: Math.round(resp.expires_at * 1000),
    createdAt: Date.now(),
    serverUrl,
  };
  const all = await readAll();
  all[shareLinkKey(input)] = rec;
  await writeAll(all);
  return rec;
}

/** Open the native share sheet with the 360° link and a short message. */
export async function shareLinkNatively(rec: ShareLinkRecord, title: string): Promise<void> {
  const message = `${title} in 360° 👀 Tap to look around (drag, or move your phone):\n${rec.url}`;
  if (Platform.OS === 'web') {
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { share?: (d: ShareData) => Promise<void> }) : null;
    if (nav?.share) {
      await nav.share({ title, text: message, url: rec.url });
    } else if (nav?.clipboard) {
      await nav.clipboard.writeText(rec.url);
    }
    return;
  }
  // Android uses `message` only (the URL must be inside it); iOS also attaches `url`.
  await Share.share(
    Platform.OS === 'ios' ? { message: `${title} in 360° 👀 Tap to look around:`, url: rec.url } : { message, title },
    { dialogTitle: 'Share 360° link', subject: `${title} (360°)` }
  );
}

/** Render (server side) and download the pan video, then open the share sheet for it. */
export async function shareVideo(input: SharePanoramaInput): Promise<void> {
  const rec = await getOrCreateShareLink(input);
  const video = await requestShareVideo(rec.shareId, rec.revokeToken, { aspect: 'portrait', serverUrl: rec.serverUrl });
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.open(video.video_url, '_blank');
    return;
  }
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('File sharing is not supported on this device.');
  }
  const dest = new File(Paths.cache, `boring360_${input.jobId}_360.mp4`);
  if (dest.exists) dest.delete();
  const downloaded = await File.downloadFileAsync(video.video_url, dest, { idempotent: true });
  await Sharing.shareAsync(downloaded.uri, {
    mimeType: 'video/mp4',
    dialogTitle: `Share ${input.title} video`,
    UTI: 'public.mpeg-4',
  });
}

/** Revoke this panorama's link on the server and forget it locally. */
export async function stopSharing(key: string): Promise<boolean> {
  const all = await readAll();
  const rec = all[key];
  if (!rec) return false;
  await revokeShareLink(rec.shareId, rec.revokeToken, rec.serverUrl);
  delete all[key];
  await writeAll(all);
  try {
    const cached = new File(Paths.cache, `boring360_${rec.jobId}_360.mp4`);
    if (cached.exists) cached.delete();
  } catch {
    // ignore cache cleanup failures
  }
  return true;
}

/** Revoke every link made on this phone (account deletion). Throws if any could not be revoked. */
export async function stopSharingAll(): Promise<void> {
  for (const key of Object.keys(await readAll())) {
    await stopSharing(key);
  }
}

export function formatShareExpiry(rec: ShareLinkRecord): string {
  const days = Math.max(0, Math.round((rec.expiresAt - Date.now()) / 86400000));
  if (days <= 1) return 'Link expires within a day';
  return `Link active · expires in ${days} days`;
}
