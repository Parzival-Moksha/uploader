'use client'

// ░▒▓ AGENT SESSION VIEW — the one renderer for engine schema v1 ▓▒░
// Mounted in the 2D session panel and in each desk's 3D window. Shows text, tool cards, todos,
// subagents, turn outcomes, the context meter and permission / question / plan cards.

import { useControlKey } from '@/lib/controls/use-keybindings'
import { KitChip, useKitStyle } from '@/components/ui-kit'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'
import { Fragment, createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { effectiveStatus, selectHistoryCursor, type AgentLogEntry, type EngineAgentState } from '../../store/slices/agentEngineSlice'
import { DecisionCard } from './DecisionCards'
import { OwnerAskShort, OwnerAskThread } from './OwnerAskCard'
import { MdInlineContext, MdTargetContext, ToolCallCard, renderMarkdown } from '../../lib/anorak-renderers'
import { keepsWebWidget, threadFileName, threadTarget } from '../../lib/village/thread-target'
import {
  formatMissionMultiplier,
  missionChipLabel,
  resolveMissionUrl,
  splitMissionCardBlocks,
  splitMissionMentions,
  type MissionLinkRef,
} from '../../lib/village/thread-mission-links'
import { ThreadMissionCard } from './ThreadMissionCard'
import { openMindcraft } from './MindcraftView'
import { useEnsureMissionCatalog, useMissionCatalog } from './mission-links-client'
import type { EngineAttachment } from '../../lib/agent-engine-types'
import { MediaImageViewerContext } from '../forge/MediaBubble'
import { TOOL_ICONS_MAP } from '../../lib/anorak-engine'
import {
  VILLAGE_STATUS_COLOR,
  cwdLabel,
  agentDisplayName,
  formatCost,
  formatTokens,
  modelLabel,
  statusColor,
  VILLAGE_FONT_BODY,
  VILLAGE_FONT_DISPLAY,
  VILLAGE_TYPE_CLASS,
} from './village-status'
import { openVillageImages, pressVillageView } from './village-actions'
import { AgentPanelHeaderTabs, setAgentPanelTab } from './AgentPanelTabs'
import { hasBuildView } from '../../lib/village/village-build-figures'
import { ParkedBanner } from './ParkedBanner'
import { agentEngineFileUrl, ENGINE_OLDER_THAN_PAGE, getAgentEngineClient } from '../../lib/agent-engine-client'
import { groupThread, threadImages, toolRunShape, type ThreadItem } from '../../lib/village/village-thread'
import { exchangeLabel, talkBody, turnFrom, turnSentAt, type TalkTurn } from '../../lib/village/village-talk'
import { useTalkMode } from '../../lib/village/village-talk-setting'
import { hasInjectedText, parseInjectedUserText, type TaskNotice } from '../../lib/village/village-injected'
import { getOlderHistoryState, loadOlderHistory, noteThreadScroll, retryOlderHistory, subscribeOlderHistory } from './village-history'
import { anchorKeyNow, anchorOf, firstOpenThisPage, readThreadAnchor, scrollToAnchor, writeThreadAnchor, type ThreadAnchor } from './thread-anchor'
import { groupsByEntry, pinKeyOf, threadWindowFor, threadWindowGrown, threadWindowStart } from '../../lib/village/thread-window'
import { formatMessageTime, fullMessageTime } from '../../lib/village/message-time'
import { messageStateLabel } from '../../lib/village/message-read'
import { canInterrupt } from '../../lib/village/village-interrupt'
import { hideSpokenLive, splitSpoken } from '../../lib/village/village-spoken'
import { withoutRawData } from '../../lib/village/raw-data'
import { SpokenAgentContext, SpokenReply } from './CompanionToggles'
import { VoiceClip } from './VoiceMessage'
import { attachmentKind, downloadInPlace, isSentPage } from '../../lib/village/attachment-kind'
import { openMdReader } from '../../lib/village/md-reader'
import { showNotice as noticeForFiles } from '../forge/GlobalNotice'
import { isAcpRuntime } from '../../lib/agent-engine-types'
import { Roll } from '@/components/ui-kit/Roll'
import { formatBytes } from '@/lib/format-bytes'

/** 2d: the side panel · 3d: the desk window (recent lines) · screen: the desk window zoomed in with F */

/**
 * Tool cards and markdown come from the shared Anorak renderers, tuned for its darker, denser panels.
 * In the village thread their gray text is lifted so it reads on the glass (the owner: "way too gray").
 */
const BRIGHT_GRAYS = '[&_.text-gray-400]:text-slate-200 [&_.text-gray-500]:text-slate-300 [&_.text-gray-600]:text-slate-400'

export type SessionViewVariant = '2d' | '3d' | 'screen'

// ─── small pieces ───────────────────────────────────────────────────────────

export function ContextMeter({ agent, compact = false }: { agent: EngineAgentState; compact?: boolean }) {
  const ctx = agent.context
  const percent = ctx?.percent ?? null
  const color = percent === null ? '#64748b' : percent >= 85 ? '#ef4444' : percent >= 60 ? '#f59e0b' : '#22c55e'
  return (
    <div className="flex min-w-0 items-center gap-2" title={ctx?.estimate ? `about ${ctx.usedTokens ?? '?'} tokens: an estimate of what it brings along from the app it moved from. The real number comes with its first answer` : ctx ? `${ctx.usedTokens ?? '?'} / ${ctx.maxTokens ?? '?'} tokens` : 'context unknown until the first turn'}>
      <span className="shrink-0 text-[10px] uppercase tracking-[0.12em] text-white/65">ctx</span>
      <div className={`relative h-1.5 ${compact ? 'w-16' : 'w-24'} shrink-0 overflow-hidden rounded-full bg-white/10`}>
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, Math.max(percent ?? 0, percent ? 2 : 0))}%`, background: color }} />
      </div>
      <span className="truncate text-[10px] tabular-nums text-white/75">
        {ctx ? `${ctx.estimate ? '~' : ''}${formatTokens(ctx.usedTokens)}${ctx.maxTokens ? ` / ${formatTokens(ctx.maxTokens)}` : ''}${percent !== null ? ` · ${percent}%` : ''}` : 'n/a'}
      </span>
    </div>
  )
}

/** The model, the mode and the thinking it runs with, in a few words (changed on its Settings page). */
export function AgentSetupWords({ agent }: { agent: EngineAgentState }) {
  const mode = agent.permissionMode || agent.effectivePermissionMode
  const thinking = isAcpRuntime(agent.runtime) ? null : agent.effort || (agent.resolvedEffort ? `${agent.resolvedEffort} (default)` : null)
  // Claude Code's own delete checks ask even in bypass and auto (the owner, 26 Nov: prompts while it said bypass).
  const mayNot = agent.asksNote && !agent.effectivePermissionMode ? ' (may not ask)' : ''
  const stillAsks = mode === 'bypassPermissions' || mode === 'auto' ? ' (some deletes still ask)' : ''
  const words = [modelLabel(agent), mode ? `mode ${mode}${stillAsks}${mayNot}` : null, thinking ? `thinking ${thinking}` : null].filter(Boolean)
  // A click opens its Settings page, where the mode is switched (the owner, 2026-11-24: "i cant flip them from the
  // oasis": since the header shows the mode as words, the words lead to the control).
  return (
    <button type="button" data-agent-setup onClick={() => setAgentPanelTab('settings')} className="min-w-0 truncate text-left text-[10px] text-white/70 underline-offset-2 hover:text-white hover:underline" title="Model, permission mode and thinking: click to change them (its Settings page)">
      {words.join(' · ')}
    </button>
  )
}

/** A turn's reason in plain words; null when there is nothing to say (it simply finished). */
function turnReasonWords(reason: string | null): string | null {
  if (!reason || reason === 'end_turn' || reason === 'question-text') return null
  const words: Record<string, string> = {
    'permission-denied': 'a command was refused',
    permission: 'waiting for a permission',
    question: 'asked you a question',
    plan: 'waiting for its plan to be approved',
    interrupted: 'stopped',
    max_turns: 'step limit reached',
    max_tokens: 'reply cut at its length limit',
    tool_use: 'stopped mid-step',
  }
  return words[reason] ?? null
}

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const color = statusColor(status)
  return (
    <span
      data-agent-status-pill={status}
      className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em]"
      style={{ background: `${color}26`, color, border: `1px solid ${color}66` }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
      {label || status}
    </span>
  )
}

/** Plain text with fenced code blocks; no markdown dependency needed in the 3D windows. */
function RichText({ text, className = '' }: { text: string; className?: string }) {
  const parts = useMemo(() => text.split(/```[a-zA-Z0-9_-]*\n?/), [text])
  return (
    <div className={`whitespace-pre-wrap break-words ${className}`}>
      {parts.map((part, index) => (index % 2 === 1
        ? <pre key={index} className="my-1 overflow-x-auto rounded bg-black/50 px-2 py-1 font-mono text-[11px] leading-snug text-emerald-100/90">{part.replace(/\n$/, '')}</pre>
        : <span key={index}>{part}</span>))}
    </div>
  )
}

