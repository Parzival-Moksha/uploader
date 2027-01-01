// ░▒▓ THREAD MISSION LINKS — turn Mindcraft mission mentions & cards in agent threads into clickable UI ▓▒░
// The owner, 11 Dec 15:30 & 30 Dec 22:17 (docs/missions/thread-mission-cards.md):
//   - Inline mentions inside normal prose render as compact clickable MissionLinkChips.
//   - Explicit `::mission[...]` / `[mission:...]` lines and standalone mission link/path paragraphs
//     render as rich clickable ThreadMissionCards with live stats (multiplier, est. minutes, score,
//     state, who/by, short recap). Clicking opens that exact mission directly in Mindcraft.
// Pure module: URL resolution, catalog indexing, block card parsing, and safe inline mention splitting.
// Never reads or exposes Carbon `predict`.

import type { CarbonMission } from './carbon-missions'
import { missionMultiplier } from './mission-xp'
import type { Mission, MissionColumn } from './village-missions'

export type MissionLane = 'carbon' | 'silicon'

export interface MissionIndexEntry {
  lane: MissionLane
  /** Plain markdown filename, e.g. `publish-093.md` or `thread-edit-diffs.md`. */
  file: string
  /** Display title from `# Title`. */
  title: string
  /** Raw state string (`open`, `parked`, `answered`, `idea`, `agreed`, `doing`, `shipped`, `verified`). */
  state?: string
  /** Priority 0..1 (`ease * impact * urgency / 125`), or null when unscored. */
  priority?: number | null
  /** XP multiplier via `missionMultiplier(priority)`, or null when unscored. */
  multiplier?: number | null
  /** Estimated minutes (Carbon missions), or null. */
  minutes?: number | null
  ease?: number | null
  impact?: number | null
  urgency?: number | null
  /** Carbon mission kind (`'task' | 'question'`). */
  kind?: 'task' | 'question'
  /** Silicon kanban column (`'to do' | 'doing' | 'done'`). */
  column?: MissionColumn
  /** Asker (`by` on Carbon) or owner/agent (`who` on Silicon). */
  who?: string
  /** Carbon group label when set (e.g. `'Only you'`, `'Your taste'`, `'Your call'`). */
  group?: string
  /** Short plain-text `blocks` value (Carbon), when set. */
  blocks?: string
  /** Short 1-2 line plain-text summary (<= ~140 chars), never derived from `predict`. */
  recap?: string
}

export interface MissionLinkRef {
  lane: MissionLane
  file: string
  title?: string
  state?: string
  priority?: number | null
  multiplier?: number | null
  minutes?: number | null
  ease?: number | null
  impact?: number | null
  urgency?: number | null
  kind?: 'task' | 'question'
  column?: MissionColumn
  who?: string
  group?: string
  blocks?: string
  recap?: string
}

export interface MissionCatalog {
  byLaneFile: Map<string, MissionIndexEntry>
  byFile: Map<string, MissionIndexEntry>
  bySlug: Map<string, MissionIndexEntry>
  titles: MissionIndexEntry[]
}

export type InlineMissionSegment =
  | { type: 'text'; text: string }
  | { type: 'mission'; text: string; ref: MissionLinkRef }

export type MissionCardBlock =
  | { type: 'markdown'; text: string }
  | { type: 'mission-card'; ref: MissionLinkRef; fallbackLabel?: string }

const IGNORED_FILES = new Set(['readme.md', 'open.md', 'missions.md', 'index.md'])
const EMPTY_CATALOG: MissionCatalog = {
  byLaneFile: new Map(),
  byFile: new Map(),
  bySlug: new Map(),
  titles: [],
}

export function emptyMissionCatalog(): MissionCatalog {
  return EMPTY_CATALOG
}

