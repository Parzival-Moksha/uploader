import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { registerThreadAttachment } from './files.js';
import { resolveOrigin } from './origin.js';

/**
 * shell: me.mjs send, then the same SendUserFile card Claude already plays.
 * native: not an ACP runtime, so Claude keeps SendUserFile.
 * off: say nothing (not owned, or an ACP agent that is remote or kept to its allowed list).
 * acpRuntimes is ACP_RUNTIMES. Every local name in it is included. Codex, Grok and Gemini are the ones proved end to end.
 */
export function threadFileMode(agent, acpRuntimes) {
  if (!agent || agent.kind !== 'owned') return 'off';
  if (!acpRuntimes || !Object.hasOwn(acpRuntimes, agent.runtime)) return 'native';
  return agent.remote || agent.allowedOnly ? 'off' : 'shell';
}

/** Whether an owned local agent's Markdown file links may be resolved inside its own approved roots. */
export function canResolveThreadFiles(agent) {
  return Boolean(agent && agent.kind === 'owned' && !agent.remote && !agent.allowedOnly && !agent.building?.onlineMission && agent.cwd);
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const WEB_ROOT_PREFIX = /^\/(?:generated-(?:images|voices|videos|music)\/|file\/|api\/|w\/|merlin\/|ui\/)/i;
const MAX_LINE_LEN = 8192;
const MAX_EXTRACT_TARGETS = 256;
const MAX_TRIED_TARGETS = 64;

/**
 * Strip fenced code blocks and inline code spans, then capture the trimmed target inside `(...)` of Markdown
 * `![...](...)` and `[...](...)` expressions. Supports one level of balanced parentheses in file names (e.g.
 * `My Song (1).mp3`) and bounds line length + repetitions to avoid quadratic backtracking on pathological text.
 */
export function extractMarkdownTargets(text, { max = MAX_EXTRACT_TARGETS } = {}) {
  if (typeof text !== 'string' || !text.includes('](')) return [];
  const lines = text.split('\n');
  let inFence = false;
  const targets = [];
  const seen = new Set();
  for (const line of lines) {
    if (targets.length >= max) break;
    if (line.startsWith('```')) { inFence = !inFence; continue; }
    if (inFence) continue;
    if (line.length > MAX_LINE_LEN || !line.includes('](')) continue;
    // Drop inline code spans so examples like `[a](b.html)` are ignored.
    const clean = line.replace(/`[^`\n]{0,2048}`/g, '');
    const re = /!?\[[^\]]{0,512}\]\(((?:\([^()\n]{0,64}\)|[^()\n]){1,1024})\)/g;
    let m;
    while ((m = re.exec(clean)) !== null) {
      const target = m[1].trim();
      if (!target || seen.has(target)) continue;
      seen.add(target);
      targets.push(target);
      if (targets.length >= max) break;
    }
  }
  return targets;
}

/** Strip optional Markdown `<...>` angle brackets and trailing quoted title (`path "title"` / `path 'title'`). */
function unwrapMarkdownTarget(raw) {
  let s = raw.trim();
  if (!s) return null;
  if (s.startsWith('<')) {
    const close = s.indexOf('>');
    if (close <= 1) return null;
    const after = s.slice(close + 1).trim();
    if (after && !/^(?:"[^"\n]*"|'[^'\n]*')$/.test(after)) return null;
    return s.slice(1, close).trim();
  }
  // Trailing Markdown link title after whitespace: e.g. `Song.mp3 "the song"` or `Song.mp3 'the song'`.
  const titled = /^(.+?)[ \t]+(?:"[^"\n]*"|'[^'\n]*')$/.exec(s);
  if (titled) s = titled[1].trim();
  return s || null;
}

/** Convert a single candidate string into a plain local path (rejecting URLs, UNC/network paths, and streams). */
function normalizePlainPath(s, platform = process.platform) {
  if (!s || /[\u0000-\u001f\u007f]/.test(s)) return null;
  if (s.startsWith('#') || s.startsWith('//') || s.startsWith('\\\\')) return null;
  let p = s;
  if (/^file:/i.test(p)) {
    // Only local `file:///...` with an empty host; `file://host/...` and `file:////...` stay refused.
    if (!/^file:\/\/\//i.test(p)) return null;
    p = p.slice('file:///'.length);
    if (!p || p.startsWith('/') || p.startsWith('\\')) return null;
    // On POSIX, `file:///home/a` -> `/home/a`. On Windows, `file:///C:/a` -> `C:/a` (reject non-drive root).
    if (platform !== 'win32') p = `/${p}`;
    else if (!/^[a-zA-Z]:[\\/]/.test(p)) return null;
  } else {
    // Antigravity-style `/C:/...` on Windows -> `C:/...`.
    if (platform === 'win32' && /^\/[a-zA-Z]:[\\/]/.test(p)) p = p.slice(1);
    // Windows drive-relative path (`C:foo` without slash): never a safe target.
    if (/^[a-zA-Z]:(?![\\/])/.test(p)) return null;
    // Any URL scheme (`http:`, `https:`, `mailto:`, `javascript:`, `data:`, ...) except Windows drive letter.
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p) && !/^[a-zA-Z]:[\\/]/.test(p)) return null;
    // Web-origin root paths (`/generated-images/...`, `/file/...`, etc.) stay browser URLs; on Windows any leading `/` is web-root.
    if (p.startsWith('/') && (platform === 'win32' || WEB_ROOT_PREFIX.test(p))) return null;
  }
  // Reject UNC/network escapes or NTFS alternate data streams (any `:` after a Windows drive letter).
  if (p.startsWith('//') || p.startsWith('\\\\')) return null;
  if (platform === 'win32') {
    const rest = /^[a-zA-Z]:[\\/]/.test(p) ? p.slice(2) : p;
    if (rest.includes(':')) return null;
  }
  return p;
}