/** Opens a picture of this thread in the full-screen viewer, which steps through all of the thread's pictures. */
const ThreadImagesContext = createContext<(fileId: string, name: string) => void>((fileId, name) => {
  openVillageImages([{ url: agentEngineFileUrl(fileId), name }], 0)
})

function openThreadMedia(url: string, name: string) {
  openVillageImages([{ url, name }])
}

/** A Read of a picture: the picture itself, under the open card. */
function ReadImages({ files }: { files: Array<{ id: string; name: string }> }) {
  const openImage = useContext(ThreadImagesContext)
  return (
    <div className="flex flex-wrap gap-2">
      {files.map(file => (
        <button
          key={file.id}
          type="button"
          onClick={() => openImage(file.id, file.name)}
          title={`${file.name} · open`}
          className="overflow-hidden rounded-md border border-white/15 transition-transform duration-300 hover:scale-[1.02] hover:border-[color-mix(in_srgb,currentColor_55%,transparent)]"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- served by the local engine, not optimizable */}
          <img src={agentEngineFileUrl(file.id)} alt={file.name} loading="lazy" draggable={false} className="block cursor-zoom-in max-h-[220px] max-w-full object-contain" />
        </button>
      ))}
    </div>
  )
}

/** Screenshots inside a tool card open in the viewer too. */
function openCaptures(urls: string[], index: number): void {
  openVillageImages(urls.map((url, i) => ({ url, name: `capture ${i + 1}` })), index)
}

// ─── what Claude Code injects on the user side: quiet pills, not raw XML ────

/** A background subagent or command finished: one line, opening to what it reported. */
function TaskPill({ task }: { task: TaskNotice }) {
  const [open, setOpen] = useState(false)
  const tone = task.failed ? 'border-rose-300/30 bg-rose-500/10 text-rose-100' : 'border-violet-300/30 bg-violet-500/10 text-violet-50'
  return (
    <div className={`rounded-lg border ${tone}`}>
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        className="flex w-full items-start gap-2 px-2.5 py-1.5 text-left text-[12px] hover:bg-white/5"
        title={open ? 'Fold it up' : 'What it reported'}
      >
        <span aria-hidden className="mt-[3px] text-[9px] text-white/60">{open ? '▼' : '▶'}</span>
        <span aria-hidden>{task.failed ? '✗' : '✓'}</span>
        <span className="min-w-0 flex-1 break-words font-semibold">{task.label}</span>
      </button>
      <Roll open={open && Boolean(task.body)}>
        <div className="border-t border-white/10 px-2.5 py-2 text-[12.5px] leading-relaxed text-slate-100">
          <Markdown text={task.body} />
        </div>
      </Roll>
    </div>
  )
}

/** <system-reminder> blocks added to a message: folded away, one quiet line. */
function ReminderPill({ reminders }: { reminders: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="text-[10.5px] text-white/55">
      <button type="button" onClick={() => setOpen(value => !value)} className="hover:text-white/80">
        {open ? '▼' : '▶'} {reminders.length === 1 ? 'a system note' : `${reminders.length} system notes`} came with this message
      </button>
      <Roll open={open}>
        {reminders.map((reminder, i) => (
          <pre key={i} className="mt-1 max-h-[240px] overflow-y-auto whitespace-pre-wrap break-words rounded bg-black/30 px-2 py-1 text-[10.5px] text-white/70">{reminder}</pre>
        ))}
      </Roll>
    </div>
  )
}

/** Files already on a sent-files card in this thread, as name and size: a reply's link to one draws no second player. */
const ThreadSentContext = createContext<string>('')
const sentKey = (file: { name: string; size: number | null }) => `\n${file.name}|${file.size}\n`

/** Clickable Mindcraft mission chip inside an agent thread: jumps straight to that mission in Mindcraft. */
export function MissionLinkChip({ mission, label, kitStyle = 'forged' }: { mission: MissionLinkRef; label: string; kitStyle?: MenuStyleId }) {
  const isParchment = kitStyle === 'parchment'
  const isCarbon = mission.lane === 'carbon'
  const laneWord = isCarbon ? 'Carbon' : 'Silicon'
  const multLabel = formatMissionMultiplier(mission.multiplier)
  const minutesLabel = typeof mission.minutes === 'number' && Number.isFinite(mission.minutes) && mission.minutes > 0
    ? `${Math.round(mission.minutes)} min`
    : null
  const extraHint = [multLabel, minutesLabel].filter(Boolean).join(' · ')
  const tone = isParchment
    ? (isCarbon
      ? 'border-[#7c5527]/55 bg-[#b45309]/12 text-[#5c2b08] hover:border-[#7c5527] hover:bg-[#b45309]/20'
      : 'border-[#5e4587]/55 bg-[#5b21b6]/10 text-[#4c1d95] hover:border-[#5e4587] hover:bg-[#5b21b6]/18')
    : (isCarbon
      ? 'border-amber-300/45 bg-amber-400/15 text-amber-100 hover:border-amber-200/80 hover:bg-amber-400/25'
      : 'border-violet-300/45 bg-violet-400/15 text-violet-100 hover:border-violet-200/80 hover:bg-violet-400/25')
  const badgeTone = isParchment
    ? (isCarbon ? 'text-[#78350f]/80' : 'text-[#4c1d95]/80')
    : (isCarbon ? 'text-amber-200/80' : 'text-violet-200/80')
  return (
    <button
      type="button"
      data-mission-link={`${mission.lane}:${mission.file}`}
      data-mission-lane={mission.lane}
      onClick={event => {
        event.stopPropagation()
        openMindcraft(mission.file, mission.lane)
      }}
      title={`Open in Mindcraft (${laneWord} · ${mission.file}${extraHint ? ` · ${extraHint}` : ''})`}
      className={`mx-0.5 inline-flex max-w-full items-baseline gap-1 rounded-md border px-1.5 py-[1px] align-baseline text-[11.5px] font-medium leading-snug transition cursor-pointer ${tone}`}
    >
      <span aria-hidden className={`text-[10px] ${badgeTone}`}>✦</span>
      <span className="truncate">{label}</span>
      {multLabel && <span className={`shrink-0 text-[10px] font-semibold tabular-nums ${badgeTone}`}>{multLabel}</span>}
      <span aria-hidden className={`text-[9.5px] ${badgeTone}`}>↗</span>
    </button>
  )
}

/** Claude's markdown (headings, lists, bold, code, tables), the same renderer as Anorak Pro's window. */
export function ThreadMarkdown({ text, className = '', fileLinks }: { text: string; className?: string; fileLinks?: Record<string, EngineAttachment> }) {
  const kitStyle = useKitStyle()
  const openImage = useContext(ThreadImagesContext)
  const sent = useContext(ThreadSentContext)
  const missionCatalog = useMissionCatalog()
  const rendered = useMemo(() => {
    const blocks = splitMissionCardBlocks(text, missionCatalog)
    if (!blocks.some(b => b.type === 'mission-card')) return renderMarkdown(text)
    return blocks.map((block, index) => (
      block.type === 'mission-card'
        ? <ThreadMissionCard key={`mc-${index}-${block.ref.lane}-${block.ref.file}`} mission={block.ref} fallbackLabel={block.fallbackLabel} />
        : <Fragment key={`md-${index}`}>{renderMarkdown(block.text)}</Fragment>
    ))
  }, [text, missionCatalog])
  const draw = useCallback(({ image, url, label }: { image: boolean; url: string; label: string }) => {
    if (!image) {
      const mission = resolveMissionUrl(url, missionCatalog)
      if (mission) return <MissionLinkChip mission={mission} label={missionChipLabel(label, mission, Boolean(label.trim()))} kitStyle={kitStyle} />
    }
    const kind = threadTarget(url)
    // A web link opens outside the Oasis; pictures, players and embedded pages from the web stay as they are.
    if (kind === 'web') return keepsWebWidget(url, image) ? undefined : <WebLink url={url} label={label} kitStyle={kitStyle} />
    if (kind !== 'file') return undefined
    const file = fileLinks && Object.hasOwn(fileLinks, url) ? fileLinks[url] : undefined
    return file ? <LinkedFile file={file} label={label} openImage={openImage} carded={sent.includes(sentKey(file))} kitStyle={kitStyle} /> : <span data-thread-file-name title={url} className="text-slate-300">📄 {threadFileName(label, url)}</span>
  }, [fileLinks, openImage, sent, missionCatalog, kitStyle])
  const drawInline = useCallback((chunk: string, kind: 'text' | 'code') => {
    const segments = splitMissionMentions(chunk, kind, missionCatalog)
    if (!segments) return undefined
    return (
      <>
        {segments.map((seg, i) => (seg.type === 'mission'
          ? <MissionLinkChip key={i} mission={seg.ref} label={missionChipLabel(seg.text, seg.ref, false)} kitStyle={kitStyle} />
          : kind === 'code'
            ? <code key={i} className="px-1 py-0.5 rounded text-sky-300" style={{ background: 'rgba(56,189,248,0.1)' }}>{seg.text}</code>
            : <span key={i}>{seg.text}</span>))}
      </>
    )
  }, [missionCatalog, kitStyle])
  return (
    <MdTargetContext.Provider value={draw}>
      <MdInlineContext.Provider value={drawInline}>
        <div className={`break-words ${className}`}>{rendered}</div>
      </MdInlineContext.Provider>
    </MdTargetContext.Provider>
  )
}