function isSafeMissionFile(file: string): boolean {
  if (!file || file.startsWith('.') || file.includes('..') || /[\\/:*?"<>|\u0000-\u001f]/.test(file)) return false
  if (!/\.md$/i.test(file)) return false
  return !IGNORED_FILES.has(file.toLowerCase())
}

function stripMarkdownPlain(raw: string): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/[*_~]+/g, '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/^(?:[-*]|\d+\.)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Trim a plain-text recap cleanly at word boundaries to at most `maxLen` characters. */
export function trimMissionRecap(raw: string | null | undefined, maxLen = 140): string | undefined {
  if (!raw) return undefined
  const clean = stripMarkdownPlain(raw)
  if (!clean) return undefined
  if (clean.length <= maxLen) return clean
  const slice = clean.slice(0, maxLen - 1)
  const lastSpace = slice.lastIndexOf(' ')
  const cut = lastSpace >= Math.floor(maxLen * 0.55) ? slice.slice(0, lastSpace) : slice
  return `${cut.replace(/[\s,.;:–-]+$/, '')}…`
}

function matchFenceOpen(trimmed: string): { char: '`' | '~'; len: number } | null {
  const tick = /^(`{3,})[^`]*$/.exec(trimmed)
  if (tick) return { char: '`', len: tick[1].length }
  const tilde = /^(~{3,}).*$/.exec(trimmed)
  if (tilde) return { char: '~', len: tilde[1].length }
  return null
}

function isFenceClose(trimmed: string, fenceChar: '`' | '~', fenceLen: number): boolean {
  if (trimmed.length < fenceLen) return false
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] !== fenceChar) return false
  }
  return true
}

function firstPlainBodyLine(body: string | null | undefined): string | undefined {
  if (!body) return undefined
  // Strip single-line and multiline HTML comments before picking the first visible line.
  const withoutComments = body
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!--[\s\S]*$/g, '')
  const lines = withoutComments.split('\n')
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (fenceChar) {
      if (isFenceClose(trimmed, fenceChar, fenceLen)) {
        fenceChar = null
        fenceLen = 0
      }
      continue
    }
    const opened = matchFenceOpen(trimmed)
    if (opened) {
      fenceChar = opened.char
      fenceLen = opened.len
      continue
    }
    if (!trimmed) continue
    if (trimmed.startsWith('#') || /^---+$/.test(trimmed) || trimmed.startsWith('|')) continue
    if (/^!\[[^\]]*\]\([^)]*\)$/.test(trimmed)) continue
    const plain = stripMarkdownPlain(trimmed)
    if (plain) return plain
  }
  return undefined
}

const CARBON_GROUP_LABELS: Record<string, string> = {
  'only-you': 'Only you',
  taste: 'Your taste',
  call: 'Your call',
}

export function carbonGroupShortLabel(group: string | null | undefined): string | undefined {
  if (!group) return undefined
  return CARBON_GROUP_LABELS[group.trim().toLowerCase()]
}

