import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import type { CaptureDraft, SelectedFrame } from '../types';
import { SPHERE_TARGETS } from '../utils/sphereMath';

/**
 * Unfinished captures, kept on the phone as `documentDirectory/captures/<id>/`.
 *
 * The camera writes its photos to the cache, so leaving a scan (or a failed stitch) used to lose
 * them. Each shot is copied here in the background while scanning; the live capture session keeps
 * using its own files, so nothing about capturing, uploading or stitching changes. A draft is
 * removed once its finished 360° is saved in the gallery.
 */

export const SHOTS_PER_SPHERE = SPHERE_TARGETS.length;

const IS_WEB = Platform.OS === 'web';
const ID_PREFIX = 'cap-';
const META_FILE = 'capture.json';
/** Written first, so an app kill while writing META_FILE still leaves one readable copy. */
const META_BACKUP = 'capture.next.json';
/** Stop copying when the phone is nearly full: the running scan needs that space itself. */
const MIN_FREE_BYTES = 300 * 1024 * 1024;

interface DraftMeta {
  jobId?: string;
  /** `uri` holds only the file name: the documents path can change between app updates. */
  frames: SelectedFrame[];
}

const removedIds = new Set<string>();

// Every file operation runs one after the other, so a load never sees a half-written draft.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

export function newDraftId(): string {
  return `${ID_PREFIX}${Date.now()}`;
}

function createdAtOf(id: string): number {
  return Number(id.slice(ID_PREFIX.length)) || 0;
}

function draftsRoot(): Directory {
  return new Directory(Paths.document, 'captures');
}

function draftDir(id: string): Directory {
  return new Directory(draftsRoot(), id);
}

function storedName(frame: SelectedFrame): string {
  const ext = /\.(jpe?g|png|webp|heic|heif|tiff?)$/i.exec(frame.fileName)?.[0] ?? '.jpg';
  return `${frame.id}${ext.toLowerCase()}`;
}

async function readMeta(dir: Directory): Promise<DraftMeta | null> {
  for (const name of [META_FILE, META_BACKUP]) {
    try {
      const file = new File(dir, name);
      if (!file.exists) continue;
      const parsed = JSON.parse(await file.text()) as DraftMeta | null;
      if (parsed && Array.isArray(parsed.frames)) return parsed;
    } catch {
      // try the other copy
    }
  }
  return null;
}

async function writeMeta(dir: Directory, meta: DraftMeta): Promise<void> {
  const json = JSON.stringify(meta);
  for (const name of [META_BACKUP, META_FILE]) {
    const file = new File(dir, name);
    if (!file.exists) file.create();
    await file.write(json);
  }
}

function isComplete(frames: SelectedFrame[]): boolean {
  // Photos picked from the phone gallery have no fixed number of shots.
  if (frames.some((f) => f.source === 'gallery')) return true;
  const captured = new Set(frames.map((f) => f.targetId));
  return SPHERE_TARGETS.every((t) => captured.has(t.id));
}

/** Bring a draft's files in line with the current shots (new shots copied, retaken ones removed). */
export function saveCaptureDraft(id: string, frames: SelectedFrame[]): Promise<void> {
  if (IS_WEB) return Promise.resolve();
  return enqueue(async () => {
    if (removedIds.has(id)) return;
    const dir = draftDir(id);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const previous = await readMeta(dir);
    const known = new Set(previous?.frames.map((f) => f.uri));
    const stored: SelectedFrame[] = [];
    for (const frame of frames) {
      const name = storedName(frame);
      const dest = new File(dir, name);
      if (!known.has(name) || !dest.exists) {
        try {
          if (Paths.availableDiskSpace < MIN_FREE_BYTES) continue;
          if (dest.exists) dest.delete();
          await new File(frame.uri).copy(dest);
        } catch {
          continue; // this shot is not kept; the live session still has it
        }
      }
      stored.push({ ...frame, uri: name });
    }
    if (stored.length === 0) return;
    await writeMeta(dir, { jobId: previous?.jobId, frames: stored });
    const keep = new Set([META_FILE, META_BACKUP, ...stored.map((f) => f.uri)]);
    for (const entry of dir.list()) {
      if (entry instanceof File && !keep.has(entry.name)) entry.delete();
    }
  }).catch(() => {});
}

/** All unfinished captures, newest first. */
export function loadCaptureDrafts(): Promise<CaptureDraft[]> {
  if (IS_WEB) return Promise.resolve([]);
  return enqueue(async () => {
    const root = draftsRoot();
    if (!root.exists) return [];
    const drafts: CaptureDraft[] = [];
    for (const dir of root.list()) {
      if (!(dir instanceof Directory) || !dir.name.startsWith(ID_PREFIX)) continue;
      const meta = await readMeta(dir);
      const frames: SelectedFrame[] = [];
      for (const f of meta?.frames ?? []) {
        const file = new File(dir, f.uri);
        if (file.exists) frames.push({ ...f, uri: file.uri });
      }
      if (frames.length === 0) continue;
      drafts.push({
        id: dir.name,
        createdAt: createdAtOf(dir.name),
        frames,
        isComplete: isComplete(frames),
      });
    }
    return drafts.sort((a, b) => b.createdAt - a.createdAt);
  }).catch(() => []);
}

export function deleteCaptureDrafts(ids: string[]): Promise<void> {
  ids.forEach((id) => removedIds.add(id));
  if (IS_WEB) return Promise.resolve();
  return enqueue(async () => {
    for (const id of ids) {
      try {
        const dir = draftDir(id);
        if (dir.exists) dir.delete();
      } catch {
        // tried again by the next clean up
      }
    }
  });
}

/** Remember which finished scan this draft became, while that scan is still being downloaded. */
export function linkDraftToJob(id: string, jobId: string): Promise<void> {
  if (IS_WEB) return Promise.resolve();
  return enqueue(async () => {
    const dir = draftDir(id);
    const meta = dir.exists ? await readMeta(dir) : null;
    if (meta) await writeMeta(dir, { ...meta, jobId });
  }).catch(() => {});
}

/** Remove the drafts whose finished scans are now saved in the gallery. */
export async function deleteDraftsForJobs(jobIds: string[]): Promise<void> {
  if (IS_WEB || jobIds.length === 0) return;
  const done = await enqueue(async () => {
    const root = draftsRoot();
    const ids: string[] = [];
    if (!root.exists) return ids;
    for (const dir of root.list()) {
      if (!(dir instanceof Directory)) continue;
      const jobId = (await readMeta(dir))?.jobId;
      if (jobId && jobIds.includes(jobId)) ids.push(dir.name);
    }
    return ids;
  }).catch(() => [] as string[]);
  await deleteCaptureDrafts(done);
}

/** Bytes used by the given drafts' photos. */
export function draftBytes(drafts: CaptureDraft[]): number {
  if (IS_WEB) return 0;
  let total = 0;
  for (const draft of drafts) {
    for (const frame of draft.frames) {
      try {
        total += new File(frame.uri).size ?? 0;
      } catch {
        // missing file
      }
    }
  }
  return total;
}
