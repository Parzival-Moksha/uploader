// Files an agent sent with SendUserFile, served to the Oasis page at GET /file/<id>.
//
// Claude Code offers SendUserFile in -p mode when CLAUDE_CODE_ATTACHMENTS_BY_PATH=1 (agent.js sets it):
// the host shows the files from their paths. Its tool_use_result lists them:
//   { caption, display, attachments: [{ path, size, isImage, media_type, pathValidated }] }
// Only those validated paths get an id (random, unguessable), so nothing else on disk is reachable.
// Responses carry a sandbox CSP and anything that isn't an image downloads instead of opening: a sent
// .html or .svg must never run script on this origin, which also takes agent commands (/api/cmd).
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { originAllowed } from './guard.js';

const MAX_FILES = 2000;
const byId = new Map(); // id -> { path, mediaType, isImage }
const byPath = new Map(); // path (plus file identity for shell attachments) -> id

/** Voice messages recorded in the Oasis (scribe.js): played inline by the page's <audio>. */
const AUDIO_TYPES = {
  '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.flac': 'audio/flac', '.opus': 'audio/ogg', '.aac': 'audio/aac',
};
const VIDEO_TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };

/**
 * Sound and video an agent sends (or the owner records) play inside the Oasis: served inline, with byte ranges.
 * By the file's extension; a .webm is sound when it was registered as sound (voice messages), else video.
 */
export function playableType(ext, declared) {
  const d = String(declared || '').toLowerCase();
  if (ext === '.webm') return d.startsWith('audio/') ? AUDIO_TYPES['.webm'] : VIDEO_TYPES['.webm'];
  return AUDIO_TYPES[ext] || VIDEO_TYPES[ext] || null;
}

const IMAGE_TYPES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.bmp': 'image/bmp', '.avif': 'image/avif',
};

export function registerAttachment(filePath, mediaType, isImage) {
  return keepAttachment(path.resolve(String(filePath)), mediaType, isImage);
}

function keepAttachment(p, mediaType, isImage, identity = null) {
  const key = identity ? `${p}\0${identity}` : p;
  const known = byPath.get(key);
  if (known) return known;
  const id = randomUUID();
  byId.set(id, { key, path: p, mediaType: mediaType || null, isImage: !!isImage, identity });
  byPath.set(key, id);
  if (byId.size > MAX_FILES) {
    const [oldest] = byId.keys();
    byPath.delete(byId.get(oldest).key);
    byId.delete(oldest);
  }
  return id;
}

/** What serves attachment `id` (thread-log.js keeps it with the row, so the link works after a restart). null: unknown. */
export function attachmentRecord(id) {
  const f = byId.get(id);
  return f ? { path: f.path, mediaType: f.mediaType, isImage: f.isImage, identity: f.identity } : null;
}

/**
 * An attachment read back from an agent's thread log, under the id its row (and the page's link) already has. The
 * engine wrote the log (data/agent-engine.threads, gitignored); a shell attachment keeps its identity, so a file
 * changed or replaced since is still refused when served (openAttachment).
 */
export function restoreAttachment(id, rec) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id) || byId.has(id)) return false;
  if (!rec || typeof rec.path !== 'string' || !path.isAbsolute(rec.path)) return false;
  const identity = typeof rec.identity === 'string' && rec.identity ? rec.identity : null;
  const key = identity ? `${rec.path}\0${identity}` : rec.path;
  byId.set(id, { key, path: rec.path, mediaType: typeof rec.mediaType === 'string' ? rec.mediaType : null, isImage: !!rec.isImage, identity });
  if (!byPath.has(key)) byPath.set(key, id);
  if (byId.size > MAX_FILES) {
    const [oldest] = byId.keys();
    if (byPath.get(byId.get(oldest).key) === oldest) byPath.delete(byId.get(oldest).key);
    byId.delete(oldest);
  }
  return true;
}

function fileIdentity(stat) {
  return stat.isFile() && stat.nlink === 1n ? `${stat.dev}:${stat.ino}:${stat.birthtimeNs}` : null;
}

export function isHtmlPage(name) {
  return /^\.html?$/i.test(path.extname(String(name || '')));
}