/** Format a numeric multiplier cleanly: `4×`, `4.2×`, `1.5×`. */
export function formatMissionMultiplier(multiplier: number | null | undefined): string | null {
  if (typeof multiplier !== 'number' || !Number.isFinite(multiplier) || multiplier <= 0) return null
  const rounded = Math.round(multiplier * 10) / 10
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}×`
}

/** Format a mission filename into a readable fallback title when catalog metadata hasn't loaded yet. */
export function humanizeMissionFile(file: string): string {
  const stem = file.replace(/\.md$/i, '').replace(/^\d{4}-\d{2}-\d{2}[_-]/, '')
  const spaced = stem.replace(/[-_]+/g, ' ').trim()
  if (!spaced) return file.replace(/\.md$/i, '')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** Build a catalog entry from a Carbon mission (strictly omits `predict`). */
export function carbonEntryFromMission(m: Partial<CarbonMission> & { file: string; title: string }): MissionIndexEntry {
  const priority = typeof m.priority === 'number' && Number.isFinite(m.priority) ? m.priority : null
  const multiplier = priority !== null ? missionMultiplier(priority) : null
  const minutes = typeof m.minutes === 'number' && Number.isFinite(m.minutes) && m.minutes > 0 ? m.minutes : null
  const who = typeof m.by === 'string' && m.by.trim() ? m.by.trim() : undefined
  const group = carbonGroupShortLabel(m.group)
  const blocks = trimMissionRecap(m.blocks, 80)
  // Prefer recommend -> blocks -> first plain line of body. NEVER inspect `predict`.
  const recap = trimMissionRecap(m.recommend, 140)
    || trimMissionRecap(m.blocks, 140)
    || trimMissionRecap(firstPlainBodyLine(m.body), 140)

  return {
    lane: 'carbon',
    file: m.file,
    title: (m.title || '').trim(),
    ...(m.state ? { state: m.state } : {}),
    ...(priority !== null ? { priority, multiplier } : {}),
    ...(minutes !== null ? { minutes } : {}),
    ...(typeof m.ease === 'number' ? { ease: m.ease } : {}),
    ...(typeof m.impact === 'number' ? { impact: m.impact } : {}),
    ...(typeof m.urgency === 'number' ? { urgency: m.urgency } : {}),
    ...(m.kind === 'task' || m.kind === 'question' ? { kind: m.kind } : {}),
    ...(who ? { who } : {}),
    ...(group ? { group } : {}),
    ...(blocks ? { blocks } : {}),
    ...(recap ? { recap } : {}),
  }
}

/** Build a catalog entry from a Silicon mission. */
export function siliconEntryFromMission(m: Partial<Mission> & { file: string; title: string }): MissionIndexEntry {
  const priority = typeof m.priority === 'number' && Number.isFinite(m.priority) ? m.priority : null
  const multiplier = priority !== null ? missionMultiplier(priority) : null
  const who = typeof m.who === 'string' && m.who.trim() ? m.who.trim() : undefined
  const recap = trimMissionRecap(m.stands, 140)
    || trimMissionRecap(m.tldr, 140)
    || trimMissionRecap(m.doneWhen, 140)

  return {
    lane: 'silicon',
    file: m.file,
    title: (m.title || '').trim(),
    ...(m.state ? { state: m.state } : {}),
    ...(priority !== null ? { priority, multiplier } : {}),
    ...(typeof m.ease === 'number' ? { ease: m.ease } : {}),
    ...(typeof m.impact === 'number' ? { impact: m.impact } : {}),
    ...(typeof m.urgency === 'number' ? { urgency: m.urgency } : {}),
    ...(m.column ? { column: m.column } : {}),
    ...(who ? { who } : {}),
    ...(recap ? { recap } : {}),
  }
}

function refFromEntry(entry: MissionIndexEntry): MissionLinkRef {
  const ref: MissionLinkRef = {
    lane: entry.lane,
    file: entry.file,
  }
  if (entry.title) ref.title = entry.title
  if (entry.state) ref.state = entry.state
  if (entry.priority !== undefined) ref.priority = entry.priority
  if (entry.multiplier !== undefined) ref.multiplier = entry.multiplier
  if (entry.minutes !== undefined) ref.minutes = entry.minutes
  if (entry.ease !== undefined) ref.ease = entry.ease
  if (entry.impact !== undefined) ref.impact = entry.impact
  if (entry.urgency !== undefined) ref.urgency = entry.urgency
  if (entry.kind !== undefined) ref.kind = entry.kind
  if (entry.column !== undefined) ref.column = entry.column
  if (entry.who !== undefined) ref.who = entry.who
  if (entry.group !== undefined) ref.group = entry.group
  if (entry.blocks !== undefined) ref.blocks = entry.blocks
  if (entry.recap !== undefined) ref.recap = entry.recap
  return ref
}

function entryRank(entry: MissionIndexEntry): number {
  const s = (entry.state || '').toLowerCase()
  const active = entry.lane === 'carbon'
    ? s === 'open'
    : s !== 'shipped' && s !== 'verified' && s !== 'done' && s !== 'answered'
  return (entry.lane === 'carbon' ? 2 : 0) + (active ? 1 : 0)
}

function preferEntry(prev: MissionIndexEntry | undefined, next: MissionIndexEntry): MissionIndexEntry {
  if (!prev) return next
  return entryRank(next) > entryRank(prev) ? next : prev
}

function isMatchableTitle(title: string): boolean {
  const t = title.trim()
  if (t.length < 6) return false
  const words = t.split(/\s+/).filter(Boolean)
  return words.length >= 2 || t.length >= 10
}

/** Build a lookup index from Carbon (`docs/questions`) and Silicon (`docs/missions`) lists. */
export function buildMissionCatalog(entries: readonly MissionIndexEntry[]): MissionCatalog {
  if (!entries.length) return EMPTY_CATALOG
  const byLaneFile = new Map<string, MissionIndexEntry>()
  const byFile = new Map<string, MissionIndexEntry>()
  const bySlug = new Map<string, MissionIndexEntry>()
  const byTitle = new Map<string, MissionIndexEntry>()

  for (const raw of entries) {
    if (!isSafeMissionFile(raw.file)) continue
    const priority = typeof raw.priority === 'number' && Number.isFinite(raw.priority) ? raw.priority : undefined
    const multiplier = typeof raw.multiplier === 'number' && Number.isFinite(raw.multiplier)
      ? raw.multiplier
      : (priority !== undefined ? missionMultiplier(priority) : undefined)
    const entry: MissionIndexEntry = {
      lane: raw.lane,
      file: raw.file,
      title: (raw.title || '').trim(),
      ...(raw.state ? { state: raw.state } : {}),
      ...(priority !== undefined ? { priority } : {}),
      ...(multiplier !== undefined ? { multiplier } : {}),
      ...(typeof raw.minutes === 'number' && Number.isFinite(raw.minutes) && raw.minutes > 0 ? { minutes: raw.minutes } : {}),
      ...(typeof raw.ease === 'number' ? { ease: raw.ease } : {}),
      ...(typeof raw.impact === 'number' ? { impact: raw.impact } : {}),
      ...(typeof raw.urgency === 'number' ? { urgency: raw.urgency } : {}),
      ...(raw.kind ? { kind: raw.kind } : {}),
      ...(raw.column ? { column: raw.column } : {}),
      ...(raw.who?.trim() ? { who: raw.who.trim() } : {}),
      ...(raw.group?.trim() ? { group: raw.group.trim() } : {}),
      ...(raw.blocks?.trim() ? { blocks: raw.blocks.trim() } : {}),
      ...(raw.recap?.trim() ? { recap: raw.recap.trim() } : {}),
    }
    const lowerFile = entry.file.toLowerCase()
    byLaneFile.set(`${entry.lane}:${lowerFile}`, entry)
    byFile.set(lowerFile, preferEntry(byFile.get(lowerFile), entry))

    const stem = lowerFile.replace(/\.md$/i, '')
    if (stem.includes('-') && stem.length >= 8) {
      bySlug.set(stem, preferEntry(bySlug.get(stem), entry))
    }

    if (isMatchableTitle(entry.title)) {
      const lowerTitle = entry.title.toLowerCase()
      byTitle.set(lowerTitle, preferEntry(byTitle.get(lowerTitle), entry))
    }
  }

  const titles = [...byTitle.values()].sort((a, b) => b.title.length - a.title.length)
  return { byLaneFile, byFile, bySlug, titles }
}

/**
 * Resolve a Markdown link target (`[label](url)`) to a Mindcraft mission when it points to
 * `docs/questions/<file>.md`, `docs/missions/<file>.md`, `data/...`, or a bare known mission filename.
 */
export function resolveMissionUrl(rawUrl: string, catalog?: MissionCatalog | null): MissionLinkRef | null {
  if (!rawUrl || /[\u0000-\u001f\u007f]/.test(rawUrl)) return null
  let url = rawUrl.trim()
  if (url.startsWith('<') && url.endsWith('>')) url = url.slice(1, -1).trim()
  if (!url || url.startsWith('//') || url.startsWith('\\\\')) return null
  if (/^(?:https?|mailto|javascript|data|vbscript):/i.test(url)) return null

  // Strip optional file:// scheme and line/section anchor or query.
  if (/^file:/i.test(url)) {
    url = url.replace(/^file:\/\//i, '').replace(/^\/(?=[A-Za-z]:[\\/])/, '')
  }
  const clean = url.split(/[?#]/)[0].replace(/\\/g, '/')
  let decoded = clean
  try { decoded = decodeURIComponent(clean) } catch { /* keep as-is */ }

  // Explicit docs/questions, docs/missions, data/questions, data/missions, or ../questions / missions path.
  const folderMatch = /(?:^|\/)(?:(?:docs|data)\/)?(questions|missions)\/([^/]+\.md)$/i.exec(decoded)
  if (folderMatch) {
    const lane: MissionLane = folderMatch[1].toLowerCase() === 'questions' ? 'carbon' : 'silicon'
    const file = folderMatch[2]
    if (!isSafeMissionFile(file)) return null
    const hit = catalog?.byLaneFile.get(`${lane}:${file.toLowerCase()}`)
    return hit ? refFromEntry(hit) : { lane, file }
  }

  // Bare filename (`publish-093.md` or `./publish-093.md`): only when it exists in the Mindcraft catalog.
  const bareMatch = /^(?:\.\/)?([^/]+\.md)$/i.exec(decoded)
  if (bareMatch && catalog) {
    const file = bareMatch[1]
    if (!isSafeMissionFile(file)) return null
    const hit = catalog.byFile.get(file.toLowerCase())
    if (hit) return refFromEntry(hit)
  }

  return null
}

/**
 * Resolve an explicit `::mission[target]` or `[mission:target]` directive.
 * Works both when hydrated from the catalog and gracefully before the catalog finishes loading
 * (or offline/hosted) for any valid mission filename or questions/missions path.
 */
export function resolveMissionDirectiveTarget(rawTarget: string, catalog?: MissionCatalog | null): MissionLinkRef | null {
  if (!rawTarget || /[\u0000-\u001f\u007f]/.test(rawTarget)) return null
  const trimmed = rawTarget.trim().replace(/^`([^`]+)`$/, '$1').trim()
  if (!trimmed) return null

  const viaUrl = resolveMissionUrl(trimmed, catalog)
  if (viaUrl) return viaUrl

  // Bare hyphenated slug when present in catalog (e.g. `::mission[thread-edit-diffs]`)
  if (/^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(trimmed) && catalog) {
    const hit = catalog.bySlug.get(trimmed.toLowerCase())
    if (hit) return refFromEntry(hit)
  }

  // Bare safe `.md` filename before catalog loads (e.g. `::mission[2026-12-30_visa-google-form.md]`):
  // infer Carbon for dated question filenames (`YYYY-MM-DD_...`), else Silicon; upgrades when catalog loads.
  const bare = trimmed.replace(/^\.\//, '')
  if (!bare.includes('/') && !bare.includes('\\') && isSafeMissionFile(bare)) {
    const hit = catalog?.byFile.get(bare.toLowerCase())
    if (hit) return refFromEntry(hit)
    const inferredLane: MissionLane = /^\d{4}-\d{2}-\d{2}_/.test(bare) ? 'carbon' : 'silicon'
    return { lane: inferredLane, file: bare }
  }

  return null
}

const EXPLICIT_DIRECTIVE_RE = /^(?:::mission\[([^\]]+)\]|\[mission:([^\]]+)\])$/i
const STANDALONE_MD_LINK_RE = /^\[([^\]]+)\]\(([^)\s]+)\)$/
const STANDALONE_PATH_RE = /^`?((?:file:\/\/\/)?(?:\/?[A-Za-z]:[\\/])?(?:[A-Za-z0-9._~+-]+[\\/])*?(?:(?:docs|data)[\\/])?(?:questions|missions)[\\/][A-Za-z0-9][A-Za-z0-9._-]*\.md(?:#[A-Za-z0-9._-]+)?)`?$/i

