// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// SHARED RENDERING — markdown, tool cards, collapsible blocks
// ─═̷─═̷─ॐ─═̷─═̷─ Extracted for reuse across AnorakContent + AnorakProPanel ─═̷─═̷─ॐ─═̷─═̷─
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import React, { createContext, useContext, useState } from 'react'
import { MediaBubble, type MediaType } from '../components/forge/MediaBubble'
import { attachmentKind } from './village/mission-media'
import { fmtTokens } from './anorak-engine'
import { Roll } from '@/components/ui-kit/Roll'

// Trusted media URL patterns for auto-detection
const MEDIA_URL_RE = /((?:https?:\/\/(?:localhost|127\.0\.0\.1|fal\.media|fal-cdn\.|oaidalleapiprodscus\.|replicate\.delivery)[^\s]+)|(?:\/?generated-(?:images|voices|videos|music)\/[^\s"')]+))/i

/**
 * Allowlist for markdown link and media URLs: permits http(s), optional mailto (links only),
 * and relative paths, while blocking javascript:, data:, vbscript:, file:, control chars, and protocol-relative //.
 */
export function isSafeRenderUrl(raw: string, allowMailto = false): boolean {
  if (/[\u0000-\u001f\u007f]/.test(raw)) return false
  const url = raw.trim()
  if (!url || url.startsWith('//') || url.startsWith('\\\\')) return false
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(url)
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase()
    return scheme === 'http' || scheme === 'https' || (allowMailto && scheme === 'mailto')
  }
  // Reject any other colon before the first path/query/hash delimiter (e.g. malformed schemes or drive letters).
  const firstDelim = url.search(/[/?#]/)
  const head = firstDelim === -1 ? url : url.slice(0, firstDelim)
  return !head.includes(':')
}

/**
 * A page embedded with ![title](page.html) (the owner, 28 Nov: the MP3 question's listening page showed "Failed to
 * load image" in his card; "i need to be able to listen to decide"). Framed with a sandbox of its own (scripts and
 * sound, no same-origin: it never runs with the Oasis's origin and key), with a link to open it in a tab.
 */
export function EmbeddedPage({ url, title }: { url: string; title?: string }) {
  if (!isSafeRenderUrl(url, false)) return null
  const safeUrl = url.trim()
  return (
    <span data-embedded-page={safeUrl} className="my-1.5 block">
      <iframe
        src={safeUrl}
        title={title || 'embedded page'}
        sandbox="allow-scripts allow-popups allow-forms"
        allow="autoplay"
        loading="lazy"
        className="block w-full rounded border border-white/15 bg-white"
        style={{ height: 460 }}
      />
      <span className="mt-0.5 flex gap-3 text-[11px] text-white/55">
        {title && <span>{title}</span>}
        <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: '#38bdf8' }}>open in a tab</a>
      </span>
    </span>
  )
}

const MEDIA_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'mp3', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'mp4', 'webm', 'm4v'])

