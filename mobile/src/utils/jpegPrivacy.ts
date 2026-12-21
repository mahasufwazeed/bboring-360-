/**
 * Copy of a JPEG without its metadata (GPS position, camera details, captions, thumbnails), or null
 * when the bytes are not a complete JPEG. The picture data is copied as it is, so quality does not
 * change. Only the rotation flag is kept, because the photo would otherwise arrive sideways.
 * Anything after the end of the picture is dropped too: phones append extra images there, and those
 * carry their own metadata.
 */
export function stripJpegMetadata(src: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (src.length < 4 || src[0] !== 0xff || src[1] !== 0xd8) return null;
  const keep: Array<[number, number]> = [];
  let orientation = 1;
  let pos = 2;
  let end = -1;

  while (pos + 1 < src.length) {
    if (src[pos] !== 0xff) return null;
    const marker = src[pos + 1];
    if (marker === 0xff) {
      pos += 1; // fill byte
      continue;
    }
    if (marker === 0xd9) {
      end = pos + 2;
      keep.push([pos, end]);
      break;
    }
    if (pos + 4 > src.length) return null;
    const size = (src[pos + 2] << 8) | src[pos + 3];
    let next = pos + 2 + size;
    if (size < 2 || next > src.length) return null;

    if (marker === 0xe1) orientation = readOrientation(src, pos + 4, next) ?? orientation;
    if (marker === 0xda) {
      // Compressed picture data runs until the next real marker (FF00 and FFD0-FFD7 belong to it).
      while (next + 1 < src.length) {
        const m = src[next + 1];
        if (src[next] === 0xff && m !== 0x00 && m !== 0xff && (m < 0xd0 || m > 0xd7)) break;
        next += 1;
      }
    }
    if (!isMetadata(src, marker, pos + 4, next)) keep.push([pos, next]);
    pos = next;
  }
  if (end < 0) return null;

  const exif = orientation > 1 ? orientationSegment(orientation) : new Uint8Array(0);
  const out = new Uint8Array(2 + exif.length + keep.reduce((sum, [a, b]) => sum + b - a, 0));
  out.set([0xff, 0xd8]);
  out.set(exif, 2);
  let at = 2 + exif.length;
  for (const [a, b] of keep) {
    out.set(src.subarray(a, b), at);
    at += b - a;
  }
  return out;
}

/** Keep only what is needed to show the picture: JFIF (APP0), the colour profile and Adobe's (APP14). */
function isMetadata(src: Uint8Array, marker: number, start: number, end: number): boolean {
  if (marker === 0xfe) return true; // comment
  if (marker < 0xe1 || marker > 0xef || marker === 0xee) return false;
  return !(marker === 0xe2 && startsWith(src, start, end, 'ICC_PROFILE'));
}

function startsWith(src: Uint8Array, start: number, end: number, text: string): boolean {
  if (start + text.length > end) return false;
  for (let i = 0; i < text.length; i++) if (src[start + i] !== text.charCodeAt(i)) return false;
  return true;
}

function readOrientation(src: Uint8Array, start: number, end: number): number | null {
  if (!startsWith(src, start, end, 'Exif\0\0')) return null;
  const tiff = start + 6;
  if (tiff + 8 > end) return null;
  const little = src[tiff] === 0x49;
  const u16 = (p: number) => (little ? src[p] | (src[p + 1] << 8) : (src[p] << 8) | src[p + 1]);
  const u32 = (p: number) => (little ? u16(p) + u16(p + 2) * 65536 : u16(p) * 65536 + u16(p + 2));
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > end) return null;
  for (let i = 0, p = ifd + 2; i < u16(ifd) && p + 12 <= end; i++, p += 12) {
    if (u16(p) === 0x0112) {
      const value = u16(p + 8);
      return value >= 1 && value <= 8 ? value : null;
    }
  }
  return null;
}

/** A 36-byte EXIF block that holds the rotation flag and nothing else. */
function orientationSegment(value: number): Uint8Array {
  return Uint8Array.from([
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1, length 34, "Exif\0\0"
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // big-endian TIFF, first directory at 8
    0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, value, 0x00, 0x00, // rotation
    0x00, 0x00, 0x00, 0x00, // no further directory
  ]);
}