/** Parse a single line as an explicit `::mission[...]` / `[mission:...]` directive. */
export function parseExplicitMissionDirective(line: string, catalog?: MissionCatalog | null): MissionLinkRef | null {
  const m = EXPLICIT_DIRECTIVE_RE.exec(line.trim())
  if (!m) return null
  return resolveMissionDirectiveTarget(m[1] ?? m[2] ?? '', catalog)
}

/** Parse a standalone paragraph line (single markdown mission link or single bare mission path). */
function parseStandaloneMissionLine(
  line: string,
  catalog?: MissionCatalog | null,
): { ref: MissionLinkRef; fallbackLabel?: string } | null {
  const trimmed = line.trim()
  if (!trimmed) return null

  const mdLink = STANDALONE_MD_LINK_RE.exec(trimmed)
  if (mdLink) {
    const label = mdLink[1].trim()
    const url = mdLink[2].trim()
    const ref = resolveMissionUrl(url, catalog)
    if (!ref) return null
    return { ref, ...(label ? { fallbackLabel: label } : {}) }
  }

  const barePath = STANDALONE_PATH_RE.exec(trimmed)
  if (barePath) {
    const ref = resolveMissionUrl(barePath[1], catalog)
    if (!ref) return null
    return { ref }
  }

  return null
}