const Markdown = ThreadMarkdown

/** The engine opens it in his default browser; without that (an older engine), a new tab as before. */
function WebLink({ url, label, kitStyle = 'forged' }: { url: string; label: string; kitStyle?: MenuStyleId }) {
  const open = (event: React.MouseEvent) => {
    // A phone or another machine opens the link itself: the engine would open it on the PC.
    if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)) return
    event.preventDefault()
    void getAgentEngineClient().cmd('openExternalUrl', { url }).catch(error => {
      const why = error instanceof Error ? error.message : String(error)
      if (why === ENGINE_OLDER_THAN_PAGE) window.open(url, '_blank', 'noopener,noreferrer')
      else noticeForFiles(`The link did not open: ${why}`, 'warn')
    })
  }
  return <a href={url} target="_blank" rel="noopener noreferrer" onClick={open} title={url} className="underline" style={{ color: kitStyle === 'parchment' ? '#172554' : '#38bdf8' }}>{label || url}</a>
}

/** A file a reply points at, drawn once as what it is. */
function LinkedFile({ file, label, openImage, carded, kitStyle = 'forged' }: { file: EngineAttachment; label: string; openImage: (fileId: string, name: string) => void; carded: boolean; kitStyle?: MenuStyleId }) {
  const kind = attachmentKind(file)
  const url = agentEngineFileUrl(file.id)
  const linkColor = kitStyle === 'parchment' ? '#172554' : '#38bdf8'
  if (carded && (file.isImage || kind === 'audio' || kind === 'video')) {
    const show = () => (file.isImage ? openImage(file.id, file.name) : openVillageImages([{ url, name: file.name, kind: kind === 'video' ? 'video' : undefined }], 0))
    // The card above plays it; here only its name (sound has no full-screen viewer).
    return kind === 'audio' ? <span className="text-slate-300">📄 {label || file.name}</span> : <button type="button" onClick={show} title={file.name} className="underline" style={{ color: linkColor }}>{label || file.name}</button>
  }
  if (file.isImage) {
    return (
      <button type="button" onClick={() => openImage(file.id, file.name)} title={`${file.name} · open`} className="my-1 block">
        {/* eslint-disable-next-line @next/next/no-img-element -- served by the local engine, not optimizable */}
        <img src={url} alt={label || file.name} loading="lazy" draggable={false} className="block cursor-zoom-in max-h-[220px] max-w-full rounded object-contain" />
      </button>
    )
  }
  if (kind === 'audio') return <VoiceClip fileId={file.id} name={file.name} />
  if (kind === 'video') return <video controls preload="metadata" src={url} className="my-1 max-w-full rounded" style={{ maxHeight: 240 }} />
  const open = () => {
    if (kind === 'text') openMdReader({ fileId: file.id, name: file.name })
    else void openOrDownload(file).catch(error => noticeForFiles(`${file.name}: ${error instanceof Error ? error.message : String(error)}`, 'warn'))
  }
  return <button type="button" onClick={open} title={file.name} className="underline" style={{ color: linkColor }}>{label || file.name}</button>
}

function Clip({ text, limit, className = '' }: { text: string; limit: number; className?: string }) {
  const [open, setOpen] = useState(false)
  if (!text) return null
  const long = text.length > limit
  return (
    <div className={className}>
      <pre className="whitespace-pre-wrap break-words font-mono text-[10.5px] leading-snug text-white/80">{open || !long ? text : `${text.slice(0, limit)}…`}</pre>
      {long && (
        <button type="button" className="mt-0.5 text-[10px] text-sky-300 hover:text-sky-200" onClick={() => setOpen(v => !v)}>
          {open ? 'less' : `more (${text.length} chars)`}
        </button>
      )}
    </div>
  )
}

// ─── log entries ────────────────────────────────────────────────────────────

/** A sent web page opens in his default browser from where it is (the owner, 6 Dec 13:46: no download prompt); an
 *  engine from before openSentPage, and any other file: downloaded in place, as before. */
async function openOrDownload(file: { id: string; name: string }): Promise<void> {
  if (isSentPage(file)) {
    try { await getAgentEngineClient().cmd('openSentPage', { fileId: file.id }); return } catch (error) {
      if (!(error instanceof Error && error.message === ENGINE_OLDER_THAN_PAGE)) throw error
    }
  }
  await downloadInPlace(agentEngineFileUrl(file.id), file.name)
}

/**
 * SendUserFile: a little postcard. Pictures as tilted polaroids (click for full size), sound as a player in the
 * thread (play, pause, scrub, speed), video as a tile that plays in the full-screen viewer, other files as chips
 * that download in place. Nothing navigates the Oasis tab to the file (a cross-origin link did: it replaced the
 * Oasis with the browser's bare player, owner 2026-11-17).
 */
function SentFilesCard({ entry, compact }: { entry: Extract<AgentLogEntry, { type: 'tool' }>; compact: boolean }) {
  const openImage = useContext(ThreadImagesContext)
  const files = entry.attachments || []
  const caption = typeof entry.input?.caption === 'string' ? entry.input.caption.trim() : ''
  const images = files.filter(file => file.isImage)
  const sounds = files.filter(file => attachmentKind(file) === 'audio')
  const videos = files.filter(file => attachmentKind(file) === 'video')
  const texts = files.filter(file => attachmentKind(file) === 'text')
  const others = files.filter(file => attachmentKind(file) === 'file')
  const what = images.length && !others.length && !texts.length
    ? `${images.length === 1 ? 'a picture' : `${images.length} pictures`}`
    : `${files.length === 1 ? 'a file' : `${files.length} files`}`
  return (
    <div className="rounded-2xl p-[1.5px]" style={{ background: 'linear-gradient(135deg, #22d3ee, #a78bfa 55%, #f472b6)' }}>
      <div className="rounded-[14px] bg-slate-950/90 px-3 py-2.5">
        <div className="mb-2 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-slate-200/85">
          <span aria-hidden>📬</span>
          <span>{entry.status === 'running' ? 'sending you something…' : `sent you ${what}`}</span>
        </div>
        {images.length > 0 && (
          <div className={`flex flex-wrap gap-3 px-1 pb-1 ${images.length === 1 ? 'justify-center' : ''}`}>
            {images.map((file, i) => {
              const url = agentEngineFileUrl(file.id)
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => openImage(file.id, file.name)}
                  title={`${file.name} · open full size`}
                  className={`block rounded-md bg-white p-1.5 pb-1 text-left shadow-[0_8px_22px_rgba(34,211,238,0.28)] transition-transform duration-300 hover:z-10 hover:rotate-0 hover:scale-[1.03] ${i % 2 ? 'rotate-1' : '-rotate-1'}`}
                  style={{ width: images.length === 1 ? '100%' : compact ? 128 : 'calc(50% - 8px)' }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- served by the local engine, not optimizable */}
                  <img src={url} alt={file.name} loading="lazy" draggable={false} className="block cursor-zoom-in w-full rounded-sm object-cover" style={{ maxHeight: compact ? 130 : 280 }} />
                  <div className="mt-1 truncate text-center text-[9px] text-slate-500">{file.name}</div>
                </button>
              )
            })}
          </div>
        )}
        {sounds.length > 0 && (
          <div className="mt-2 flex flex-col gap-1.5">
            {sounds.map(file => <VoiceClip key={file.id} fileId={file.id} name={file.name} sizeLabel={file.size !== null ? formatBytes(file.size) : undefined} />)}
          </div>
        )}
        {videos.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {videos.map(file => (
              <button
                key={file.id}
                type="button"
                data-video-attachment
                onClick={() => openVillageImages([{ url: agentEngineFileUrl(file.id), name: file.name, kind: 'video' }], 0)}
                title={`${file.name} · play`}
                className="group relative block overflow-hidden rounded-md border border-white/25 bg-black"
                style={{ width: compact ? 128 : 200 }}
              >
                <video src={`${agentEngineFileUrl(file.id)}#t=0.5`} muted preload="metadata" playsInline className="block w-full object-cover opacity-80" style={{ maxHeight: compact ? 80 : 120 }} />
                <span className="absolute inset-0 flex items-center justify-center text-[28px] text-white/90 drop-shadow transition group-hover:scale-110">▶</span>
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1.5 py-0.5 text-[10px] text-white/85">{file.name}</span>
              </button>
            ))}
          </div>
        )}
        {texts.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {texts.map(file => (
              <span key={file.id} className="inline-flex overflow-hidden rounded-full border border-white/25 bg-white/10 text-[11px] text-slate-100">
                <button
                  type="button"
                  data-text-attachment
                  onClick={() => openMdReader({ fileId: file.id, name: file.name })}
                  title={`${file.name} · read it here (and edit)`}
                  className="px-2.5 py-1 hover:bg-white/15"
                >
                  📖 {file.name}{file.size !== null ? ` · ${formatBytes(file.size)}` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => { void downloadInPlace(agentEngineFileUrl(file.id), file.name).catch(error => noticeForFiles(`${file.name}: ${error instanceof Error ? error.message : String(error)}`, 'warn')) }}
                  title={`Download ${file.name}`}
                  aria-label={`Download ${file.name}`}
                  className="border-l border-white/20 px-2 py-1 hover:bg-white/15"
                >
                  ⬇
                </button>
              </span>
            ))}
          </div>
        )}
        {others.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {others.map(file => (
              <button
                key={file.id}
                type="button"
                onClick={() => { void openOrDownload(file).catch(error => noticeForFiles(`${file.name}: ${error instanceof Error ? error.message : String(error)}`, 'warn')) }}
                title={isSentPage(file) ? `Open ${file.name} in your browser` : `Download ${file.name}`}
                className="rounded-full border border-white/25 bg-white/10 px-2.5 py-1 text-[11px] text-slate-100 hover:bg-white/15"
              >
                {isSentPage(file) ? '🌐' : '📄'} {file.name}{file.size !== null ? ` · ${formatBytes(file.size)}` : ''}
              </button>
            ))}
          </div>
        )}
        {caption && (
          <div
            className="mt-2.5 text-center text-[13px] italic leading-snug text-pink-100/90"
            style={{ fontFamily: '"Segoe Print", "Bradley Hand", "Comic Sans MS", "Apple Color Emoji", "Oasis Emoji", "Segoe UI Emoji", "Noto Color Emoji", cursive' }}
          >
            {compact && caption.length > 160 ? `${caption.slice(0, 160)}…` : caption}
          </div>
        )}
      </div>
    </div>
  )
}

