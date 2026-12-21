import { Directory, File, Paths } from 'expo-file-system';

function dirBytes(dir: Directory): number {
  if (!dir.exists) return 0;
  let total = 0;
  for (const entry of dir.list()) {
    if (entry instanceof File) total += entry.size ?? 0;
    else if (entry instanceof Directory) total += dirBytes(entry);
  }
  return total;
}

function safeBytes(fn: () => number): number {
  try {
    return fn();
  } catch {
    return 0;
  }
}

/** Bytes used by saved panoramas with their thumbnails, and by unfinished captures. */
export function savedPanoramaBytes(): number {
  return (
    safeBytes(() => dirBytes(new Directory(Paths.document, 'panoramas'))) +
    safeBytes(() => dirBytes(new Directory(Paths.document, 'captures')))
  );
}

/** Bytes used by the viewer's downscaled copies (`cache/viewer_previews`), rebuilt on demand. */
export function previewCacheBytes(): number {
  return safeBytes(() => dirBytes(new Directory(Paths.cache, 'viewer_previews')));
}

/** Delete the viewer's downscaled copies. Saved panoramas are not touched. */
export function clearPreviewCache(): void {
  try {
    const dir = new Directory(Paths.cache, 'viewer_previews');
    if (dir.exists) dir.delete();
  } catch {
    // nothing to clear
  }
}

export function formatMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb <= 0) return '0 MB';
  return mb < 10 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
}