/**
 * Split markdown text into interleaved markdown segments and rich Mission Card blocks.
 * - Never matches inside fenced code blocks (``` / ~~~) or `<think>...</think>` blocks.
 * - Explicit `::mission[...]` / `[mission:...]` lines always become cards.
 * - Standalone paragraphs consisting solely of one mission link `[Title](url)` or bare mission path
 *   (`docs/questions/...md`, `docs/missions/...md`) promote to cards; inline mentions inside prose or
 *   list items stay in the markdown segment and render as compact MissionLinkChips.
 */
export function splitMissionCardBlocks(text: string, catalog?: MissionCatalog | null): MissionCardBlock[] {
  if (!text) return []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')

  // First pass: mark lines inside fenced code blocks (matching char & closing length >= opening length)
  // or <think>...</think> blocks (processing every tag on each line in sequential order).
  const skip = new Uint8Array(lines.length)
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  let inThink = false
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const trimmed = line.trim()
    if (!inThink) {
      if (fenceChar) {
        skip[i] = 1
        if (isFenceClose(trimmed, fenceChar, fenceLen)) {
          fenceChar = null
          fenceLen = 0
        }
        continue
      }
      const opened = matchFenceOpen(trimmed)
      if (opened) {
        fenceChar = opened.char
        fenceLen = opened.len
        skip[i] = 1
        continue
      }
    }
    let lineTouchesThink = inThink
    const thinkTagRe = /<(\/)?think>/gi
    let tagMatch: RegExpExecArray | null
    while ((tagMatch = thinkTagRe.exec(line)) !== null) {
      lineTouchesThink = true
      inThink = !tagMatch[1]
    }
    if (lineTouchesThink) skip[i] = 1
  }

  // Second pass: identify explicit directives first so adjacent standalone lines know their boundaries
  const directives: Array<MissionLinkRef | null> = lines.map((line, i) =>
    skip[i] ? null : parseExplicitMissionDirective(line, catalog),
  )

  const blocks: MissionCardBlock[] = []
  let mdBuf: string[] = []
  const flushMd = () => {
    while (mdBuf.length && !mdBuf[0].trim()) mdBuf.shift()
    while (mdBuf.length && !mdBuf[mdBuf.length - 1].trim()) mdBuf.pop()
    if (mdBuf.length) {
      blocks.push({ type: 'markdown', text: mdBuf.join('\n') })
      mdBuf = []
    }
  }

  const isBoundary = (index: number): boolean => {
    if (index < 0 || index >= lines.length) return true
    if (!lines[index].trim()) return true
    if (directives[index] !== null) return true
    return false
  }

  for (let i = 0; i < lines.length; i += 1) {
    if (skip[i]) {
      mdBuf.push(lines[i])
      continue
    }
    const directive = directives[i]
    if (directive) {
      flushMd()
      blocks.push({ type: 'mission-card', ref: directive })
      continue
    }
    if (isBoundary(i - 1) && isBoundary(i + 1)) {
      const standalone = parseStandaloneMissionLine(lines[i], catalog)
      if (standalone) {
        flushMd()
        blocks.push({
          type: 'mission-card',
          ref: standalone.ref,
          ...(standalone.fallbackLabel ? { fallbackLabel: standalone.fallbackLabel } : {}),
        })
        continue
      }
    }
    mdBuf.push(lines[i])
  }
  flushMd()
  return blocks
}