/** When a message was written (E side panel and F screen; the desk screens stay clean). */
function MessageTime({ ts }: { ts: number }) {
  const label = formatMessageTime(ts)
  if (!label) return null
  return <span className="shrink-0 font-mono text-[9.5px] font-normal normal-case tracking-normal text-white/45" title={fullMessageTime(ts)}>{label}</span>
}

/** Pictures the owner pasted or dropped with a message: small thumbnails in the bubble, full size on click. */
function UserPictures({ images, compact }: { images: Array<{ fileId: string; name?: string }>; compact: boolean }) {
  const openImage = useContext(ThreadImagesContext)
  return (
    <div className="mb-1 flex flex-wrap gap-1.5">
      {images.map(image => (
        <button
          key={image.fileId}
          type="button"
          onClick={() => openImage(image.fileId, image.name || 'picture')}
          title={`${image.name || 'picture'} · open full size`}
          className="block overflow-hidden rounded-md border border-white/20 bg-black/30 transition hover:border-white/60"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- served by the local engine, not optimizable */}
          <img src={agentEngineFileUrl(image.fileId)} alt={image.name || 'picture'} loading="lazy" draggable={false} className="block cursor-zoom-in object-cover" style={{ height: compact ? 44 : 72, maxWidth: compact ? 80 : 140 }} />
        </button>
      ))}
    </div>
  )
}

/**
 * An expired Claude login beside an unused API key (engine api-key.js; Anorak 6 Dec, a guest's first summon): his one
 * press sets Settings > Agents > Claude runs on to API key and sends the eaten message again. Only his page may choose.
 */
function UseApiKeyNotice({ text, agentId, className }: { text: string; agentId: string; className: string }) {
  const [state, setState] = useState<string>('idle')
  const press = () => {
    setState('busy')
    getAgentEngineClient().cmd('claudePays', { choice: 'key', retryAgentId: agentId })
      .then(reply => setState((reply as { data?: { retried?: boolean } })?.data?.retried ? 'done' : 'started'))
      .catch(e => setState(e instanceof Error ? e.message : String(e)))
  }
  return (
    <div className={className} data-use-api-key>
      {text}
      <div className="mt-1 not-italic">
        {state === 'idle' || state === 'busy'
          ? <button type="button" disabled={state === 'busy'} onClick={press} className="rounded border border-emerald-300/50 bg-emerald-400/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-400/25 disabled:opacity-60" data-use-api-key-press>{state === 'busy' ? 'Switching...' : 'Use my API key'}</button>
          : state === 'done' ? <span className="text-emerald-200">Now on your API key: your message went again.</span>
          : state === 'started' ? <span className="text-emerald-200">Now on your API key: send your message again.</span>
          : <span className="text-amber-200">{state}</span>}
      </div>
    </div>
  )
}