export function detectMediaType(url: string): MediaType | null {
  // A page is a page, whatever folder it sits in: a file with another extension (an .html of tracks in
  // generated-videos/, the owner's 'Tick the music' mission, 1 Dec) opens as a link and is never played.
  const ext = /\.([a-z0-9]{1,5})(?:[?#]|$)/i.exec(url.split(/[?#]/)[0])?.[1]?.toLowerCase()
  if (ext && !MEDIA_EXTENSIONS.has(ext) && !/(?:fal\.media|fal-cdn\.|oaidalleapiprodscus\.|replicate\.delivery|elevenlabs\.io)/i.test(url)) return null
  if (/\/?generated-images\/|\.(?:png|jpg|jpeg|gif|webp)(?:\?|$)/i.test(url)) return 'image'
  if (/\/?generated-(?:voices|music)\/|\.(?:mp3|wav|ogg|oga|opus|m4a)(?:\?|$)/i.test(url)) return 'audio'
  if (/\/?generated-videos\/|\.(?:mp4|webm|m4v)(?:\?|$)/i.test(url)) return 'video'
  // Trusted media services — infer type when extension is missing
  if (/(?:fal\.media|fal-cdn\.|oaidalleapiprodscus\.|replicate\.delivery)/i.test(url)) {
    if (/video|mp4|webm/i.test(url)) return 'video'
    return 'image'
  }
  if (/(?:api\.elevenlabs\.io|elevenlabs\.io\/)/i.test(url)) return 'audio'
  return null
}

export function isScreenshotToolDisplay(name: string, display = ''): boolean {
  const identity = `${name} ${display}`.toLowerCase()
  return /(?:^|__|[\s.])(?:screenshot[_\s-]viewport|screenshot[_\s-]avatar|avatarpic[_\s-])/.test(identity)
}

export function extractToolResultMediaReferences(result?: { preview: string; fullResult?: string }): Array<{ path: string; mediaType: MediaType }> {
  const source = result?.fullResult || result?.preview || ''
  if (!source) return []

  const refs: Array<{ path: string; mediaType: MediaType }> = []
  const seen = new Set<string>()
  const add = (value: unknown) => {
    if (typeof value !== 'string') return
    const mediaType = detectMediaType(value)
    if (!mediaType || seen.has(value)) return
    seen.add(value)
    refs.push({ path: value, mediaType })
  }
  const walk = (value: unknown) => {
    if (typeof value === 'string') {
      add(value)
      return
    }
    if (Array.isArray(value)) {
      value.forEach(walk)
      return
    }
    if (!value || typeof value !== 'object') return
    for (const nested of Object.values(value as Record<string, unknown>)) {
      walk(nested)
    }
  }

  try {
    walk(JSON.parse(source) as unknown)
  } catch {
    for (const match of source.matchAll(new RegExp(MEDIA_URL_RE.source, 'gi'))) {
      add(match[1])
    }
  }

  return refs
}

// ═══════════════════════════════════════════════════════════════════════════
// COLLAPSIBLE BLOCK — for thinking + tool results
// ═══════════════════════════════════════════════════════════════════════════

export function CollapsibleBlock({
  label,
  icon,
  content,
  defaultOpen = false,
  accentColor = 'rgba(56,189,248,0.5)',
  isError = false,
  compact = false,
}: {
  label: string
  icon: string
  content: string
  defaultOpen?: boolean
  accentColor?: string
  isError?: boolean
  compact?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const borderColor = isError ? 'rgba(239,68,68,0.4)' : accentColor
  const textSize = compact ? 'text-[10px]' : 'text-[11px]'
  const labelSize = compact ? 'text-[8px]' : 'text-[9px]'

  return (
    <div
      className="rounded-lg overflow-hidden transition-all"
      style={{
        border: `1px solid ${borderColor}`,
        background: isError ? 'rgba(239,68,68,0.05)' : 'rgba(255,255,255,0.02)',
      }}
    >
      <button
        onClick={() => setOpen(!open)}
        className={`w-full flex items-center gap-2 px-2.5 py-1.5 ${textSize} font-mono cursor-pointer hover:bg-white/5 transition-colors select-none`}
      >
        <span className={`${labelSize} transition-transform`} style={{ transform: open ? 'rotate(90deg)' : 'none' }}>▶</span>
        <span>{icon}</span>
        <span className="truncate" style={{ color: isError ? '#ef4444' : '#94a3b8' }}>{label}</span>
        {content.length > 200 && (
          <span className={`ml-auto ${labelSize} text-gray-600`}>{content.length} chars</span>
        )}
      </button>
      <Roll open={open}>{() => (
        <div
          className={`px-3 py-2 ${textSize} font-mono whitespace-pre-wrap break-all border-t max-h-[300px] overflow-y-auto`}
          style={{
            borderColor,
            color: isError ? '#fca5a5' : '#cbd5e1',
            background: 'rgba(0,0,0,0.3)',
            scrollbarWidth: 'thin',
            scrollbarColor: '#374151 transparent',
          }}
        >
          {content}
        </div>
      )}</Roll>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// TOOL CALL CARD — expandable with input details
// ═══════════════════════════════════════════════════════════════════════════

export function ToolCallCard({
  name,
  icon,
  display,
  input,
  result,
  compact = false,
  audioTargetAvatarId = null,
  autoPlayAudio = false,
  suppressMedia = false,
  bright = false,
  extra,
  onImageClick,
}: {
  name: string
  icon: string
  display: string
  input?: Record<string, unknown>
  result?: { preview: string; isError: boolean; length: number; fullResult?: string }
  compact?: boolean
  audioTargetAvatarId?: string | null
  autoPlayAudio?: boolean
  suppressMedia?: boolean
  /** Lighter result text, for glass windows over a bright world (the village threads). */
  bright?: boolean
  /** More to show when the card is open (the village puts a Read picture here); opens the card by itself. */
  extra?: React.ReactNode
  /** Screenshots open here (an in-app viewer) instead of in a new browser tab. */
  onImageClick?: (urls: string[], index: number) => void
}) {
  // Match both unprefixed names (Anorak route/direct callTool) and namespaced
  // names (Claude Code MCP subprocess uses mcp__<server>__<tool>).
  const isScreenshotTool = isScreenshotToolDisplay(name, display)
  const [expanded, setExpanded] = useState(isScreenshotTool)
  const hasDetails = input && Object.keys(input).length > 0
  const isFileOp = ['Read', 'Edit', 'Write'].includes(name)
  const isShellOp = name === 'Bash' || name === 'Shell'
  const isCommandLike = isShellOp || name === 'Generate Image' || name === 'Generate Voice' || name === 'Generate Video' || name === 'Oasis HTTP'
  const filePath = input?.file_path as string | undefined
  const textSize = compact ? 'text-[10px]' : 'text-[11px]'
  const detailSize = compact ? 'text-[9px]' : 'text-[10px]'
  // Parse screenshot URLs out of the tool result so we can render them inline.
  // The result text is the JSON blob from the MCP formatter — data.captures[].url
  // points to http://127.0.0.1:4516/merlin/screenshots/X.jpg which is same-origin
  // from the browser, so <img> just works. External agents get base64 image blocks
  // via MCP; this panel gets friendly URLs.
  const screenshotUrls = React.useMemo(() => {
    if (!isScreenshotTool || !result) return []
    const source = result.fullResult || result.preview
    if (!source) return []
    try {
      const parsed = JSON.parse(source) as { data?: { captures?: Array<{ url?: unknown }> } }
      const captures = parsed?.data?.captures
      if (!Array.isArray(captures)) return []
      return captures
        .map(c => (c && typeof c.url === 'string' ? c.url : null))
        .filter((u): u is string => !!u && u.length > 0)
    } catch {
      return []
    }
  }, [isScreenshotTool, result])
  const hasScreenshots = screenshotUrls.length > 0
  const mediaRefs = suppressMedia || isScreenshotTool ? [] : extractToolResultMediaReferences(result)
  const hasMedia = mediaRefs.length > 0
  const hasExtra = Boolean(extra)
  const canExpand = hasDetails || hasScreenshots || hasMedia || hasExtra

  React.useEffect(() => {
    if ((isScreenshotTool && hasScreenshots) || hasMedia || hasExtra) {
      setExpanded(true)
    }
  }, [hasMedia, hasScreenshots, isScreenshotTool, hasExtra])

  return (
    <div className="rounded-lg overflow-hidden" style={{
      border: `1px solid ${result ? (result.isError ? 'rgba(239,68,68,0.3)' : 'rgba(34,197,94,0.3)') : 'rgba(56,189,248,0.3)'}`,
      background: result ? (result.isError ? 'rgba(239,68,68,0.05)' : 'rgba(34,197,94,0.05)') : 'rgba(56,189,248,0.05)',
    }}>
      <button
        onClick={() => canExpand && setExpanded(!expanded)}
        className={`w-full flex items-center gap-2 px-2.5 py-1.5 ${textSize} font-mono transition-colors select-none ${canExpand ? 'cursor-pointer hover:bg-white/5' : ''}`}
      >
        <span>{icon}</span>
        <span className="font-bold" style={{
          color: result ? (result.isError ? '#ef4444' : '#22c55e') : '#38bdf8',
        }}>{name}</span>
        {isFileOp && filePath && (
          <span className="text-gray-400 truncate flex-1 min-w-0">{String(filePath).split(/[/\\]/).slice(-2).join('/')}</span>
        )}
        {!isFileOp && (
          <span className="text-gray-500 truncate flex-1 min-w-0">{display.replace(`${name}: `, '')}</span>
        )}
        {result && !result.isError && <span className="ml-auto text-green-500">✓</span>}
        {result && result.isError && <span className="ml-auto text-red-400 text-[10px]">✗</span>}
        {!result && (
          <span className="ml-auto w-3 h-3 rounded-full border-2 border-sky-400 border-t-transparent animate-spin" />
        )}
        {hasScreenshots && (
          <span className="ml-1 text-[9px] text-cyan-400/80">📸 {screenshotUrls.length}</span>
        )}
        {canExpand && (
          <span className="text-[9px] text-gray-600 ml-1">{expanded ? '▼' : '▶'}</span>
        )}
      </button>

      {/* Expanded input — suppressed for screenshot tools (args already in header,
          and the captured image is the informative payload) */}
      <Roll open={expanded}>{() => hasDetails && !isScreenshotTool && (
        <div className={`px-3 py-2 ${detailSize} font-mono text-gray-400 border-t border-white/5 max-h-[200px] overflow-y-auto whitespace-pre-wrap`}
          style={{ background: 'rgba(0,0,0,0.3)', scrollbarWidth: 'thin', scrollbarColor: '#374151 transparent' }}
        >
          {name === 'Edit' && input?.old_string && input?.new_string ? (
            <>
              <div className="text-red-400/70 mb-1">- {String(input.old_string)}</div>
              <div className="text-green-400/70">+ {String(input.new_string)}</div>
            </>
          ) : isCommandLike && input?.command ? (
            <span className="text-amber-300">$ {String(input.command)}</span>
          ) : name === 'TodoWrite' && Array.isArray(input?.todos) ? (
            <div className="space-y-0.5">
              {(input.todos as Array<{ content: string; status: string }>).map((todo, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  <span className={
                    todo.status === 'completed' ? 'text-green-400'
                    : todo.status === 'in_progress' ? 'text-amber-400'
                    : 'text-gray-600'
                  }>
                    {todo.status === 'completed' ? '✓' : todo.status === 'in_progress' ? '◉' : '○'}
                  </span>
                  <span className={
                    todo.status === 'completed' ? 'text-green-400/70 line-through'
                    : todo.status === 'in_progress' ? 'text-amber-300'
                    : 'text-gray-400'
                  }>
                    {todo.content}
                  </span>
                </div>
              ))}
            </div>
          ) : name === 'Grep' && input?.pattern ? (
            <span className="text-cyan-300">/{String(input.pattern)}/ <span className="text-gray-500">in {String(input.path || '.')}</span></span>
          ) : name === 'Glob' && input?.pattern ? (
            <span className="text-cyan-300">{String(input.pattern)}</span>
          ) : name === 'Read' && input?.file_path ? (
            <span className="text-blue-300">{String(input.file_path)}{input.offset ? ` :${input.offset}` : ''}{input.limit ? `-${Number(input.offset || 0) + Number(input.limit)}` : ''}</span>
          ) : name === 'Write' && input?.file_path ? (
            <>
              <div className="text-blue-300 mb-1">{String(input.file_path)}</div>
              {input.content && <div className="text-green-400/50 max-h-[100px] overflow-hidden">{String(input.content).substring(0, 500)}</div>}
            </>
          ) : name === 'Agent' && input?.prompt ? (
            <>
              {input.description && <div className="text-purple-300 mb-1">{String(input.description)}</div>}
              <div className="text-gray-400">{String(input.prompt).substring(0, 300)}{String(input.prompt).length > 300 ? '...' : ''}</div>
            </>
          ) : (
            JSON.stringify(input, null, 2)
          )}
        </div>
      )}</Roll>

      {/* Inline screenshots — same-origin http://127.0.0.1:4516 URLs, <img> just works */}
      <Roll open={expanded}>{() => hasScreenshots && (
        <div
          className="px-3 py-2 flex flex-wrap gap-2 border-t border-white/5"
          style={{ background: 'rgba(0,0,0,0.25)' }}
        >
          {screenshotUrls.map((url, i) => onImageClick ? (
            <button
              key={i}
              type="button"
              onClick={() => onImageClick(screenshotUrls, i)}
              className="rounded overflow-hidden border border-white/10 hover:border-cyan-400/60 transition-colors"
              style={{ maxWidth: 280 }}
              title={`Open capture ${i + 1}`}
            >
              <img src={url} alt={`capture ${i + 1}`} loading="lazy" className="block" style={{ maxWidth: 280, maxHeight: 200, objectFit: 'contain' }} />
            </button>
          ) : (
            <a
              key={i}
              href={url}
              target="_blank"
              rel="noreferrer noopener"
              className="rounded overflow-hidden border border-white/10 hover:border-cyan-400/60 transition-colors"
              style={{ maxWidth: 280 }}
              title={`Open capture ${i + 1} in new tab`}
            >
              <img
                src={url}
                alt={`capture ${i + 1}`}
                loading="lazy"
                className="block"
                style={{ maxWidth: 280, maxHeight: 200, objectFit: 'contain' }}
              />
            </a>
          ))}
        </div>
      )}</Roll>

      <Roll open={expanded}>{() => extra && (
        <div className="px-3 py-2 border-t border-white/5" style={{ background: 'rgba(0,0,0,0.25)' }}>
          {extra}
        </div>
      )}</Roll>

      {/* Tool result — suppress verbose JSON for screenshot tools when images
          are rendered; the pic itself is worth more than a 2KB JSON dump */}
      <Roll open={expanded}>{() => hasMedia && (
        <div
          className="px-3 py-2 flex flex-col gap-2 border-t border-white/5"
          style={{ background: 'rgba(0,0,0,0.25)' }}
        >
          {mediaRefs.map((entry, i) => (
            <MediaBubble
              key={`${entry.path}-${i}`}
              url={entry.path}
              mediaType={entry.mediaType}
              compact={compact}
              autoPlay={entry.mediaType === 'audio' && autoPlayAudio}
              avatarLipSyncTargetId={entry.mediaType === 'audio' ? audioTargetAvatarId || undefined : undefined}
            />
          ))}
        </div>
      )}</Roll>

      <Roll open={expanded}>{() => result && result.preview && !(isScreenshotTool && hasScreenshots) && !hasMedia && (
        <div
          className={`px-3 py-2 ${detailSize} font-mono border-t border-white/5 max-h-[200px] overflow-y-auto whitespace-pre-wrap`}
          style={{
            color: result.isError ? '#fca5a5' : bright ? '#d5dde8' : '#94a3b8',
            background: 'rgba(0,0,0,0.2)',
            scrollbarWidth: 'thin',
            scrollbarColor: '#374151 transparent',
          }}
        >
          {result.fullResult || result.preview}
          {result.length > 2000 && !result.fullResult && (
            <span className="text-gray-600"> ... ({result.length} chars total)</span>
          )}
        </div>
      )}</Roll>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// LIGHTWEIGHT MARKDOWN — no deps, handles Claude's common output patterns
// ═══════════════════════════════════════════════════════════════════════════

const ITALIC_OPEN_BEFORE = /[\s([{'"“‘—–]/
const ITALIC_CLOSE_AFTER = /[\s.,;:!?)\]}'"”’—–]/

/**
 * Finds the earliest single-asterisk *italic* span in a single O(n) pass, jumping over
 * existing inline tokens (`code`, **bold**, links, images) so openers/closers never fall inside them.
 */
function findItalicSpan(text: string): { start: number; end: number; inner: string } | null {
  let open = -1
  let pos = 0
  let noMoreBacktick = false
  let noMoreBold = false
  let nextBracketEnd = -2
  let nextParenEnd = -2

  while (pos < text.length) {
    const ch = text[pos]
    if (ch === '`' && !noMoreBacktick) {
      const close = text.indexOf('`', pos + 1)
      if (close !== -1) {
        pos = close + 1
        continue
      }
      noMoreBacktick = true
    } else if (ch === '*' && text[pos + 1] === '*') {
      if (!noMoreBold) {
        const close = text.indexOf('**', pos + 2)
        if (close !== -1) {
          pos = close + 2
          continue
        }
        noMoreBold = true
      }
      pos += 2
      continue
    } else if ((ch === '[' || (ch === '!' && text[pos + 1] === '[')) && nextBracketEnd !== -1 && nextParenEnd !== -1) {
      const searchFrom = pos + (ch === '!' ? 2 : 1)
      if (nextBracketEnd < searchFrom) nextBracketEnd = text.indexOf(']', searchFrom)
      if (nextBracketEnd !== -1 && text[nextBracketEnd + 1] === '(') {
        if (nextParenEnd <= nextBracketEnd + 1) nextParenEnd = text.indexOf(')', nextBracketEnd + 2)
        if (nextParenEnd !== -1 && nextParenEnd > nextBracketEnd + 2) {
          pos = nextParenEnd + 1
          continue
        }
      }
    } else if (ch === '*' && text[pos - 1] !== '*' && text[pos + 1] !== '*') {
      if (open !== -1 && pos >= open + 2 && !/\s/.test(text[pos - 1]) && (pos + 1 === text.length || ITALIC_CLOSE_AFTER.test(text[pos + 1]))) {
        return { start: open, end: pos + 1, inner: text.slice(open + 1, pos) }
      }
      if (open === -1 && (pos === 0 || ITALIC_OPEN_BEFORE.test(text[pos - 1])) && pos + 1 < text.length && !/\s/.test(text[pos + 1])) {
        open = pos
      }
    }
    pos += 1
  }
  return null
}

// Where a bold run closes: the first ** after from that is not inside a code span, so a glob in a code span
// inside bold (the src, two stars, slash, star .ts kind) stays one code span (Merge Kid, 12 Dec).
function boldCloseIdx(text: string, from: number): number {
  for (let i = from; i < text.length; i++) {
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1)
      if (end !== -1) { i = end; continue }
    }
    if (text[i] === '*' && text[i + 1] === '*') return i
  }
  return -1
}

/** A thread may draw a link or picture itself (the village thread does): undefined keeps the usual rendering. */
export const MdTargetContext = createContext<((target: { image: boolean; url: string; label: string }) => React.ReactNode | undefined) | null>(null)

/** A thread may upgrade plain text or inline code spans (e.g. clickable Mindcraft mission links): undefined keeps the usual rendering. */
export const MdInlineContext = createContext<((text: string, kind: 'text' | 'code') => React.ReactNode | undefined) | null>(null)

function MdTarget({ image, url, label, children }: { image: boolean; url: string; label: string; children: React.ReactNode }) {
  const own = useContext(MdTargetContext)?.({ image, url: url.trim(), label })
  return <>{own === undefined ? children : own}</>
}

function MdInline({ kind, text, children }: { kind: 'text' | 'code'; text: string; children: React.ReactNode }) {
  const own = useContext(MdInlineContext)?.(text, kind)
  return <>{own === undefined ? children : own}</>
}

export function renderInline(text: string, allowItalic = true): React.ReactNode {
  const parts: React.ReactNode[] = []
  let remaining = text
  let key = 0
  let cachedItalic: { start: number; end: number; inner: string } | null | undefined = allowItalic ? undefined : null

  const advance = (consumed: number, recomputeItalic = false) => {
    remaining = remaining.slice(consumed)
    if (!allowItalic) return
    if (recomputeItalic) {
      cachedItalic = undefined
    } else if (cachedItalic) {
      cachedItalic = cachedItalic.start >= consumed
        ? { ...cachedItalic, start: cachedItalic.start - consumed, end: cachedItalic.end - consumed }
        : undefined
    }
  }

  while (remaining.length > 0) {
    // Find earliest match among: image ![...](url), link [...](url), `code`, **bold**, *italic*
    const imgMatch = remaining.match(/!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+)\)/)
    const linkMatch = remaining.match(/(?<!!)\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+)\)/)
    const codeIdx = remaining.indexOf('`')
    const boldIdx = remaining.indexOf('**')
    if (cachedItalic === undefined) cachedItalic = findItalicSpan(remaining)
    const italicSpan = cachedItalic

    // Determine which pattern starts first
    const imgIdx = imgMatch?.index ?? -1
    const lnkIdx = linkMatch?.index ?? -1
    const italicIdx = italicSpan?.start ?? -1

    const candidates: { type: string; idx: number }[] = []
    if (imgIdx !== -1) candidates.push({ type: 'img', idx: imgIdx })
    if (lnkIdx !== -1) candidates.push({ type: 'link', idx: lnkIdx })
    if (codeIdx !== -1) candidates.push({ type: 'code', idx: codeIdx })
    if (boldIdx !== -1) candidates.push({ type: 'bold', idx: boldIdx })
    if (italicIdx !== -1) candidates.push({ type: 'italic', idx: italicIdx })

    if (candidates.length === 0) {
      parts.push(<MdInline key={key++} kind="text" text={remaining}><span>{remaining}</span></MdInline>)
      break
    }

    candidates.sort((a, b) => a.idx - b.idx)
    const first = candidates[0]

    // Push text before the match
    if (first.idx > 0) {
      const before = remaining.slice(0, first.idx)
      parts.push(<MdInline key={key++} kind="text" text={before}><span>{before}</span></MdInline>)
    }

    if (first.type === 'img' && imgMatch) {
      const alt = imgMatch[1]
      const url = imgMatch[2]
      const safeUrl = url.trim()
      const drawnAt = parts.length
      if (!isSafeRenderUrl(url, false)) {
        parts.push(<span key={key++}>{alt || imgMatch[0]}</span>)
      } else {
        const mt = detectMediaType(safeUrl)
        if (mt === 'audio') {
          parts.push(<audio key={key++} controls src={safeUrl} className="max-w-full my-1" style={{ height: 36 }} />)
        } else if (mt === 'video') {
          parts.push(<video key={key++} controls src={safeUrl} className="max-w-full rounded my-1" style={{ maxHeight: 240 }} />)
        } else if (attachmentKind(safeUrl) === 'page') {
          // An embedded page (a listening page with its tracks inside): framed, sandboxed, never taken for a picture.
          parts.push(<EmbeddedPage key={key++} url={safeUrl} title={alt} />)
        } else {
          // Image (or unknown) — render as MediaBubble with built-in lightbox
          parts.push(<MediaBubble key={key++} url={safeUrl} mediaType="image" prompt={alt || undefined} compact />)
        }
      }
      parts[drawnAt] = <MdTarget key={key++} image url={url} label={alt}>{parts[drawnAt]}</MdTarget>
      advance(first.idx + imgMatch[0].length)
    } else if (first.type === 'link' && linkMatch) {
      const linkText = linkMatch[1]
      const url = linkMatch[2]
      const safeUrl = url.trim()
      const mt = isSafeRenderUrl(url, false) ? detectMediaType(safeUrl) : null
      const drawnAt = parts.length
      if (mt === 'audio') {
        parts.push(
          <span key={key++}>
            <audio controls src={safeUrl} className="max-w-full my-1" style={{ height: 36 }} />
            {linkText && <span className="text-gray-400 text-[10px]">{linkText}</span>}
          </span>
        )
      } else if (mt === 'video') {
        parts.push(
          <span key={key++}>
            <video controls src={safeUrl} className="max-w-full rounded my-1" style={{ maxHeight: 240 }} />
            {linkText && <span className="text-gray-400 text-[10px]">{linkText}</span>}
          </span>
        )
      } else if (mt === 'image') {
        parts.push(<MediaBubble key={key++} url={safeUrl} mediaType="image" prompt={linkText || undefined} compact />)
      } else if (isSafeRenderUrl(url, true)) {
        // Regular link
        parts.push(
          <a key={key++} href={safeUrl} target="_blank" rel="noopener noreferrer"
            className="underline" style={{ color: '#38bdf8' }}>
            {linkText || safeUrl}
          </a>
        )
      } else {
        // Disallowed URL scheme (e.g. javascript:, data:, vbscript:) renders as plain text
        parts.push(<span key={key++}>{linkText || url}</span>)
      }
      parts[drawnAt] = <MdTarget key={key++} image={false} url={url} label={linkText}>{parts[drawnAt]}</MdTarget>
      advance(first.idx + linkMatch[0].length)
    } else if (first.type === 'code') {
      const closeIdx = remaining.indexOf('`', codeIdx + 1)
      if (closeIdx === -1) {
        const rest = remaining.slice(first.idx)
        parts.push(<MdInline key={key++} kind="text" text={rest}><span>{rest}</span></MdInline>)
        remaining = ''
        break
      }
      const codeText = remaining.slice(codeIdx + 1, closeIdx)
      parts.push(
        <MdInline key={key++} kind="code" text={codeText}>
          <code className="px-1 py-0.5 rounded text-sky-300" style={{ background: 'rgba(56,189,248,0.1)' }}>
            {codeText}
          </code>
        </MdInline>
      )
      advance(closeIdx + 1)
    } else if (first.type === 'bold') {
      const closeIdx = boldCloseIdx(remaining, boldIdx + 2)
      if (closeIdx === -1) {
        const rest = remaining.slice(first.idx)
        parts.push(<MdInline key={key++} kind="text" text={rest}><span>{rest}</span></MdInline>)
        remaining = ''
        break
      }
      // Its inside is markdown too: **`file.ts`** shows the code span, not its backticks (the owner, 12 Dec).
      parts.push(<strong key={key++} className="text-white font-semibold">{renderInline(remaining.slice(boldIdx + 2, closeIdx), allowItalic)}</strong>)
      advance(closeIdx + 2)
    } else if (first.type === 'italic' && italicSpan) {
      parts.push(<em key={key++} className="italic">{renderInline(italicSpan.inner, false)}</em>)
      advance(italicSpan.end, true)
    } else {
      parts.push(<span key={key++}>{remaining}</span>)
      break
    }
  }

  return <>{parts}</>
}

/** Heading styles by level (# … ######); deeper levels step down quietly but stay headings. */
const HEADING_CLASS = [
  'text-sky-200 font-bold text-sm mt-3 mb-1',
  'text-sky-300 font-bold text-[13px] mt-2 mb-0.5',
  'text-sky-300 font-bold mt-2 mb-0.5',
  'text-sky-300/90 font-semibold mt-1.5 mb-0.5',
  'text-sky-300/80 font-semibold mt-1.5 mb-0.5',
  'text-sky-300/70 font-semibold italic mt-1 mb-0.5',
]

export function renderMarkdownLine(line: string, idx: number): React.ReactNode {
  // # to ######, with inline markdown (code spans, bold, links) inside; a closing run of #s is dropped.
  const heading = /^(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line)
  if (heading) {
    const level = heading[1].length
    return <div key={idx} role="heading" aria-level={level} className={HEADING_CLASS[level - 1]}>{renderInline(heading[2])}</div>
  }
  if (/^[-*] /.test(line)) return <div key={idx} className="pl-3">• {renderInline(line.slice(2))}</div>
  if (/^\d+\. /.test(line)) return <div key={idx} className="pl-3">{renderInline(line)}</div>
  if (/^---+$/.test(line.trim())) return <hr key={idx} className="border-white/10 my-2" />
  if (line.trim() === '') return <div key={idx} className="h-1" />
  // If line contains markdown image ![...](url) or link [...](url), let renderInline handle it
  if (/!\[[^\]]*\]\([^)]+\)/.test(line) || /(?<!!)\[[^\]]*\]\([^)]+\)/.test(line)) {
    return <div key={idx}>{renderInline(line)}</div>
  }
  // Auto-detect BARE media URLs in text — render as MediaBubble
  const mediaMatch = line.match(MEDIA_URL_RE)
  if (mediaMatch) {
    const matchedUrl = mediaMatch[0]
    const mt = detectMediaType(matchedUrl)
    if (mt) {
      const rest = line.replace(matchedUrl, '').trim()
      return (
        <div key={idx}>
          {rest && <div>{renderInline(rest)}</div>}
          <MediaBubble url={matchedUrl} mediaType={mt} />
        </div>
      )
    }
  }
  return <div key={idx}>{renderInline(line)}</div>
}