const WEB_URL_RE = /https?:\/\/[^\s<>()]+/gi
const EXPLICIT_PATH_RE = /(?:file:\/\/\/)?(?:\/?[A-Za-z]:[\\/])?(?:[A-Za-z0-9._~+-]+[\\/])*?(?:docs|data)[\\/](questions|missions)[\\/]([A-Za-z0-9][A-Za-z0-9._-]*\.md)(?:#[A-Za-z0-9._-]+)?/gi
const BARE_MD_RE = /[A-Za-z0-9][A-Za-z0-9._-]*\.md\b/gi
const SLUG_RE = /[a-z0-9]+(?:-[a-z0-9]+)+/gi

const WORD_CHAR = /[A-Za-z0-9_]/
const PATH_PRE = /[A-Za-z0-9_:/\\.-]/
const SLUG_ADJ = /[A-Za-z0-9_:/\\.-]/

interface Candidate {
  start: number
  end: number
  priority: number
  ref: MissionLinkRef
}

function insideSpans(start: number, end: number, spans: ReadonlyArray<[number, number]>): boolean {
  for (const [a, b] of spans) {
    if (start < b && end > a) return true
  }
  return false
}

/**
 * Split a plain-text or inline-code chunk into text and clickable Mindcraft mission segments.
 * Returns `null` when nothing in `text` cites a Mindcraft mission (caller keeps the original node).
 */
export function splitMissionMentions(
  text: string,
  kind: 'text' | 'code',
  catalog?: MissionCatalog | null,
): InlineMissionSegment[] | null {
  if (!text) return null

  const webSpans: Array<[number, number]> = []
  WEB_URL_RE.lastIndex = 0
  let webMatch: RegExpExecArray | null
  while ((webMatch = WEB_URL_RE.exec(text)) !== null) {
    webSpans.push([webMatch.index, webMatch.index + webMatch[0].length])
  }

  const candidates: Candidate[] = []

  // 1. Explicit docs/missions/*.md, docs/questions/*.md, data/missions/*.md, data/questions/*.md
  EXPLICIT_PATH_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = EXPLICIT_PATH_RE.exec(text)) !== null) {
    const start = m.index
    const end = start + m[0].length
    if (insideSpans(start, end, webSpans)) continue
    if (start > 0 && /[A-Za-z0-9_\\/:]/.test(text[start - 1])) continue
    const lane: MissionLane = m[1].toLowerCase() === 'questions' ? 'carbon' : 'silicon'
    const file = m[2]
    if (!isSafeMissionFile(file)) continue
    const hit = catalog?.byLaneFile.get(`${lane}:${file.toLowerCase()}`)
    candidates.push({
      start,
      end,
      priority: 4,
      ref: hit ? refFromEntry(hit) : { lane, file },
    })
  }

  if (catalog && catalog.byFile.size > 0) {
    // 2. Standalone known mission filename (`publish-093.md`)
    BARE_MD_RE.lastIndex = 0
    while ((m = BARE_MD_RE.exec(text)) !== null) {
      const start = m.index
      const end = start + m[0].length
      if (insideSpans(start, end, webSpans)) continue
      if (start > 0 && PATH_PRE.test(text[start - 1])) continue
      if (end < text.length && /[A-Za-z0-9_/-]/.test(text[end])) continue
      const hit = catalog.byFile.get(m[0].toLowerCase())
      if (!hit) continue
      candidates.push({
        start,
        end,
        priority: 3,
        ref: refFromEntry(hit),
      })
    }
  }

  if (catalog && catalog.bySlug.size > 0) {
    // 3. Standalone hyphenated mission slug (`clickable-mission-links-in-thread`)
    SLUG_RE.lastIndex = 0
    while ((m = SLUG_RE.exec(text)) !== null) {
      const start = m.index
      const end = start + m[0].length
      if (insideSpans(start, end, webSpans)) continue
      if (start > 0 && SLUG_ADJ.test(text[start - 1])) continue
      if (end < text.length && (/[A-Za-z0-9_:/\\-]/.test(text[end]) || (text[end] === '.' && end + 1 < text.length && /[A-Za-z0-9_]/.test(text[end + 1])))) continue
      const hit = catalog.bySlug.get(m[0].toLowerCase())
      if (!hit) continue
      candidates.push({
        start,
        end,
        priority: 2,
        ref: refFromEntry(hit),
      })
    }
  }

  if (kind === 'text' && catalog && catalog.titles.length > 0) {
    // 4. Exact known mission title cited in prose/lists/quotes/bold
    const lower = text.toLowerCase()
    for (const entry of catalog.titles) {
      const needle = entry.title.toLowerCase()
      let from = 0
      while (from <= lower.length - needle.length) {
        const idx = lower.indexOf(needle, from)
        if (idx === -1) break
        const end = idx + needle.length
        from = idx + 1
        if (insideSpans(idx, end, webSpans)) continue
        const startsWord = WORD_CHAR.test(needle[0])
        const endsWord = WORD_CHAR.test(needle[needle.length - 1])
        if (startsWord && idx > 0 && /[A-Za-z0-9_/\\]/.test(text[idx - 1])) continue
        if (endsWord && end < text.length && /[A-Za-z0-9_/\\]/.test(text[end])) continue
        candidates.push({
          start: idx,
          end,
          priority: 1,
          ref: refFromEntry(entry),
        })
      }
    }
  }

  if (!candidates.length) return null

  // Earliest start first; on tie, longest span then highest priority.
  candidates.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start) || b.priority - a.priority)

  const chosen: Candidate[] = []
  let cursor = 0
  for (const cand of candidates) {
    if (cand.start < cursor) continue
    chosen.push(cand)
    cursor = cand.end
  }
  if (!chosen.length) return null

  const segments: InlineMissionSegment[] = []
  let pos = 0
  for (const hit of chosen) {
    if (hit.start > pos) segments.push({ type: 'text', text: text.slice(pos, hit.start) })
    segments.push({ type: 'mission', text: text.slice(hit.start, hit.end), ref: hit.ref })
    pos = hit.end
  }
  if (pos < text.length) segments.push({ type: 'text', text: text.slice(pos) })
  return segments
}

/** Short label for a mission chip when rendered from a path or filename. */
export function missionChipLabel(matchedText: string, ref: MissionLinkRef, explicitLabel = false): string {
  if (explicitLabel && matchedText.trim()) return matchedText.trim()
  if (ref.title) return ref.title
  return ref.file.replace(/\.md$/i, '')
}