// mute: a build's read-only session (buildOf): its lines are never voiced, not even on a click (Citizens, 2 Dec).
const LogEntryView = memo(function LogEntryView({ entry, compact, mute = false, dormant = false, atTurnEnd = false }: { entry: AgentLogEntry; compact: boolean; mute?: boolean; dormant?: boolean; /** Its app reads a message only when the turn is over. */ atTurnEnd?: boolean }) {
  const dim = entry.history ? 'opacity-90' : ''
  switch (entry.type) {
    case 'session':
      return (
        <div className={`text-[10px] uppercase tracking-[0.14em] text-white/60 ${dim}`}>
          {entry.observed ? 'observing read-only' : `session · ${entry.model || 'default model'}${entry.permissionMode ? ` · ${entry.permissionMode}` : ''}`}
        </div>
      )
    case 'user': {
      const state = messageStateLabel(entry, atTurnEnd)
      // Task notifications and system reminders are Claude Code talking, not the owner: pills, not a prompt.
      const injected = hasInjectedText(entry.text) ? parseInjectedUserText(entry.text) : null
      const text = injected ? injected.text : entry.text
      return (
        <div className={`flex flex-col gap-1.5 ${dim}`}>
          {(text || (entry.images && entry.images.length > 0)) && (
            <div className="ml-6 rounded-lg border border-sky-300/20 bg-sky-400/10 px-2.5 py-1.5">
              <div className="mb-0.5 flex items-baseline justify-between gap-2 text-[9px] font-black uppercase tracking-[0.14em] text-sky-200/90">
                {/* A wake-up from its schedule is the engine speaking, not the owner: a tag says so (engine schedule.js). */}
                <span>
                  {entry.scheduled
                    ? <span data-thread-scheduled title={`Sent by the agent's schedule: ${entry.scheduled}`} className="rounded bg-amber-300/20 px-1 text-amber-100">scheduled</span>
                    : entry.origin && !/^the owner/.test(entry.origin)
                    ? <span data-thread-origin={/^an unverified sender/.test(entry.origin) ? 'unverified' : 'known'} title={`The engine says this came from ${entry.origin}`} className={/^an unverified sender/.test(entry.origin) ? 'rounded bg-rose-500/30 px-1 text-rose-100' : 'rounded bg-violet-400/20 px-1 text-violet-100'}>{/^an unverified sender/.test(entry.origin) ? 'unverified sender' : `from ${entry.origin.replace(/ (an agent of this village)$/, '')}`}</span>
                    : entry.engineNote
                    ? <span data-thread-engine-note title="The engine's carry-on note (after an engine restart, or on another Claude account), not your words" className="rounded bg-white/15 px-1 text-white/80">engine</span>
                    : entry.state === 'seen' && !entry.origin ? 'prompt' : `you${entry.origin === 'the owner, on Telegram' ? ' · telegram' : entry.origin === 'the owner, by voice' ? ' · voice' : entry.origin === 'the owner, in Mindcraft' ? ' · Mindcraft' : ''}`}
                  {state ? (entry.state === 'waiting' ? <span data-thread-waiting={entry.waits?.why || 'fuel'} className="text-amber-200"> · {state}</span> : ` · ${state}`) : ''}{entry.priority === 'now' ? ' · urgent' : ''}
                </span>
                {!compact && <MessageTime ts={entry.ts} />}
              </div>
              {entry.voice && !compact && <VoiceClip fileId={entry.voice.fileId} durationMs={entry.voice.durationMs} />}
              {entry.images && entry.images.length > 0 && <UserPictures images={entry.images} compact={compact} />}
              {/* Another agent's message is markdown like any reply (headings, `code`); the owner's own words stay as typed. */}
              {text && (!dormant && sentAsMarkdown(entry)
                ? <Markdown text={compact && text.length > 280 ? `${text.slice(0, 280)}…` : text} className="text-[12.5px] text-slate-50" />
                : <RichText text={compact && text.length > 280 ? `${text.slice(0, 280)}…` : text} className="text-[12.5px] text-slate-50" />)}
            </div>
          )}
          {injected && injected.reminders.length > 0 && <div className="ml-6"><ReminderPill reminders={injected.reminders} /></div>}
          {injected?.tasks.map((task, i) => <TaskPill key={`${task.taskId || 'task'}-${i}`} task={task} />)}
        </div>
      )
    }
    case 'text': {
      // A voiced agent's reply ends with <spoken>…</spoken>: the tag is hidden, the line gets a play button.
      const said = splitSpoken(entry.text)
      return (
        <div className={`${entry.parentToolUseId ? 'ml-3 border-l border-violet-300/30 pl-2 text-slate-200' : 'text-slate-100'} text-[12.5px] leading-relaxed ${dim}`}>
          {entry.parentToolUseId && <span className="mr-1 text-[9px] font-black uppercase tracking-[0.12em] text-violet-200/90">subagent</span>}
          {!compact && !entry.parentToolUseId && <div className="-mb-0.5 text-right"><MessageTime ts={entry.ts} /></div>}
          <Markdown text={compact && said.text.length > 600 ? `${said.text.slice(0, 600)}…` : said.text} fileLinks={entry.fileLinks} />
          {said.spoken && !compact && !mute && !entry.parentToolUseId && <SpokenReply spoken={said.spoken} />}
        </div>
      )
    }
    case 'tool':
      if (entry.name === 'SendUserFile' && entry.status !== 'error' && (entry.attachments?.length || entry.status === 'running')) {
        return (
          <div className={`${entry.parentToolUseId ? 'ml-3' : ''} ${dim}`}>
            <SentFilesCard entry={entry} compact={compact} />
          </div>
        )
      }
      {
        // A Read of a picture: the picture instead of "[image]".
        const pictures = (entry.attachments || []).filter(file => file.isImage)
        const output = pictures.length && (entry.output || '').trim() === '[image]' ? '' : entry.output || ''
        return (
          <div className={`${entry.parentToolUseId ? 'ml-3' : ''} ${dim}`}>
            <ToolCallCard
              name={entry.name}
              icon={TOOL_ICONS_MAP[entry.name] || (entry.name.startsWith('mcp__') ? '🔌' : '🔧')}
              display={entry.summary || entry.name}
              input={entry.input}
              result={entry.status === 'running' ? undefined : {
                preview: output,
                isError: entry.status === 'error',
                length: output.length,
                fullResult: output,
              }}
              compact={compact}
              suppressMedia
              bright
              extra={pictures.length ? <ReadImages files={pictures} /> : undefined}
              onImageClick={openCaptures}
            />
          </div>
        )
      }
    case 'subagent':
      return (
        <div className={`rounded-md border border-violet-300/30 bg-violet-500/10 px-2 py-1 ${dim}`}>
          <div className="text-[10px] font-black uppercase tracking-[0.12em] text-violet-200">
            subagent · {entry.subagentType || 'agent'} · {entry.status}{entry.lastToolName && entry.status === 'running' ? ` · ${entry.lastToolName}` : ''}
          </div>
          <div className="text-[12px] text-slate-100">{entry.description}</div>
          {!compact && entry.summary && <Clip text={entry.summary} limit={240} className="mt-0.5" />}
        </div>
      )
    case 'decision':
      return (
        <div className={`rounded-md border border-amber-300/25 bg-amber-500/5 px-2 py-1 text-[11px] text-amber-100 ${dim}`}>
          {entry.requestKind === 'question' ? 'asked' : entry.requestKind === 'plan' ? 'plan' : 'permission'} · {entry.summary || entry.toolName}
          <span className="ml-1 text-white/70">
            {entry.readOnly ? '(seen via hook; answer where it runs)' : entry.resolved ? `-> ${entry.resolved}` : '-> waiting for you'}
          </span>
        </div>
      )
    case 'turn': {
      const color = entry.outcome === 'error' ? VILLAGE_STATUS_COLOR.error : entry.outcome === 'needs-decision' ? VILLAGE_STATUS_COLOR['needs-decision'] : VILLAGE_STATUS_COLOR.waiting
      // Time, steps, the tokens it wrote, and the context after it (the owner, 2026-11-23: "the checkpoint so I can
      // scroll back and see where the context stood"). The dollar figure is what the turn would cost at API prices;
      // he pays a subscription, so it is only on hover, in those words. How much fits is said once, in the header: the
      // model's own window here (1M) stood against the header's 400k, which is what this session can really use.
      const bits = [
        entry.durationMs !== null ? `${(entry.durationMs / 1000).toFixed(1)}s` : null,
        entry.numTurns ? `${entry.numTurns} step${entry.numTurns === 1 ? '' : 's'}` : null,
        typeof entry.outputTokens === 'number' ? `${formatTokens(entry.outputTokens)} tokens written` : null,
        entry.contextTokens !== null ? `context ${formatTokens(entry.contextTokens)}` : null,
      ].filter(Boolean)
      const why = turnReasonWords(entry.reason)
      const label = entry.outcome === 'error' ? 'error' : entry.outcome === 'needs-decision' && entry.reason !== 'question-text' && entry.reason !== 'permission-denied' ? 'needs you' : 'done'
      return (
        <div
          data-turn-line
          className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t pt-1 text-[10.5px] ${dim}`}
          style={{ borderColor: `${color}55` }}
          title={entry.costUsd ? `At API prices this turn would cost ${formatCost(entry.costUsd)}; your subscription covers it.` : undefined}
        >
          <span className="font-black uppercase tracking-[0.12em]" style={{ color }}>{label}</span>
          {why && <span className="text-white/70">{why}</span>}
          {bits.length > 0 && <span className="text-white/65">{bits.join(' · ')}</span>}
        </div>
      )
    }
    case 'notice': {
      const color = entry.level === 'error' ? 'text-rose-200' : entry.level === 'warn' ? 'text-amber-200' : 'text-white/65'
      if (entry.subtype === 'runtime-move') {
        return (
          <div data-runtime-move-marker className="my-1 flex items-center gap-2 text-[12.5px] leading-relaxed text-slate-100/70">
            <span className="h-px flex-1 bg-slate-100/25" />
            <span className="max-w-[80%] text-center">{entry.text.replace(/^—\s*|\s*—$/g, '')}</span>
            <span className="h-px flex-1 bg-slate-100/25" />
          </div>
        )
      }
      if (entry.action === 'use-api-key' && entry.agentId) return <UseApiKeyNotice text={entry.text} agentId={entry.agentId} className={`text-[10.5px] italic ${color} ${dim}`} />
      if (entry.details) {
        return (
          <div className={`text-[10.5px] italic ${color} ${dim}`}>
            {entry.text}
            <details data-notice-details className="not-italic">
              <summary className="w-fit cursor-pointer select-none hover:text-white">details</summary>
              <div className="select-text break-words">{entry.details}</div>
            </details>
          </div>
        )
      }
      return <div className={`text-[10.5px] italic ${color} ${dim}`}>{entry.text}</div>
    }
    default:
      return null
  }
})

// ─── lists ──────────────────────────────────────────────────────────────────

function TodoList({ agent, compact }: { agent: EngineAgentState; compact: boolean }) {
  if (!agent.todos.length) return null
  const done = agent.todos.filter(todo => todo.status === 'completed').length
  const shown = compact ? agent.todos.filter(todo => todo.status !== 'completed').slice(0, 4) : agent.todos
  return (
    <div className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5">
      <div className="mb-1 flex items-center justify-between text-[9px] font-black uppercase tracking-[0.16em] text-white/70">
        <span>todos</span>
        <span className="tabular-nums">{done}/{agent.todos.length}</span>
      </div>
      {shown.map((todo, index) => (
        <div key={`${todo.content}-${index}`} className={`flex gap-1.5 text-[11.5px] leading-snug ${todo.status === 'completed' ? 'text-white/55 line-through' : todo.status === 'in_progress' ? 'text-emerald-100' : 'text-slate-200'}`}>
          <span className="shrink-0 font-mono text-[10px]">{todo.status === 'completed' ? '[x]' : todo.status === 'in_progress' ? '[>]' : '[ ]'}</span>
          <span>{todo.status === 'in_progress' && todo.activeForm ? todo.activeForm : todo.content}</span>
        </div>
      ))}
    </div>
  )
}

function SubagentList({ agent, compact }: { agent: EngineAgentState; compact: boolean }) {
  const running = agent.subagents.filter(s => s.status === 'running')
  const list = compact ? running : agent.subagents.slice(-6)
  if (!list.length) return null
  return (
    <div className="rounded-lg border border-violet-300/20 bg-violet-500/5 px-2.5 py-1.5">
      <div className="mb-1 text-[9px] font-black uppercase tracking-[0.16em] text-violet-200/90">
        subagents{running.length ? ` · ${running.length} running` : ''}
      </div>
      {list.map(sub => (
        <div key={sub.key} className="flex items-center gap-1.5 text-[11.5px] text-slate-100">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: sub.status === 'running' ? '#a78bfa' : sub.status === 'failed' ? '#f87171' : '#64748b' }} />
          <span className="truncate">{sub.description}</span>
          <span className="shrink-0 text-[10px] text-white/65">{sub.subagentType}{sub.status === 'running' && sub.lastToolName ? ` · ${sub.lastToolName}` : sub.status !== 'running' ? ` · ${sub.status}` : ''}</span>
        </div>
      ))}
    </div>
  )
}

// ─── the view ───────────────────────────────────────────────────────────────

export interface AgentSessionViewProps {
  agentId: string
  variant: SessionViewVariant
  /** Rendered above the feed in the 3D window (the 2D panel has its own header). */
  header?: ReactNode
}

/** A finished run of tool calls, folded into one row; a little taller with more calls (stacked cards, last calls). */
// Memoised (Perf's open question, 27 Nov): the grouping builds a new run object on every log change, so without this
// every folded run in view drew again on each streamed piece of a reply. Same run = the same entry objects (a log
// entry object changes only when that entry does, e.g. a call's result arriving).
/**
 * The 'between agents' lane (village-talk.ts; Anorak, 3 Dec 11:28 and 5 Dec 18:28): each exchange another agent, a
 * script or a schedule started is one grey line in the tool-run style, 'Hustler asked · Tyler answered' with its first
 * words and, on the right, when it was sent (the owner, 7 Dec: already folded; the desk screens stay clean like the
 * bubbles); a click opens that exchange: the message and everything the turn did and said. Never his bubble, never voiced.
 */
/** Another agent's, a script's or a schedule's message is markdown like any reply (headings, `code`); his own words and an unverified sender's stay as typed. */
function sentAsMarkdown(entry: Parameters<typeof turnFrom>[0]): boolean {
  const kind = turnFrom(entry).kind
  return kind !== 'owner' && kind !== 'unverified'
}

/** A Between-agents exchange's first message: markdown once opened, plain text (nothing that loads) before. */
export function ExchangeOpenerText({ text, markdown }: { text: string; markdown: boolean }) {
  return markdown
    ? <Markdown text={text} className="text-[12px] text-slate-300" />
    : <div className="whitespace-pre-wrap break-words text-[12px] text-slate-300">{text}</div>
}

const TalkExchange = memo(function TalkExchange({ turn, agentName, compact }: { turn: TalkTurn; agentName: string; compact: boolean }) {
  const [open, setOpen] = useState(false)
  // Its opener's markdown mounts on the first open only: folded (inert blocks input, not loads), a link to a sound or a
  // picture in it would fetch for every exchange in the lane (Merge Kid, 12 Dec). Kept after, so folding it shows no jump.
  const [opened, setOpened] = useState(false)
  const label = exchangeLabel(turn, agentName)
  const message = turn.entries[0]
  return (
    <div className={open ? 'flex flex-col gap-1 rounded-lg border border-white/10 bg-white/[0.03] p-1.5' : ''}>
      <button type="button" data-village-talk aria-expanded={open} onClick={() => { if (!open) setOpened(true); setOpen(!open) }} title={open ? 'Fold it' : 'Talk between agents: click to read it'} className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-1 text-left text-[11.5px] transition ${open ? 'text-slate-300 hover:bg-white/5' : 'border border-white/10 bg-slate-900/50 text-slate-400 hover:border-white/25 hover:text-slate-200'}`}>
        <span aria-hidden data-fold-anim className={`text-[9px] text-white/50 transition-transform duration-[250ms] ease-out motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}>▶</span>
        <span className="min-w-0 flex-1 truncate"><span className="font-semibold">{label}</span>{turn.firstLine ? <span className="text-slate-500"> · {turn.firstLine}</span> : null}</span>
        {!compact && <MessageTime ts={turnSentAt(turn)} />}
      </button>
      <div
        className={`grid transition-[grid-template-rows] duration-[250ms] ease-out motion-reduce:transition-none ${open ? '' : 'pointer-events-none'}`}
        style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
        // Folded, its links take no focus either (React 18 has no typed `inert`).
        {...(open ? {} : ({ inert: '' } as object))}
      >
        <div className="overflow-hidden">
          <div className="flex flex-col gap-1 border-l border-white/15 pl-2">
            {/* The exchange's first message is drawn here, not by LogEntryView: its pictures too. */}
            {message?.type === 'user' && message.images && message.images.length > 0 && <UserPictures images={message.images} compact={compact} />}
            {message?.type === 'user' && <ExchangeOpenerText text={talkBody(message.text)} markdown={opened && sentAsMarkdown(message)} />}
            {groupThread(message?.type === 'user' ? turn.entries.slice(1) : turn.entries).map(sub => (
              <div key={sub.key}>
                {sub.kind === 'tools' ? <ToolRunRow item={sub} compact={compact} /> : sub.kind === 'entry' ? <LogEntryView entry={sub.entry} compact={compact} mute dormant={!opened} /> : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
})

const VillageTalkRow = memo(function VillageTalkRow({ item, agentName, compact }: { item: Extract<ThreadItem, { kind: 'talk' }>; agentName: string; compact: boolean }) {
  return (
    <div data-between-agents className="flex flex-col gap-1">
      <div className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">Between agents</div>
      {item.turns.map(turn => <TalkExchange key={turn.key} turn={turn} agentName={agentName} compact={compact} />)}
    </div>
  )
})

export const ToolRunRow = memo(function ToolRunRow({ item, compact }: { item: Extract<ThreadItem, { kind: 'tools' }>; compact: boolean }) {
  const [open, setOpen] = useState(false)
  const calls = item.entries.length
  const failedNote = item.failed ? <span className="shrink-0 text-rose-300">· {item.failed} failed</span> : null
  const shape = toolRunShape(calls)
  const preview = shape.previewLines ? item.entries.slice(-shape.previewLines) : []
  const dim = !open && item.entries.every(entry => entry.history) ? 'opacity-90' : ''
  // One element for both states (the owner, 14 Dec: "used 1 tool" snapped while the exchanges rolled): the stack of cards
  // flattens, the preview lines roll away and the calls roll down, in the same 280 ms the other folds use.
  return (
    <div data-fold-anim className={`flex flex-col gap-1.5 rounded-lg border transition-[background-color,border-color,padding] duration-[280ms] motion-reduce:transition-none ${open ? 'border-white/10 bg-white/[0.03] p-1.5' : 'border-transparent bg-transparent p-0'} ${dim}`}>
      <button
        type="button"
        data-fold-anim
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        title={open ? 'Fold the calls' : `${calls} tool call${calls === 1 ? '' : 's'}: click to see them`}
        className="relative block w-full text-left transition-[padding-top] duration-[280ms] motion-reduce:transition-none"
        style={{ paddingTop: open ? 0 : shape.stackLayers * 4 }}
      >
        {Array.from({ length: shape.stackLayers }, (_, i) => {
          const depth = shape.stackLayers - i // the farthest card peeks out the most
          return (
            <span
              key={depth}
              aria-hidden
              data-fold-anim
              className={`absolute h-6 rounded-lg border border-white/10 bg-slate-800/60 transition-opacity duration-[280ms] motion-reduce:transition-none ${open ? 'opacity-0' : 'opacity-100'}`}
              style={{ top: i * 4, left: depth * 6, right: depth * 6 }}
            />
          )
        })}
        <span data-fold-anim className={`relative block rounded-lg border transition-[background-color,border-color,padding] duration-[280ms] motion-reduce:transition-none ${open ? 'border-transparent bg-transparent px-1 py-0 hover:bg-white/5' : 'border-white/15 bg-slate-900/85 px-2.5 py-1.5 hover:border-white/30 hover:bg-slate-800/90'}`}>
          <span className={`flex gap-2 text-[11.5px] ${open ? 'items-center' : 'items-start'}`}>
            <span aria-hidden data-fold-anim className={`text-[9px] text-white/60 transition-transform duration-[250ms] ease-out motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}>▶</span>
            <span className={`min-w-0 flex-1 break-words font-semibold ${open ? 'text-slate-100' : 'text-slate-100'}`}>{item.summary}</span>
            {failedNote}
          </span>
          {preview.length > 0 && (
            <Roll open={!open}>
              {preview.map(entry => (
                <span key={entry.key} className="mt-0.5 block truncate pl-4 font-mono text-[10.5px] leading-[14px] text-white/65">
                  {entry.summary || entry.name}
                </span>
              ))}
            </Roll>
          )}
        </span>
      </button>
      <Roll open={open}>
        <div className="flex flex-col gap-1.5">{item.entries.map(entry => <LogEntryView key={entry.key} entry={entry} compact={compact} />)}</div>
      </Roll>
    </div>
  )
}, (a, b) => a.compact === b.compact && a.item.key === b.item.key && a.item.summary === b.item.summary && a.item.failed === b.item.failed
  && a.item.entries.length === b.item.entries.length && a.item.entries.every((entry, i) => entry === b.item.entries[i]))

/**
 * The top of a thread says what is above it (the owner, 28 Nov: "I scroll all the way up and then I can't scroll
 * higher up... I cannot see what the ASI Piller said"): older history loading, an error to retry, older messages with a
 * button that loads them (scrolling up does it too), or the start of the session.
 */
function HistoryTop({ agentId, start, more, onMore }: { agentId: string; start: boolean; more: boolean; onMore: () => void }) {
  const state = useSyncExternalStore(subscribeOlderHistory, () => getOlderHistoryState(agentId), () => getOlderHistoryState(agentId))
  if (state.error) {
    return (
      <button type="button" onClick={() => retryOlderHistory(agentId)} className="py-1 text-center text-[10.5px] text-amber-200 hover:text-amber-100">
        Older history: {state.error} (click to retry)
      </button>
    )
  }
  if (state.loading) return <div className="py-1 text-center text-[10.5px] text-white/65">loading older history…</div>
  if (more) {
    return (
      <button type="button" data-thread-more onClick={onMore} className="py-1 text-center text-[10.5px] text-sky-200/85 hover:text-sky-100">
        ▲ older messages above: scroll up, or click to load them
      </button>
    )
  }
  if (!start) return null
  return (
    <div className="flex items-center gap-2 py-1 text-[9.5px] font-black uppercase tracking-[0.16em] text-white/55">
      <span className="h-px flex-1 bg-white/15" />
      start of the session
      <span className="h-px flex-1 bg-white/15" />
    </div>
  )
}

/** Within this many pixels of the top, the next older piece loads. */
const LOAD_OLDER_MARGIN_PX = 320

/** One subagent's work alone (its mini avatar was clicked): a header naming it and the way back. */
function SubagentHeader({ agent, subagent }: { agent: EngineAgentState; subagent: EngineAgentState['subagents'][number] }) {
  const back = () => useOasisStore.getState().agentEngineDispatch({ type: 'subagent/focus', agentId: null })
  const running = subagent.status === 'running'
  return (
    <div className="flex shrink-0 items-start gap-2 rounded-lg border border-violet-300/30 bg-violet-500/10 px-2.5 py-1.5">
      <div className="min-w-0 flex-1">
        <div className="text-[9.5px] font-black uppercase tracking-[0.14em] text-violet-200">
          subagent · {subagent.subagentType || 'agent'} · {subagent.status}{running && subagent.lastToolName ? ` · ${subagent.lastToolName}` : ''}
        </div>
        <div className="break-words text-[13px] font-semibold text-slate-50" style={{ fontFamily: VILLAGE_FONT_BODY }}>{subagent.description || 'subagent'}</div>
      </div>
      <button
        type="button"
        onClick={back}
        className="shrink-0 rounded-md border border-white/20 bg-white/10 px-2 py-1 text-[11px] font-bold text-white/90 transition hover:bg-white/20"
      >
        ← back to {agent.name}
      </button>
    </div>
  )
}

export function AgentSessionView({ agentId, variant, header }: AgentSessionViewProps) {
  useEnsureMissionCatalog()
  const agent = useOasisStore(s => s.agentEngine.agents[agentId])
  const focusedSubagent = useOasisStore(s => s.agentEngine.focusedSubagent)
  const compact = variant === '3d'
  const log = agent?.log
  // The village's subagent mini avatars: clicking one shows only that subagent's work in its parent's panel.
  const subagent = !compact && agent && focusedSubagent?.agentId === agentId
    ? agent.subagents.find(sub => sub.key === focusedSubagent.key) || null
    : null
  const subagentId = subagent ? subagent.toolUseId || subagent.key : null
  // Its last calls stay open only while a turn runs (village-thread.ts).
  const running = subagent ? subagent.status === 'running' : canInterrupt(agent)
  // How the talk between agents shows in a thread (Settings > Agents; village-talk-setting.ts).
  const talkMode = useTalkMode()
  const items = useMemo(() => {
    if (!log) return []
    if (subagentId) {
      // Its own text counts as "the last text" here, so its finished tool runs fold like the main thread's.
      const own = log.filter(entry => (entry.type === 'text' || entry.type === 'tool') && entry.parentToolUseId === subagentId)
      return groupThread(own.map(entry => ({ ...entry, parentToolUseId: null })), 'open', running)
    }
    // The desk window shows the recent conversation; the side panel and the screen show all of it.
    // Village talk folds as he chose (Settings > Agents: Folded, Open, Hidden).
    const grouped = groupThread(compact ? log.slice(-60) : log, talkMode, running)
    return compact ? grouped.slice(-10) : grouped
  }, [log, compact, subagentId, talkMode, running])
  const canLoadOlder = Boolean(agent && !compact && !subagentId && selectHistoryCursor(agent))
  // Only the newest groups are drawn, more as he scrolls up (thread-window.ts; Perf, 27 Nov: a long thread was tens
  // of thousands of elements and a 600 ms frame on every E). The window starts at an entry's key, fixed when the
  // thread opens (new lines below never push out what he reads), found again in whichever group holds it when older
  // tool calls join a run; another agent or subagent starts a new window.
  const windowOwner = `${agentId}${subagentId ?? ''}`
  const [threadWindow, setThreadWindow] = useState<{ owner: string; from: string | null }>(() => ({ owner: windowOwner, from: null }))
  const windowFrom = threadWindow.owner === windowOwner ? threadWindow.from : null
  const byEntry = useMemo(() => groupsByEntry(items), [items])
  // How many groups were drawn last time: kept if the window's start is ever gone (the log cap dropped it).
  const drawnRef = useRef<number | null>(null)
  const windowStart = compact ? 0 : threadWindowStart(items.length, windowFrom, byEntry, drawnRef.current)
  drawnRef.current = items.length - windowStart
  const shownItems = windowStart > 0 ? items.slice(windowStart) : items
  const windowRef = useRef({ start: windowStart, items, byEntry })
  windowRef.current = { start: windowStart, items, byEntry }
  const setWindowAt = useCallback((index: number) => {
    const group = windowRef.current.items[index]
    if (group) setThreadWindow({ owner: windowOwner, from: pinKeyOf(group) })
  }, [windowOwner])
  useEffect(() => {
    if (compact || windowFrom !== null || !items.length) return
    const from = pinKeyOf(items[windowStart])
    // A restore that already moved it this pass wins.
    setThreadWindow(current => (current.owner === windowOwner && current.from !== null ? current : { owner: windowOwner, from }))
  }, [compact, windowFrom, items, windowStart, windowOwner])
  const openImage = useCallback((fileId: string, name: string) => {
    const images = threadImages(useOasisStore.getState().agentEngine.agents[agentId]?.log || [])
    const index = images.findIndex(image => image.id === fileId)
    const list = index === -1 ? [{ id: fileId, name }] : images
    openVillageImages(list.map(image => ({ url: agentEngineFileUrl(image.id), name: image.name })), Math.max(0, index))
  }, [agentId])
  const sentFiles = useOasisStore(state => (state.agentEngine.agents[agentId]?.log || [])
    .flatMap(entry => (entry.type === 'tool' && entry.attachments ? entry.attachments.map(sentKey) : [])).join(''))
  const scrollRef = useRef<HTMLDivElement>(null)

  // Scrolled near the top: load the piece before. The list is column-reverse, so what is added above leaves the view
  // where it is (scrollTop counts from the bottom).
  // Groups already loaded above the window are drawn first; only when all of them are does the engine send more.
  // `force`: the button at the top, or the wheel turned up where nothing scrolls any more.
  const maybeLoadOlder = useCallback((force = false) => {
    const el = scrollRef.current
    if (!el || compact) return
    const fromTop = el.scrollHeight - el.clientHeight + el.scrollTop
    const short = el.scrollHeight <= el.clientHeight + 40
    if (!force && !short && fromTop >= LOAD_OLDER_MARGIN_PX) return
    const grown = threadWindowGrown(windowRef.current.start)
    if (grown !== null) { setWindowAt(grown); return }
    if (canLoadOlder) void loadOlderHistory(agentId)
  }, [agentId, canLoadOlder, compact, setWindowAt])
  // A thread too short to scroll fills itself up from the past (and finds the start of the session).
  const historyFrom = agent?.historyFrom ?? null
  useEffect(() => { maybeLoadOlder() }, [maybeLoadOlder, items.length, historyFrom, windowStart])
  // A piece of older history just landed above. Chrome aims a smooth (wheel) scroll at a point counted from the top,
  // so a scroll still running would carry on up through everything that landed, to the top of the new text (and load
  // the next piece, and fly through that too). Stop it where the view is: setting scrollTop cancels the animation.
  const landedFromRef = useRef(historyFrom)
  useLayoutEffect(() => {
    if (landedFromRef.current === historyFrom) return
    landedFromRef.current = historyFrom
    const el = scrollRef.current
    if (el && historyFrom !== null) el.scrollTop = el.scrollTop // eslint-disable-line no-self-assign
  }, [historyFrom])

  // Where he was in this thread, kept across a reload (thread-anchor.ts): saved while he scrolls; on the first open
  // after a page load, older history loads until that entry is there, and the view goes back to it. Later opens (E
  // again, F) go back to it only if it is among the groups drawn already; else the newest: putting back a place far up
  // draws everything below it (28 Nov: 1,002 groups and 1-2 s on every E after reading the ASI Piller's start).
  const anchored = !compact && !subagentId
  const restoreRef = useRef<{ anchor: ThreadAnchor; tries: number; reach: boolean } | null>(null)
  const restoreForRef = useRef<string | null>(null)
  const saveTimerRef = useRef<number | null>(null)
  // The log as it is now, for the kept place's transcript line (saved, and found again after a reload).
  const logRef = useRef(log || [])
  logRef.current = log || []
  useLayoutEffect(() => {
    // Armed in the same layout pass that tries it (an effect would run after it, and the first try would be lost).
    if (restoreForRef.current !== agentId) {
      restoreForRef.current = agentId
      // Every open counts, a kept place or not: the first after a page load is the reload case; an agent opened, read
      // far up, closed and opened again is not (28 Nov, measured: counted only with a place kept, that reopen drew all).
      const first = firstOpenThisPage(agentId)
      const anchor = anchored ? readThreadAnchor(agentId) : null
      restoreRef.current = anchor ? { anchor, tries: 0, reach: first } : null
    }
    const restore = restoreRef.current
    const el = scrollRef.current
    if (!restore || !el) return
    // By its transcript line when it has one: a history entry's key is not the same after a reload.
    const key = anchorKeyNow(restore.anchor, logRef.current)
    if (scrollToAnchor(el, key === restore.anchor.key ? restore.anchor : { ...restore.anchor, key })) { restoreRef.current = null; return }
    // Opened again in this page: only a place among the groups drawn is put back; this one is not, so the newest.
    if (!restore.reach) { restoreRef.current = null; return }
    // Loaded but above the window: draw down to it (the next pass scrolls to it). Not loaded: the next older piece.
    const reach = threadWindowFor(windowRef.current.byEntry, key, windowRef.current.start)
    if (reach !== null) { setWindowAt(reach); return }
    if (canLoadOlder && restore.tries < 12) { restore.tries += 1; void loadOlderHistory(agentId) } else restoreRef.current = null
  }, [agentId, anchored, canLoadOlder, items.length, historyFrom, windowStart, setWindowAt])
  const saveAnchorSoon = useCallback(() => {
    if (!anchored || restoreRef.current || saveTimerRef.current !== null) return
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null
      const el = scrollRef.current
      if (!el) return
      const anchor = anchorOf(el)
      if (anchor) {
        const first = anchor.key.startsWith('run:') ? anchor.key.slice(4) : anchor.key
        const line = logRef.current.find(entry => entry.key === first)?.at
        if (typeof line === 'number') anchor.line = line
      }
      writeThreadAnchor(agentId, anchor)
    }, 400)
  }, [agentId, anchored])
  useEffect(() => () => { if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current) }, [])

  if (!agent) return null
  const decisions = agent.owned ? agent.decisions : []
  // Shortened as it is drawn, never in the store: the next piece is joined to the text as it came.
  const liveText = !subagent && agent.live?.text ? hideSpokenLive(withoutRawData(agent.live.text)) : ''

  return (
    <MediaImageViewerContext.Provider value={openThreadMedia}>
    <ThreadImagesContext.Provider value={openImage}>
    <ThreadSentContext.Provider value={sentFiles}>
    <SpokenAgentContext.Provider value={agent.id}>
    <div className={`flex h-full min-h-0 flex-col gap-2 ${VILLAGE_TYPE_CLASS}`} style={{ fontFamily: VILLAGE_FONT_BODY }}>
      {header}
      {/* Every Claude account is out of usage: said large and plain, with when it goes on (engine accounts.js). */}
      <ParkedBanner agent={agent} compact={compact} />
      {subagent && <SubagentHeader agent={agent} subagent={subagent} />}
      {agent.owned && !subagent && compact && (agent.asks || []).map(ask => <OwnerAskShort key={ask.id} agentId={agent.id} ask={ask} />)}
      {agent.owned && !subagent && !compact && <OwnerAskThread asks={agent.asks || []} />}
      {compact && decisions[0] && <DecisionCard agentId={agent.id} decision={decisions[0]} compact />}
      <div className="flex shrink-0 flex-col gap-1.5">
        {/* The context, and on the same line the model, the mode and the thinking, as words (the owner, 2026-11-23:
            "Not the selector... just state it. Because we also state which repo we are working in"). */}
        {!compact && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
            <ContextMeter agent={agent} />
            <AgentSetupWords agent={agent} />
          </div>
        )}
        <TodoList agent={agent} compact={compact} />
        <SubagentList agent={agent} compact={compact} />
      </div>
      {/* column-reverse keeps the view pinned to the newest line without measuring on every
          streamed delta; scrolling up still works and is not yanked back. */}
      <div
        ref={scrollRef}
        data-village-thread
        // Every scroll is noted: a piece of older history waits until the thread is still (village-history.ts). Not
        // wheel events: at the top the wheel moves nothing, and the next piece should land then.
        onScroll={compact ? undefined : () => { noteThreadScroll(agentId); maybeLoadOlder(); saveAnchorSoon() }}
        // His own wheel ends a restore still looking for its entry (he has moved on). Turned up at the very top, where
        // nothing scrolls and no scroll event comes, it loads what is above.
        onWheel={compact ? undefined : event => {
          restoreRef.current = null
          const el = scrollRef.current
          if (el && event.deltaY < 0 && el.scrollHeight - el.clientHeight + el.scrollTop < 2) maybeLoadOlder(true)
        }}
        className={`flex min-h-0 flex-1 flex-col-reverse overflow-y-auto pr-1 [scrollbar-width:thin] ${BRIGHT_GRAYS}`}
      >
      <div className="flex flex-col gap-1.5">
        {!compact && !subagent && (
          // Never what the browser holds the view to (scroll anchoring): an older piece lands between this line and the
          // oldest message, so with the top in view it kept THIS line still and threw him to the top of the piece, past
          // all of it (10 Dec: 50 pages, over a picture written out as text).
          <div className="flex flex-col" style={{ overflowAnchor: 'none' }}>
            <HistoryTop agentId={agent.id} start={agent.historyStart && windowStart === 0} more={windowStart > 0 || canLoadOlder} onMore={() => maybeLoadOlder(true)} />
          </div>
        )}
        {items.length === 0 && (subagent || !agent.live) && (
          <div className="py-3 text-center text-[11px] text-white/60">
            {subagent ? 'Nothing from this subagent in the thread yet.' : agent.unbuilt ? 'No messages to show: it could not start.' : agent.owned || agent.bridged ? 'No messages yet. Say hello.' : 'Waiting for the session to do something.'}
          </div>
        )}
        {shownItems.map(item => (
          <div key={item.key} data-thread-key={item.key} data-thread-entries={item.kind !== 'entry' ? item.entries.map(entry => entry.key).join(' ') : item.key}>
            {item.kind === 'tools' ? <ToolRunRow item={item} compact={compact} /> : item.kind === 'talk' ? <VillageTalkRow item={item} agentName={agentDisplayName(agent)} compact={compact} /> : <LogEntryView entry={item.entry} compact={compact} mute={Boolean(agent.buildOf)} atTurnEnd={isAcpRuntime(agent.runtime)} />}
          </div>
        ))}
        {!subagent && agent.live?.text && (
          <div className="text-[12.5px] leading-relaxed text-slate-100">
            <Markdown text={compact && liveText.length > 600 ? `…${liveText.slice(-600)}` : liveText} />
            <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-emerald-300/80 align-middle" />
          </div>
        )}
        {!compact && decisions.map(decision => <DecisionCard key={decision.requestId} agentId={agent.id} decision={decision} compact={false} />)}
      </div>
      </div>
    </div>
    </SpokenAgentContext.Provider>
    </ThreadSentContext.Provider>
    </ThreadImagesContext.Provider>
    </MediaImageViewerContext.Provider>
  )
}