export function renderMarkdown(content: string): React.ReactNode {
  // ── Extract <think>...</think> blocks before line processing ──
  // Some models embed thinking in raw text with <think> tags.
  // Split into segments: [{type:'text',content}, {type:'think',content}, ...]
  const segments: { type: 'text' | 'think'; content: string }[] = []
  let remaining = content
  const thinkOpenRe = /<think>/i
  const thinkCloseRe = /<\/think>/i
  while (remaining.length > 0) {
    const openMatch = thinkOpenRe.exec(remaining)
    if (!openMatch) {
      segments.push({ type: 'text', content: remaining })
      break
    }
    // Text before <think>
    if (openMatch.index > 0) {
      segments.push({ type: 'text', content: remaining.slice(0, openMatch.index) })
    }
    const afterOpen = remaining.slice(openMatch.index + openMatch[0].length)
    const closeMatch = thinkCloseRe.exec(afterOpen)
    if (!closeMatch) {
      // Unclosed <think> — treat rest as thinking (still streaming)
      segments.push({ type: 'think', content: afterOpen })
      remaining = ''
      break
    }
    segments.push({ type: 'think', content: afterOpen.slice(0, closeMatch.index) })
    remaining = afterOpen.slice(closeMatch.index + closeMatch[0].length)
  }

  // If we found <think> blocks, render segments with CollapsibleBlock for thinking
  if (segments.some(s => s.type === 'think')) {
    return (
      <>
        {segments.map((seg, si) => {
          if (seg.type === 'think') {
            const thinkContent = seg.content.trim()
            if (!thinkContent) return null
            return (
              <CollapsibleBlock
                key={`think-${si}`}
                label={`thinking (${thinkContent.length} chars)`}
                icon="🧠"
                content={thinkContent}
                accentColor="rgba(168,85,247,0.4)"
              />
            )
          }
          const textContent = seg.content.trim()
          if (!textContent) return null
          return <React.Fragment key={`seg-${si}`}>{renderMarkdownLines(textContent)}</React.Fragment>
        })}
      </>
    )
  }

  return renderMarkdownLines(content)
}

