// Pictures the owner pastes or drops into an agent chat in the Oasis. Each one is checked (a picture type the
// models read, at most PICTURE_MAX_BYTES, at most PICTURES_MAX per message), kept as a file the page can show
// (GET /file/<id>, like SendUserFile's pictures) and sent to the agent as an image block in the same user
// message as the text (agent.js sendNow, the path the eyes picture takes).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { registerAttachment } from './files.js';

/** What the models take as image blocks. */
export const PICTURE_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' };
/** The API's limit for one image (base64 characters). */
export const PICTURE_MAX_BYTES = 5 * 1024 * 1024;
export const PICTURES_MAX = 10;
const PICTURE_DIR = path.join(os.tmpdir(), 'oasis-agent-engine-pictures');

/**
 * [{ data: base64, mediaType, name? }] from the page -> [{ data, mediaType, name, fileId }], or throws with a
 * sentence for the owner.
 */
export function takePictures(images, { dir = PICTURE_DIR } = {}) {
  if (images == null) return [];
  if (!Array.isArray(images)) throw new Error('pictures must be a list');
  if (images.length > PICTURES_MAX) throw new Error(`at most ${PICTURES_MAX} pictures in one message`);
  return images.map((image, i) => {
    const mediaType = String(image?.mediaType || '').toLowerCase();
    const ext = PICTURE_TYPES[mediaType];
    const name = String(image?.name || `picture-${i + 1}${ext || ''}`).replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 120);
    if (!ext) throw new Error(`${name}: the agents read PNG, JPEG, GIF and WebP pictures, not ${mediaType || 'this file'}`);
    const data = String(image?.data || '').replace(/^data:[^,]*,/, '');
    // The API's 5 MB is counted on the base64 the request carries.
    if (data.length > PICTURE_MAX_BYTES) throw new Error(`${name}: ${(data.length / 1048576).toFixed(1)} MB as sent, the limit is 5 MB a picture`);
    const bytes = Buffer.from(data, 'base64');
    if (!bytes.length) throw new Error(`${name}: empty picture`);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${new Date().toISOString().slice(0, 10)}-${randomUUID()}${ext}`);
    fs.writeFileSync(file, bytes);
    // path: the journal keeps it with a message that has not reached its agent yet (journal.js).
    return { data: bytes.toString('base64'), mediaType, name, path: file, fileId: registerAttachment(file, mediaType, true) };
  });
}

// A picture a runtime wrote out as text: Codex replays a sent picture (session/load) as a text block of its own,
// "[@image](data:image/png;base64,...)", up to megabytes of letters (the owner, 10 Dec: Wizard's thread, 50 pages).
const WRITTEN = '](data:image/';
/** Fewer letters than this that are no picture: words about one, left as he wrote them. */
const WRITTEN_MIN = 200;
const NOT_LETTERS = /[^A-Za-z0-9+/=_\s-]/g;

/**
 * Text with written-out pictures -> { text (without them), images: [{ fileId, name, mediaType }] }. The file is named
 * by what is in it, so the same row read again (thread-log.js reads old rows each time he scrolls) is the same file.
 * One that is no picture the agents read is said in words; never the letters. Every look has an end (200 back for the
 * '[', 60 on for the ',', the letters once), so no text makes it slow (Merge Goat on 11d7aa3b).
 */
export function picturesOutOfText(text, { dir = PICTURE_DIR } = {}) {
  if (typeof text !== 'string' || !text.includes(WRITTEN)) return { text, images: [] };
  const images = [];
  let out = '';
  let from = 0;
  let changed = false;
  for (let at = text.indexOf(WRITTEN); at !== -1; at = text.indexOf(WRITTEN, at + WRITTEN.length)) {
    const back = Math.max(from, at - 200);
    const open = text.slice(back, at).lastIndexOf('[') + back;
    const head = /^data:image\/[\w.+-]+;base64,/i.exec(text.slice(at + 2, at + 62));
    if (text[open] !== '[' || open < back || !head) continue;
    const start = at + 2 + head[0].length;
    NOT_LETTERS.lastIndex = start;
    const close = NOT_LETTERS.exec(text)?.index ?? -1;
    if (close === -1 || text[close] !== ')') continue;
    const bytes = Buffer.from(text.slice(start, close), 'base64');
    const mediaType = pictureType(bytes);
    if (!mediaType && close - start < WRITTEN_MIN) continue;
    out += text.slice(from, open > from && text[open - 1] === '!' ? open - 1 : open);
    from = close + 1;
    changed = true;
    const fileId = mediaType && keepWritten(bytes, mediaType, dir);
    if (fileId) images.push({ fileId, mediaType, name: `picture-${images.length + 1}${PICTURE_TYPES[mediaType]}` });
    else out += '[a picture that could not be shown]';
  }
  return changed ? { text: (out + text.slice(from)).trim(), images } : { text, images };
}

/** What the bytes are, by their start, whatever the text called them; null when no picture the agents read. */
function pictureType(bytes) {
  const start = bytes.toString('latin1', 0, 12);
  if (start.startsWith('\x89PNG')) return 'image/png';
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (start.startsWith('GIF8')) return 'image/gif';
  return start.startsWith('RIFF') && start.endsWith('WEBP') ? 'image/webp' : null;
}

function keepWritten(bytes, mediaType, dir) {
  try {
    const file = path.join(dir, `replayed-${createHash('sha256').update(bytes).digest('hex').slice(0, 40)}${PICTURE_TYPES[mediaType]}`);
    let size = -1;
    try { size = fs.statSync(file).size; } catch { /* not there yet */ }
    if (size !== bytes.length) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, bytes); }
    return registerAttachment(file, mediaType, true);
  } catch {
    return null;
  }
}