/** Compact header for the 3D window (name, status, model, context, cost). */
export function SessionWindowHeader({ agent, nearby, screen = false }: { agent: EngineAgentState; nearby: boolean; screen?: boolean }) {
  const talkKey = useControlKey('talk')
  const status = effectiveStatus(agent)
  const color = statusColor(status)
  return (
    <div className="flex shrink-0 flex-col gap-1 border-b pb-1.5" style={{ borderColor: `${color}55` }}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`truncate font-bold tracking-wide text-white ${screen ? 'text-[19px]' : 'text-[16px]'}`} style={{ fontFamily: VILLAGE_FONT_DISPLAY }}>{agent.name}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <StatusPill status={status} label={status === 'needs-decision' ? 'needs you' : status} />
          {/* Its pages, as in the side panel: Mindcraft (its missions for you) and Settings. */}
          {screen && <AgentPanelHeaderTabs missions={agent.openMissions || 0} large build={hasBuildView(agent) ? { state: agent.build?.state || (agent.builds.some(b => b.state === 'building') ? 'building' : 'done'), observerId: 'any' } : null} />}
          {/* Where the E panel has its buttons (the owner, 2026-11-20): back to the side panel (E), close (F or Esc). */}
          {screen && (
            <KitChip data-screen-to-panel="" onClick={() => pressVillageView('E')} title="Back to the side panel (E)" className="text-[11px]">
              E panel
            </KitChip>
          )}
          {screen && (
            <KitChip data-screen-close="" onClick={() => pressVillageView('Esc')} title="Close (F or Esc)" aria-label="Close" className="text-[12px]">
              ✕
            </KitChip>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 text-[10px] text-white/70">
        {/* On the full screen: the repo, as in the side panel (the model, mode, thinking and context are on the line
            under the header). At the desk: the model and the context, small. */}
        <span className="truncate">{agent.runtime === 'mazed' ? 'Mazed · live voice' : agent.readOnly ? `${agent.kind} · read-only` : screen ? cwdLabel(agent.cwd) || 'unknown folder' : modelLabel(agent)}</span>
        {nearby ? <span className="shrink-0 rounded bg-white/15 px-1.5 py-0.5 font-mono font-bold text-white">{talkKey} talk</span> : screen ? null : <ContextMeter agent={agent} compact />}
      </div>
    </div>
  )
}
