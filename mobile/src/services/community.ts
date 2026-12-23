import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import { Linking, Platform, Share } from 'react-native';
import { COMMUNITY_API_URL, SUPPORT_EMAIL } from '../config/appInfo';
import { getFirebaseAuthInstance } from '../config/firebase';
import type { PanoramaHistoryItem, SavedPanoramaItem } from '../types';

/** A post as the community server sends it. */
export interface CommunityPost {
  id: string;
  user_id: string;
  user_name: string;
  user_avatar?: string | null;
  title: string;
  description?: string | null;
  tags?: string[] | null;
  category: string;
  location_name?: string | null;
  /** Signed storage link that expires: use postImageUrl() for anything longer-lived than the feed. */
  panorama_url: string;
  thumbnail_url?: string | null;
  likes_count: number;
  comments_count: number;
  isLikedByMe?: boolean;
  /** Set on the user's own posts while their profile is private: nobody else can load them. */
  author_private?: boolean;
  created_at: string;
}

export type ProfileVisibility = 'public' | 'private';

export interface PostComment {
  id: string;
  user_id: string;
  user_name: string;
  content: string;
  created_at: string;
}

export const COMMUNITY_CATEGORIES = [
  { id: 'architecture', label: 'Architecture' },
  { id: 'nature', label: 'Nature' },
  { id: 'travel', label: 'Travel' },
  { id: 'interior', label: 'Interior' },
  { id: 'events', label: 'Events' },
] as const;

/** The server keeps at most 100 characters of a post's place. */
export const PLACE_MAX_LENGTH = 100;

export const FEED_PAGE_SIZE = 20;
const REQUEST_TIMEOUT_MS = 30000;

export class CommunityError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

interface Session {
  firebaseUid: string;
  token: string;
  /** The user's id on the community server (not the Firebase uid). */
  userId: string;
}

let session: Session | null = null;