function renderMarkdownLines(content: string): React.ReactNode {
  const lines = content.split('\n')
  const result: React.ReactNode[] = []
  let inCodeBlock = false
  let codeLines: string[] = []
  let codeLang = ''

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (line.startsWith('```')) {
      if (!inCodeBlock) {
        inCodeBlock = true
        codeLang = line.slice(3).trim()
        codeLines = []
      } else {
        result.push(
          <div key={`code-${i}`} className="rounded-lg overflow-hidden my-1" style={{ background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(56,189,248,0.15)' }}>
            {codeLang && <div className="text-[9px] text-gray-600 px-2 py-0.5 border-b border-white/5">{codeLang}</div>}
            <pre className="px-2 py-1.5 text-[11px] overflow-x-auto" style={{ scrollbarWidth: 'thin' }}>
              <code className="text-emerald-300/80">{codeLines.join('\n')}</code>
            </pre>
          </div>
        )
        inCodeBlock = false
        codeLines = []
        codeLang = ''
      }
      continue
    }

    if (inCodeBlock) {
      codeLines.push(line)
      continue
    }

    // Table detection
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\|[\s\-:|]+\|/.test(lines[i + 1].trim())) {
      const tableLines: string[] = [line]
      let j = i + 1
      while (j < lines.length && lines[j].trim().startsWith('|')) {
        tableLines.push(lines[j])
        j++
      }
      const parseRow = (row: string) => row.split('|').slice(1, -1).map(c => c.trim())
      const headers = parseRow(tableLines[0])
      const rows = tableLines.slice(2).map(parseRow)
      result.push(
        <div key={`table-${i}`} className="my-1 overflow-x-auto rounded-lg" style={{ border: '1px solid rgba(56,189,248,0.15)', scrollbarWidth: 'thin' }}>
          <table className="w-full text-[10px] font-mono">
            <thead>
              <tr style={{ background: 'rgba(56,189,248,0.08)' }}>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-2 py-1 text-left text-sky-300 font-bold border-b border-white/10">{renderInline(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri} style={{ background: ri % 2 === 0 ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.1)' }}>
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2 py-1 text-gray-400 border-b border-white/5">{renderInline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      i = j - 1
      continue
    }

    result.push(renderMarkdownLine(line, i))
  }

  // Unclosed code block
  if (inCodeBlock && codeLines.length > 0) {
    result.push(
      <div key="code-unclosed" className="rounded-lg overflow-hidden my-1" style={{ background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(56,189,248,0.15)' }}>
        {codeLang && <div className="text-[9px] text-gray-600 px-2 py-0.5 border-b border-white/5">{codeLang}</div>}
        <pre className="px-2 py-1.5 text-[11px] overflow-x-auto" style={{ scrollbarWidth: 'thin' }}>
          <code className="text-emerald-300/80">{codeLines.join('\n')}</code>
        </pre>
      </div>
    )
  }

  return <>{result}</>
}

// ═══════════════════════════════════════════════════════════════════════════
// TOKEN COUNTER — shared compact display for both Anorak panels
// Display format: in 123K out 45K $0.42
// ═══════════════════════════════════════════════════════════════════════════

export function TokenCounter({
  inputTokens,
  outputTokens,
  costUsd,
  isStreaming = false,
  alwaysShow = false,
  className = '',
}: {
  inputTokens: number
  outputTokens: number
  costUsd: number
  isStreaming?: boolean
  alwaysShow?: boolean
  className?: string
}) {
  if (!alwaysShow && inputTokens === 0 && outputTokens === 0 && costUsd === 0) return null
  return (
    <div className={`flex items-center gap-3 text-[9px] font-mono ${isStreaming ? 'animate-pulse' : ''} ${className}`}>
      <span style={{ color: '#38bdf8' }}>in {fmtTokens(inputTokens)}</span>
      <span style={{ color: '#fbbf24' }}>out {fmtTokens(outputTokens)}</span>
      {costUsd > 0 && <span style={{ color: '#4ade80' }}>${costUsd.toFixed(costUsd < 0.01 ? 4 : 2)}</span>}
    </div>
  )
}
