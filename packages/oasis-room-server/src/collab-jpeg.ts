/**
 * Collab 8B: the server's check of a pasted picture (Hacker's spec, 19 Dec, section 8B "JPEG paste"), in a file of
 * its own with no Node imports so the page runs the same check on what it downloads. Every number is Hacker's.
 *
 * cleanCollabJpeg decodes nothing: it walks the segments strictly (no fill bytes, nothing after EOI), knows only the
 * markers a baseline or progressive JPEG needs, reads the frame's size from SOF0/SOF2, keeps APP0 only as the plain
 * 16-byte JFIF header and removes every APP1-APP15 and COM (EXIF, XMP, ICC, IPTC). Anything else: refused.
 */
import { jpegSegments } from './collab-glb.js'

const MIB = 1024 * 1024

export const COLLAB_IMAGE_LIMITS = {
  /** The upload, before and after cleaning. */
  maxFileBytes: 512 * 1024,
  /** SOF0/SOF2 width and height, each. */
  maxSide: 1600,
  /** Scans a frame may have: a baseline (SOF0, what a canvas writes) exactly one, a progressive (SOF2) at most 16.
   *  Thousands of tiny progressive scans fit in 512 KiB and make every receiving decoder loop (Hacker, 19 Dec). */
  baselineScans: 1,
  progressiveScans: 16,
  /** One upload a seat every 10 s, 20 an hour; every attempt counts. */
  seatGapMs: 10_000,
  seatPerHour: 20,
  /** And 60 an hour an address, whatever its seats: leaving and coming back as a new seat does not start it again
   *  (Hacker and Goat, read of d899ce30). A venue Wi-Fi is one address: 60 is three busy seats' worth. */
  ipPerHour: 60,
  /** A room's images: its oldest go first past this. */
  roomRingBytes: 32 * MIB,
  /** Every room's images together: past this an upload is refused (Hacker, 19 Dec). */
  serverBytes: 128 * MIB,
  /** The room's life, 2 h at most. */
  keepMs: 2 * 60 * 60 * 1000,
  /** Image downloads an address may make a minute, a counter of their own (Hacker, 19 Dec). */
  ipDownloadsPerMinute: 120,
}

export type CollabJpegCheck =
  | { ok: true; bytes: Uint8Array; width: number; height: number }
  | { ok: false; why: string }

/** The markers a JPEG from a canvas needs: SOI, EOI, DQT, DHT, DRI, SOS, SOF0, SOF2, APP0-APP15, COM. */
function knownMarker(m: number): boolean {
  return m === 0xd8 || m === 0xd9 || m === 0xdb || m === 0xc4 || m === 0xdd || m === 0xda || m === 0xc0 || m === 0xc2
    || (m >= 0xe0 && m <= 0xef) || m === 0xfe
}

/** APP0 as a canvas writes it: "JFIF\0", 16 bytes long, no thumbnail. JFXX and every other APP0 are not kept. */
function plainJfif(b: Uint8Array, start: number, end: number): boolean {
  if (end - start !== 18) return false
  const id = [0x4a, 0x46, 0x49, 0x46, 0x00] // "JFIF\0"
  for (let i = 0; i < id.length; i++) if (b[start + 4 + i] !== id[i]) return false
  return b[start + 16] === 0 && b[start + 17] === 0
}

function concat(parts: Uint8Array[]): Uint8Array {
  let size = 0
  for (const p of parts) size += p.length
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/**
 * The spec's server check, no decoding: FF D8 FF ... FF D9, at most 512 KiB, one SOF0 or SOF2 (8-bit, 1 or 3
 * components, each side 1..1600) before the first scan, only known markers; APP1-APP15 and COM removed, APP0 only as
 * the plain JFIF header, one scan for a baseline frame and at most 16 for a progressive one. Returns a new array (nothing outside keeps a handle on it).
 */
export function cleanCollabJpeg(b: Uint8Array, limits = COLLAB_IMAGE_LIMITS): CollabJpegCheck {
  if (b.length > limits.maxFileBytes) return { ok: false, why: 'Over 512 KiB.' }
  if (b.length < 6 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) {
    return { ok: false, why: 'Not a JPEG.' }
  }
  const segments = jpegSegments(b, true)
  if (!segments) return { ok: false, why: 'The JPEG does not walk.' }
  let width = 0
  let height = 0
  let components = 0
  let frames = 0
  let scans = 0
  let maxScans = 0
  const kept: Uint8Array[] = []
  for (const s of segments) {
    const m = s.marker
    if (!knownMarker(m)) return { ok: false, why: `Unknown marker ${m.toString(16)}.` }
    const length = m === 0xd8 || m === 0xd9 ? 0 : (b[s.start + 2] << 8) | b[s.start + 3]
    if (m === 0xc0 || m === 0xc2) {
      if (++frames > 1 || scans) return { ok: false, why: 'One frame, before its scans.' }
      components = b[s.start + 9]
      maxScans = m === 0xc0 ? limits.baselineScans : limits.progressiveScans
      if (b[s.start + 4] !== 8 || (components !== 1 && components !== 3) || length !== 8 + 3 * components) return { ok: false, why: 'Not an 8-bit grey or colour frame.' }
      height = (b[s.start + 5] << 8) | b[s.start + 6]
      width = (b[s.start + 7] << 8) | b[s.start + 8]
      if (width < 1 || height < 1 || width > limits.maxSide || height > limits.maxSide) return { ok: false, why: 'Over 1600 a side.' }
    } else if (m === 0xda) {
      const count = b[s.start + 4]
      if (!frames || count < 1 || count > components || length !== 6 + 2 * count) return { ok: false, why: 'A scan without its frame.' }
      if (++scans > maxScans) return { ok: false, why: 'Too many scans.' }
    } else if (m === 0xdd) {
      if (length !== 4) return { ok: false, why: 'A bad restart interval.' }
    } else if (m === 0xe0) {
      if (!plainJfif(b, s.start, s.end)) continue
    } else if ((m >= 0xe1 && m <= 0xef) || m === 0xfe) {
      continue
    }
    kept.push(b.subarray(s.start, s.end))
  }
  if (!frames || !scans) return { ok: false, why: 'No picture in it.' }
  const bytes = concat(kept)
  // What is stored walks the same way (a second look, as the GLB strip does).
  if (!jpegSegments(bytes, true)) return { ok: false, why: 'The JPEG does not walk.' }
  return { ok: true, bytes, width, height }
}