/** Serving a shell attachment is limited to the exact regular file inside one of the agent's roots. */
export function registerThreadAttachment(file, roots) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('an absolute file path is required');
  const requested = path.resolve(file);
  const ext = path.extname(requested).toLowerCase();
  const isImage = Object.hasOwn(IMAGE_TYPES, ext);
  const isPage = isHtmlPage(requested);
  const mediaType = isImage ? IMAGE_TYPES[ext] : isPage ? 'text/html' : playableType(ext);
  const allowed = Boolean(mediaType) || isReadableText(requested);
  for (const root of roots.filter(Boolean)) {
    const relative = path.relative(root, requested);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ||
        (process.platform === 'win32' && relative.includes(':'))) continue;
    if (relative.split(/[\\/]/).some((part) => part.startsWith('.'))) throw new Error('a name that starts with a dot stays out of the thread');
    if (!allowed) throw new Error('attach a Markdown or text document, web page (.html), picture, audio file or video');
    try {
      const realRoot = fs.realpathSync.native(root);
      if (path.relative(root, realRoot)) continue;
      const expected = path.join(realRoot, relative);
      const real = fs.realpathSync.native(requested);
      if (path.relative(expected, real)) continue;
      const stat = fs.lstatSync(real, { bigint: true });
      const identity = fileIdentity(stat);
      if (!identity) continue;
      return { id: keepAttachment(real, mediaType, isImage, identity), name: path.basename(requested), size: Number(stat.size), isImage, mediaType };
    } catch { /* unreadable or gone */ }
  }
  throw new Error('choose a regular file in your working folder or your own Oasis scratch folder');
}

async function openAttachment(file, flags = 'r') {
  if (file.identity) {
    const real = await fs.promises.realpath(file.path);
    if (path.relative(file.path, real)) throw new Error('the attached file changed; send it again');
  }
  const handle = await fs.promises.open(file.path, flags);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || (file.identity && fileIdentity(await handle.stat({ bigint: true })) !== file.identity)) {
      throw new Error('the attached file changed; send it again');
    }
    return { handle, stat };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

/** SendUserFile's tool_use_result -> what the page shows: name, size, kind and the id for /file/<id>. */
export function attachmentsFromResult(result) {
  const list = Array.isArray(result?.attachments) ? result.attachments : [];
  return list
    .filter((a) => a && typeof a.path === 'string' && a.path && a.pathValidated !== false)
    .slice(0, 24)
    .map((a) => {
      const ext = path.extname(a.path).toLowerCase();
      // SVG stays a download: as a document it could carry script.
      const isImage = !!a.isImage && ext in IMAGE_TYPES;
      return {
        id: registerAttachment(a.path, a.media_type, isImage),
        name: path.basename(a.path),
        size: Number.isFinite(Number(a.size)) ? Number(a.size) : null,
        isImage,
        mediaType: typeof a.media_type === 'string' ? a.media_type : null,
      };
    });
}

/** A picture the agent opened with Read: served like a sent picture (images only; anything else stays unreachable). */
export function attachmentForReadImage(filePath) {
  const p = path.resolve(String(filePath));
  const ext = path.extname(p).toLowerCase();
  if (!(ext in IMAGE_TYPES)) return [];
  let size = null;
  try { size = fs.statSync(p).size; } catch { return []; }
  return [{ id: registerAttachment(p, IMAGE_TYPES[ext], true), name: path.basename(p), size, isImage: true, mediaType: IMAGE_TYPES[ext] }];
}

/** Where a registered file lives (telegram.js uploads what an agent sent). Only ids handed out above resolve. */
export function attachmentFile(id) {
  const f = byId.get(id);
  return f && !f.identity ? { path: f.path, isImage: f.isImage, mediaType: f.mediaType } : null;
}

/** "bytes=a-b" against a file of `size` bytes: {start, end} (inclusive), 'bad' when it can't be served, null for none. */
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  let start;
  let end;
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  return start > end || start >= size ? 'bad' : { start, end };
}

/** @param {string} id @param {import('node:http').ServerResponse} res @param {import('node:http').IncomingMessage | null} [req] */
export async function serveAttachment(id, res, req = null) {
  try {
    await sendAttachment(id, res, req);
  } catch (error) {
    // The HTTP handler used to return this promise, so a rejection skipped its try/catch.
    try {
      if (!res || res.headersSent || res.writableEnded || res.destroyed) {
        res?.destroy?.();
        return;
      }
      res.writeHead(400, { 'content-type': 'text/plain' });
      res.end(error?.message || 'file failed');
    } catch {
      try { res?.destroy?.(); } catch { /* already gone */ }
    }
  }
}

/**
 * CORS for a sent file, so the VR panel can draw a picture or video into a canvas texture without tainting it
 * (crossOrigin='anonymous'). Only a loopback page gets it: the guard (guard.js) already refuses any other Origin,
 * and this echoes that same check, never '*'. No Origin (an <img> without crossOrigin, curl) gets no header.
 * @param {import('node:http').IncomingMessage | null} req
 */