/** Strip a trailing `#fragment` (e.g. `#top`, `#L3`) or numeric `:line` on a file path (`notes.md:3`, never `:x` streams or `scheme:123`). */
function stripLocatorSuffix(s) {
  let out = s;
  const hash = out.indexOf('#');
  if (hash > 0) out = out.slice(0, hash);
  const lineSuffix = /^(.+\.[a-zA-Z0-9]{1,8}):\d+(?:(?::|-)\d+)?$/.exec(out);
  if (lineSuffix) out = lineSuffix[1];
  return out;
}

/** Ordered list of normalized local path variants to try (raw first so literal `#`/`%` filenames win). */
function localPathVariants(target, platform = process.platform) {
  if (!target || FORBIDDEN_KEYS.has(target) || /[\u0000-\u001f\u007f]/.test(target)) return [];
  const unwrapped = unwrapMarkdownTarget(target);
  if (!unwrapped) return [];
  // Fast reject non-file URL schemes and network paths before any decoding or disk work.
  if (unwrapped.startsWith('#') || unwrapped.startsWith('//') || unwrapped.startsWith('\\\\')) return [];
  const stripped = stripLocatorSuffix(unwrapped);
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(stripped) && !/^file:\/\/\//i.test(stripped) && !/^[a-zA-Z]:[\\/]/.test(stripped)) {
    return [];
  }
  const variants = [];
  const add = (rawCandidate) => {
    const plain = normalizePlainPath(rawCandidate, platform);
    if (plain && !variants.includes(plain)) variants.push(plain);
  };
  const tryDecodeOnce = (rawCandidate) => {
    if (!rawCandidate.includes('%')) return null;
    try { return decodeURIComponent(rawCandidate); } catch { return null; }
  };
  // 1. Raw path first (preserves literal `#` or `%` in exact file names).
  add(unwrapped);
  // 2. Without `#fragment` / `:line` suffix (e.g. `notes.md:3`, `notes.md#top`).
  if (stripped !== unwrapped) add(stripped);
  // 3. Percent-decoded once (e.g. `My%20Song.mp3`, `S%C3%B3ng.mp3`, `file:///C:/.../My%20Song.mp3`).
  const decRaw = tryDecodeOnce(unwrapped);
  if (decRaw && decRaw !== unwrapped) {
    add(decRaw);
    const decStripped = stripLocatorSuffix(decRaw);
    if (decStripped !== decRaw) add(decStripped);
  }
  if (stripped !== unwrapped) {
    const decStripped = tryDecodeOnce(stripped);
    if (decStripped && decStripped !== stripped) add(decStripped);
  }
  return variants;
}

/**
 * Resolve Markdown local file links/media in an agent's assistant text strictly inside `roots` ([cwd, scratch]).
 * Returns a plain map `{ [rawTrimmedTarget]: EngineAttachment }` (opaque UUIDs + fileIdentity) or null if none matched.
 */
export function resolveMarkdownFiles(text, roots, { max = 24, maxTried = MAX_TRIED_TARGETS, platform = process.platform } = {}) {
  const validRoots = Array.isArray(roots) ? roots.filter((r) => typeof r === 'string' && r) : [];
  if (!validRoots.length) return null;
  const cwd = validRoots[0];
  const targets = extractMarkdownTargets(text);
  if (!targets.length) return null;
  const out = Object.create(null);
  let count = 0;
  let tried = 0;
  for (const target of targets) {
    if (count >= max || tried >= maxTried) break;
    const variants = localPathVariants(target, platform);
    if (!variants.length) continue;
    tried += 1;
    for (const plain of variants) {
      const isAbs = platform === 'win32'
        ? path.win32.isAbsolute(plain)
        : path.isAbsolute(plain);
      const candidate = isAbs ? path.resolve(plain) : path.resolve(cwd, plain);
      const allowedRoots = isAbs ? validRoots : [cwd];
      try {
        out[target] = registerThreadAttachment(candidate, allowedRoots);
        count += 1;
        break;
      } catch { /* try next normalized variant or skip */ }
    }
  }
  return count ? { ...out } : null;
}

/** The spawn secret selects the only thread and working roots this request can use. */
export function attachThreadFile(file, ctx, agents, { eligible, scratchFolderFor, emit }) {
  const origin = resolveOrigin({ ctx, agents });
  if (origin.kind !== 'agent') throw new Error('attach files from your own Oasis agent');
  const agent = agents.find((a) => a.id === origin.id);
  if (!agent || !eligible(agent)) throw new Error('this agent cannot attach a local thread file');
  const attachment = registerThreadAttachment(file, [agent.cwd, scratchFolderFor(agent.name)]);
  const toolUseId = randomUUID();
  const card = { toolUseId, name: 'SendUserFile', parentToolUseId: null, threadOnly: true };
  emit(agent.id, 'tool.start', { ...card, summary: `Sent ${attachment.name}` });
  emit(agent.id, 'tool.end', { ...card, isError: false, attachments: [attachment] });
  return { ok: true, data: { name: attachment.name } };
}