async function rawRequest(path: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${COMMUNITY_API_URL}${path}`, { ...init, signal: controller.signal });
    const body: unknown = await res.json().catch(() => null);
    return { status: res.status, body };
  } catch {
    throw new CommunityError('Could not reach the community. Check your connection and try again.', 0);
  } finally {
    clearTimeout(timer);
  }
}

/** Swap the Firebase sign-in for a community token (kept in memory only). Null for guests. */
async function getSession(renew = false): Promise<Session | null> {
  const user = getFirebaseAuthInstance()?.currentUser;
  if (!user) return null;
  if (!renew && session?.firebaseUid === user.uid) return session;
  const idToken = await user.getIdToken(renew);
  const { status, body } = await rawRequest('/v1/auth/google', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  const data = body as { token?: string; user?: { id?: string } } | null;
  if (status !== 200 || !data?.token || !data.user?.id) {
    throw new CommunityError('Could not sign you in to the community. Please try again.', status);
  }
  session = { firebaseUid: user.uid, token: data.token, userId: data.user.id };
  return session;
}

async function authedRequest(path: string, method: string, payload?: object): Promise<unknown> {
  const send = async (current: Session | null) => {
    if (!current) throw new CommunityError('Sign in to do this.', 401);
    return rawRequest(path, {
      method,
      headers: {
        Authorization: `Bearer ${current.token}`,
        ...(payload ? { 'Content-Type': 'application/json' } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
  };
  let result = await send(await getSession());
  if (result.status === 401) result = await send(await getSession(true)); // community tokens last 7 days
  if (result.status < 200 || result.status >= 300) {
    throw new CommunityError(`Something went wrong (error ${result.status}). Please try again.`, result.status);
  }
  return result.body;
}

/** One page of the feed, with the signed-in user's own id when there is one. */
export async function fetchFeed(options: {
  category?: string;
  query?: string;
  offset?: number;
}): Promise<{ posts: CommunityPost[]; myUserId: string | null }> {
  // The feed is public: a failed sign-in must not hide it.
  const current = await getSession().catch(() => null);
  const params = [`limit=${FEED_PAGE_SIZE}`, `offset=${options.offset ?? 0}`];
  if (options.category) params.push(`category=${encodeURIComponent(options.category)}`);
  if (options.query) params.push(`q=${encodeURIComponent(options.query)}`);
  const { status, body } = await rawRequest(`/v1/community/feed?${params.join('&')}`, {
    headers: current ? { Authorization: `Bearer ${current.token}` } : undefined,
  });
  const posts = (body as { posts?: CommunityPost[] } | null)?.posts;
  if (status !== 200 || !Array.isArray(posts)) {
    throw new CommunityError('Could not load the community. Please try again.', status);
  }
  return { posts, myUserId: current?.userId ?? null };
}

export async function toggleLike(postId: string): Promise<{ liked: boolean; likesCount: number }> {
  return (await authedRequest(`/v1/community/posts/${postId}/like`, 'POST', {})) as {
    liked: boolean;
    likesCount: number;
  };
}

export async function fetchComments(postId: string): Promise<PostComment[]> {
  // Signing in only matters for the user's own posts under a private profile.
  const current = await getSession().catch(() => null);
  const { status, body } = await rawRequest(`/v1/community/posts/${postId}/comments`, {
    headers: current ? { Authorization: `Bearer ${current.token}` } : undefined,
  });
  const comments = (body as { comments?: PostComment[] } | null)?.comments;
  if (status !== 200 || !Array.isArray(comments)) {
    throw new CommunityError('Could not load the comments. Please try again.', status);
  }
  return comments;
}

export async function addComment(postId: string, content: string): Promise<PostComment> {
  const body = await authedRequest(`/v1/community/posts/${postId}/comments`, 'POST', { content });
  return (body as { comment: PostComment }).comment;
}

export async function deletePost(postId: string): Promise<void> {
  try {
    await authedRequest(`/v1/community/posts/${postId}`, 'DELETE');
  } catch (err) {
    if (!(err instanceof CommunityError && err.status === 404)) throw err; // already gone
  }
}

/** The community only takes full spheres: the server rejects anything that is not exactly 2:1. */
export function canPublish(item: SavedPanoramaItem): boolean {
  return Boolean(item.width && item.height && item.width === item.height * 2 && !item.isPartial);
}

/** Upload a saved panorama to the community's storage, then create the post. */
export async function publishPanorama(
  item: SavedPanoramaItem,
  post: { title: string; description: string; category: string; place: string }
): Promise<CommunityPost> {
  if (!canPublish(item)) throw new CommunityError('Only full 360° panoramas can be published.', 400);
  // Posts carry the 4K copy: quicker to open for everyone, and the 8K original stays the owner's.
  const copy4k = item.fileUri4k ?? null;
  const file = new File(copy4k ?? item.fileUri);
  if (!file.exists || !file.size) throw new CommunityError('This panorama is no longer on your phone.', 404);
  const byteSize = file.size;

  const target = (await authedRequest('/v1/panoramas/upload-url', 'POST', {
    sessionId: item.jobId,
    contentType: 'image/jpeg',
    width: copy4k ? 4096 : item.width,
    height: copy4k ? 2048 : item.height,
    byteSize,
  })) as { id: string; uploadUrl: string; headers: Record<string, string> };

  let uploadStatus: number;
  try {
    uploadStatus = (await file.upload(target.uploadUrl, { httpMethod: 'PUT', headers: target.headers })).status;
  } catch {
    throw new CommunityError('The upload stopped. Check your connection and try again.', 0);
  }
  if (uploadStatus < 200 || uploadStatus >= 300) {
    throw new CommunityError(`The upload failed (error ${uploadStatus}). Please try again.`, uploadStatus);
  }
  await authedRequest(`/v1/panoramas/${target.id}/complete`, 'POST', { byteSize });

  const description = post.description.trim();
  const tags = Array.from(new Set((description.match(/#\w+/g) ?? []).map((t) => t.toLowerCase())));
  const place = post.place.trim().replace(/\s+/g, ' ').slice(0, PLACE_MAX_LENGTH);
  const created = (await authedRequest('/v1/community/posts', 'POST', {
    title: post.title.trim(),
    description: description || undefined,
    category: post.category,
    locationName: place || undefined,
    tags,
    panoramaId: target.id,
  })) as { post: CommunityPost };
  return created.post;
}

/** Sign in to the community again on the next request, for example after a name change. */
export function forgetCommunitySession(): void {
  session = null;
}

/** Who can see the user's posts. Servers without this setting show every profile to everyone. */
export async function fetchProfileVisibility(): Promise<ProfileVisibility> {
  const body = await authedRequest('/v1/auth/me', 'GET');
  const value = (body as { user?: { profile_visibility?: unknown } } | null)?.user?.profile_visibility;
  return value === 'private' ? 'private' : 'public';
}

export async function saveProfileVisibility(visibility: ProfileVisibility): Promise<void> {
  try {
    await authedRequest('/v1/account/visibility', 'PUT', { visibility });
  } catch (err) {
    if (err instanceof CommunityError && err.status === 404) {
      throw new CommunityError("The community server can't do this yet, so nothing was changed.", 404);
    }
    throw err;
  }
}

/** Every post by the signed-in user. The server has no such list, so this reads the whole feed. */
export async function fetchMyPosts(): Promise<CommunityPost[]> {
  const current = await getSession();
  if (!current) throw new CommunityError('Sign in to do this.', 401);
  const pageSize = 100;
  const mine = new Map<string, CommunityPost>();
  for (let offset = 0; ; offset += pageSize) {
    const { status, body } = await rawRequest(`/v1/community/feed?limit=${pageSize}&offset=${offset}`, {
      headers: { Authorization: `Bearer ${current.token}` },
    });
    const posts = (body as { posts?: CommunityPost[] } | null)?.posts;
    if (status !== 200 || !Array.isArray(posts)) {
      throw new CommunityError('Could not load your posts. Please try again.', status);
    }
    for (const post of posts) if (post.user_id === current.userId) mine.set(post.id, post);
    if (posts.length < pageSize) return [...mine.values()];
  }
}

/** Ask the team for more than the free plan. They read these requests on the company server. */
export async function sendUpgradeRequest(request: { name: string; email: string; message: string }): Promise<void> {
  const message = request.message.trim();
  await authedRequest('/v1/pro-requests', 'POST', {
    name: request.name.trim().slice(0, 100),
    email: request.email,
    ...(message ? { message } : {}),
  });
}

/** Delete the user's community account with its posts, likes, comments and uploaded images. */
export async function deleteCommunityAccount(): Promise<void> {
  await authedRequest('/v1/account', 'DELETE');
  session = null;
}

/** The post's image through the server: unlike panorama_url, this link does not expire. */
export function postImageUrl(post: CommunityPost): string {
  return `${COMMUNITY_API_URL}/p/${post.id}/image`;
}

/** `engine` marks a community post for the 360° viewer (no save, share or delete buttons). */
export const COMMUNITY_ENGINE = 'community';

function postToViewerItem(post: CommunityPost): PanoramaHistoryItem {
  const id = `community_${post.id}`;
  return {
    job_id: id,
    engine: COMMUNITY_ENGINE,
    output_url: postImageUrl(post),
    filename: `${id}.jpg`,
    width: null,
    height: null,
    haov: 360,
    vaov: 180,
    is_full_360: true,
    fullImageUrl: postImageUrl(post),
    createdAt: Date.parse(post.created_at) || 0,
    frameCount: 0,
    elapsedSeconds: 0,
  };
}

/** Open a post in the viewer. A private post has no public link, so its image is downloaded first. */
export async function loadPostForViewer(post: CommunityPost): Promise<PanoramaHistoryItem> {
  const item = postToViewerItem(post);
  if (!post.author_private) return item;
  const file = new File(Paths.cache, item.filename);
  try {
    if (!file.exists) await File.downloadFileAsync(post.panorama_url, file, { idempotent: true });
  } catch {
    if (file.exists) file.delete();
    throw new CommunityError('Could not open this 360°. Pull down to refresh, then try again.', 0);
  }
  return { ...item, output_url: file.uri, fullImageUrl: file.uri };
}

export async function sharePost(post: CommunityPost): Promise<void> {
  const url = `${COMMUNITY_API_URL}/p/${post.id}`;
  const text = `${post.title} in 360°, by ${post.user_name} on Boring360:`;
  await Share.share(Platform.OS === 'ios' ? { message: text, url } : { message: `${text}\n${url}`, title: post.title });
}

/** Open an email to support about a post or comment. The server has no report route yet. */
export async function reportByEmail(subject: string, details: string): Promise<void> {
  const body = `${details}\n\nWhat is wrong with it?\n`;
  await Linking.openURL(
    `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  );
}

/** People and posts this phone has chosen not to see. */
export interface HiddenContent {
  users: string[];
  posts: string[];
}

const HIDDEN_KEY = '@boring360/community_hidden_v1';

export async function loadHidden(): Promise<HiddenContent> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(HIDDEN_KEY)) ?? 'null') as Partial<HiddenContent> | null;
    return {
      users: Array.isArray(parsed?.users) ? parsed.users : [],
      posts: Array.isArray(parsed?.posts) ? parsed.posts : [],
    };
  } catch {
    return { users: [], posts: [] };
  }
}

export async function saveHidden(hidden: HiddenContent): Promise<void> {
  await AsyncStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
}