export function readableBy(req) {
  const origin = req?.headers?.origin;
  if (typeof origin !== 'string' || !origin || origin === 'null' || !originAllowed(origin)) return {};
  return { 'access-control-allow-origin': origin, vary: 'Origin' };
}

/** @param {string} id @param {import('node:http').ServerResponse} res @param {import('node:http').IncomingMessage | null} [req] */
async function sendAttachment(id, res, req = null) {
  const file = byId.get(id);
  const opened = file && await openAttachment(file).catch(() => null);
  if (!opened) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    return res.end(file ? 'file is gone' : 'unknown file');
  }
  const { handle, stat } = opened;
  if (res.destroyed) return handle.close();
  const ext = path.extname(file.path).toLowerCase();
  const name = path.basename(file.path).replace(/["\\\r\n]|[^ -~]/g, '_');
  // Sound and video answer byte ranges, so the players can jump around.
  const audio = file.isImage ? null : playableType(ext, file.mediaType);
  const range = audio ? parseRange(req?.headers?.range, stat.size) : null;
  if (range === 'bad') {
    await handle.close();
    res.writeHead(416, { 'content-range': `bytes */${stat.size}` });
    return res.end();
  }
  const headers = {
    'content-type': file.isImage ? IMAGE_TYPES[ext] : audio || 'application/octet-stream',
    'content-disposition': `${file.isImage || audio ? 'inline' : 'attachment'}; filename="${name}"`,
    'content-security-policy': "default-src 'none'; img-src 'self'; sandbox",
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, max-age=3600',
    ...(audio ? { 'accept-ranges': 'bytes' } : {}),
    'content-length': range ? range.end - range.start + 1 : stat.size,
    ...(range ? { 'content-range': `bytes ${range.start}-${range.end}/${stat.size}` } : {}),
    ...readableBy(req),
  };
  res.writeHead(range ? 206 : 200, headers);
  const stream = handle.createReadStream(range || undefined);
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy()).pipe(res);
}

// ─── the md reader: read and save back a text file an agent sent ───────────────────────────────────────────
// Only files that got an id above (the agent sent them with SendUserFile) and only text types: nothing else on
// disk is reachable, and a save goes to that same path, never anywhere else. A save refuses when the file changed
// on disk since it was read (the agent may have rewritten it), unless the owner forces it.
const TEXT_EDIT_TYPES = new Set(['.md', '.markdown', '.mdx', '.txt']);
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

export function isReadableText(name) {
  return TEXT_EDIT_TYPES.has(path.extname(String(name || '')).toLowerCase());
}

function textFileOf(id) {
  const f = byId.get(String(id));
  if (!f) throw new Error('unknown file (it was not sent in this engine run: ask the agent to send it again)');
  if (!isReadableText(f.path)) throw new Error('only .md, .markdown and .txt files can be read here');
  return f;
}

/** { name, text, mtimeMs, size } of a sent text file. A shell attachment (it has a file identity) is read only from the owner's page, like its save. A Claude SendUserFile has no identity and stays readable as before. */
export async function readTextFile(id, { ownerPage = false } = {}) {
  const f = textFileOf(id);
  if (f.identity && !ownerPage) throw new Error("only the owner's Oasis page can read this attachment");
  const { handle, stat } = await openAttachment(f);
  try {
    if (stat.size > MAX_TEXT_BYTES) throw new Error(`too big to read here (${Math.round(stat.size / 1024)} KB, limit ${MAX_TEXT_BYTES / 1024} KB)`);
    const text = await handle.readFile('utf8');
    return { name: path.basename(f.path), text, mtimeMs: stat.mtimeMs, size: stat.size };
  } finally { await handle.close(); }
}

/** Save back to the file's own path. expectedMtimeMs: what the reader saw; a different file on disk is refused unless force. */
/** @param {string} id @param {string} text @param {{ expectedMtimeMs?: number | null, force?: boolean, ownerPage?: boolean }} [options] */
export async function writeTextFile(id, text, { expectedMtimeMs = null, force = false, ownerPage = false } = {}) {
  const f = textFileOf(id);
  if (typeof text !== 'string') throw new Error('nothing to save');
  if (Buffer.byteLength(text, 'utf8') > MAX_TEXT_BYTES) throw new Error(`too big to save here (limit ${MAX_TEXT_BYTES / 1024} KB)`);
  if (f.identity && !ownerPage) throw new Error("only the owner's Oasis page can edit this attachment");
  const { handle, stat } = await openAttachment(f, 'r+');
  try {
    if (!force && expectedMtimeMs !== null && Math.abs(stat.mtimeMs - expectedMtimeMs) > 1) {
      const e = new Error('the file changed on disk since you opened it (the agent may have rewritten it)');
      e.code = 'changed';
      throw e;
    }
    await handle.truncate();
    await handle.writeFile(text, 'utf8');
    const after = await handle.stat();
    return { name: path.basename(f.path), mtimeMs: after.mtimeMs, size: after.size };
  } finally { await handle.close(); }
}

/**
 * A sent page opens in his own default browser, from where it already is (the owner, 6 Dec 13:46: "the HTML already
 * exists, so instead of a download prompt, it should open the already existing HTML in my default browser"; Anorak).
 * Only an .html/.htm an agent sent (a handed-out id), still there, at an absolute path: never served from this origin
 * (it takes agent commands), so the browser reads it from the disk. The command that opens it, for this platform.
 */
export function sentPageOpener(id, platform = process.platform) {
  const f = byId.get(id);
  if (!f) throw new Error('unknown file');
  const named = path.resolve(f.path);
  if (!/^\.html?$/i.test(path.extname(named))) throw new Error(`${path.basename(named)} is not a web page`);
  // The real file, links followed (Citizens): a page.html that is a link to something else opens nothing.
  let p = null;
  let st = null;
  try { p = fs.realpathSync.native(named); st = fs.statSync(p); } catch { /* gone */ }
  if (!p || !st || !st.isFile()) throw new Error(`${path.basename(named)} is gone`);
  if (!/^\.html?$/i.test(path.extname(p))) throw new Error(`${path.basename(named)} leads to ${path.basename(p)}, not a web page`);
  if (f.identity) {
    if (path.relative(named, p)) throw new Error('the attached file changed; send it again');
    let lst = null;
    try { lst = fs.lstatSync(p, { bigint: true }); } catch { /* gone */ }
    if (!lst || fileIdentity(lst) !== f.identity) throw new Error('the attached file changed; send it again');
  }
  // explorer.exe opens a file with its default program and shows no console; a path starting with '/' would be a switch.
  if (platform === 'win32') {
    if (!path.win32.isAbsolute(p) || p.startsWith('/')) throw new Error('not a full path');
    // explorer.exe splits its command line on commas (its /select,<path> form): such a page is not opened (Merge Goat).
    if (p.includes(',')) throw new Error(`${path.basename(p)} has a comma in its path: it cannot be opened this way`);
    return { command: 'explorer.exe', args: [p], path: p };
  }
  return { command: platform === 'darwin' ? 'open' : 'xdg-open', args: [p], path: p };
}

const MAX_EXTERNAL_URL_LEN = 2048;

/**
 * Open an http(s) URL in the owner's system default browser (e.g. Brave) without passing through any shell.
 * Accepts ONLY http:// or https:// with no control characters, whitespace, or embedded credentials.
 */
export function externalUrlOpener(raw, platform = process.platform) {
  if (typeof raw !== 'string') throw new Error('a web address is required');
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_EXTERNAL_URL_LEN) throw new Error('web address is empty or too long');
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) throw new Error('invalid characters in web address');
  let parsed;
  try { parsed = new URL(trimmed); } catch { throw new Error('not a valid web address'); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('only http and https web addresses can be opened');
  }
  if (parsed.username || parsed.password) throw new Error('web addresses with credentials cannot be opened');
  if (!parsed.hostname) throw new Error('web address needs a host');
  const url = parsed.href;
  if (!/^https?:\/\//i.test(url) || /[\u0000-\u001f\u007f\s"]/.test(url)) {
    throw new Error('not a safe web address');
  }
  // Never pass through cmd.exe or powershell.exe. rundll32 url.dll,FileProtocolHandler invokes Win32 ShellExecute
  // directly on the validated http(s) URL and preserves commas, &, ?, # and % without splitting or shell expansion.
  // windowsHide MUST be false on Windows: rundll32 forwards SW_HIDE to the browser it launches (Merge Goat 5569).
  if (platform === 'win32') {
    const sysRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
    return { command: path.win32.join(sysRoot, 'System32', 'rundll32.exe'), args: ['url.dll,FileProtocolHandler', url], url, windowsHide: false };
  }
  return { command: platform === 'darwin' ? 'open' : 'xdg-open', args: [url], url, windowsHide: false };
}
