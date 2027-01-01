'use client'

// ░▒▓ CONNECTION WARNING — a red card at the top while one of the Oasis's processes is offline ▓▒░
// Stays as long as it is down, goes away by itself when it is back (lib/connection-watch.ts decides):
// - the Oasis server: /api/health every 10 s;
// - the agent engine: its WebSocket (only where this page uses one), with a Retry button;
// - the relay (local only): through /api/relay/local-dev every 15 s, once it was seen running, with Start.
// It replaces the old Village bar's engine pill. An engine restart it reports is said once, as a notice.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { requestConfigTab } from './config/config-tab-request'

import { useOasisStore } from '../../store/oasisStore'
import { useCollabSession } from '../../lib/collab/collab-session'
import { ENGINE_OUTDATED_EVENT, getAgentEngineClient } from '../../lib/agent-engine-client'
import { connectionWarnings, openedOnAnotherDevice, testCopyView, type ConnectionWarningLine } from '../../lib/connection-watch'
import { startUpdatePolling, useOasisUpdate } from '../../lib/oasis-update-client'
import { showNotice } from './GlobalNotice'
import { SecurityNotices } from './SecurityNotices'
import { KitButton, useKitStyle } from '@/components/ui-kit'
import { isHostedBuild } from '../../lib/hosted-build'
import { isCutOffEngineUrl } from '../../lib/agent-engine-url'
import { computePhoneConnectionWarningClearPx, PHONE_CONNECTION_WARNING_CLEAR_VAR } from '../../lib/map/phone-top-clear'

const questCard = '[data-first-quests]:not([data-first-quests="welcome"])'
const questRetry = `body:has(${questCard}) [data-engine-retry]`

/** The warning cards stay red (it is an alarm); each theme dresses its frame, type and kit buttons without changing size or placement. */
const WARNING_CSS = `
[data-connection-warning] [data-warning][data-kit-style="forged"] { border: 3px solid transparent; border-image: url(/ui/rail/plate-red.png) 46 / 14px / 2px stretch; border-radius: 0; background: linear-gradient(180deg, rgba(40,8,8,0.97), rgba(22,4,4,0.98)); backdrop-filter: none; padding: 3px 10px; box-shadow: 0 10px 30px rgba(0,0,0,0.5), 0 0 24px rgba(239,68,68,0.3); font-family: var(--font-eb-garamond), Georgia, serif; }
[data-connection-warning] [data-warning][data-kit-style="glass"] { border: 1px solid rgba(252,165,165,0.58); border-radius: 12px; background: linear-gradient(180deg, rgba(120,18,22,0.72), rgba(78,10,14,0.78)); -webkit-backdrop-filter: var(--kit-glass-blur, blur(8px)); backdrop-filter: var(--kit-glass-blur, blur(8px)); color: #fef2f2; text-shadow: 0 1px 2px rgba(0,0,0,0.85); box-shadow: 0 12px 32px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,220,220,0.2), 0 0 22px rgba(239,68,68,0.32); }
[data-connection-warning] [data-warning][data-kit-style="parchment"] { border: 2px solid #7b1d14; border-radius: 4px; background: linear-gradient(180deg, rgba(138,24,18,0.96), rgba(98,16,12,0.98)); backdrop-filter: none; color: #fff4e0; font-family: var(--font-eb-garamond), 'Palatino Linotype', Palatino, Georgia, serif; box-shadow: 0 8px 24px rgba(34,20,6,0.45), inset 0 0 0 1px rgba(243,228,194,0.45), 0 0 20px rgba(155,42,28,0.38); }
[data-connection-warning] [data-warning][data-kit-style="terminal"] { border: 1px solid #f87171; border-radius: 0; background: #1f0707; backdrop-filter: none; color: #fecaca; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; box-shadow: 0 10px 28px rgba(0,0,0,0.72), inset 0 0 0 1px rgba(248,113,113,0.34), 0 0 22px rgba(239,68,68,0.36); }
[data-connection-warning] [data-warning][data-kit-style="terminal"] [data-warning-title] { font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; letter-spacing: 0.08em; color: #fca5a5; }
[data-connection-warning] [data-warning][data-kit-style="parchment"] [data-warning-title] { font-family: var(--font-cinzel), Georgia, serif; letter-spacing: 0.1em; color: #ffeed2; }
[data-connection-warning] [data-warning] .kit-btn { padding: 5px 12px 4px; font-size: 11px; letter-spacing: 0.08em; white-space: nowrap; }
@media (max-width: 700px) {
  [data-connection-warning][data-kit-style="parchment"] { top: calc(var(--oasis-mobile-top-right-clear, 60px) + 12px); }
}
/* A single offline engine warning beside the quest, clear of the rail and the widest closing card (168 + 350 + 12). */
@media (min-width: 1200px) {
  ${questRetry} { left: 168px; right: 530px; width: auto; margin-inline: auto; transform: none; }
}
/* On narrower screens both need the same corner. Keep Retry above the quest and the full detail for screen readers. */
@media (width < 1200px) {
  body:has([data-engine-retry]) ${questCard} { margin-top: 52px; }
  ${questRetry} [data-warning] { height: 44px; flex-wrap: nowrap; padding: 3px 8px; gap: 6px; }
  ${questRetry} [data-engine-short] { display: block; flex: 1; line-height: 14px; }
  ${questRetry} [data-warning-copy] { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}
`
const HEALTH_EVERY_MS = 10_000
const RELAY_EVERY_MS = 15_000
const CHECK_TIMEOUT_MS = 4_000
// The Oasis server: a dev server compiling can take many seconds to answer /api/health (up, just busy: two 4 s
// timeouts in a row read as "offline", 2026-11-19). A stopped server refuses at once, so a long wait costs nothing.
const HEALTH_TIMEOUT_MS = 15_000

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = CHECK_TIMEOUT_MS): Promise<Response> {
  const abort = new AbortController()
  const timer = window.setTimeout(() => abort.abort(), timeoutMs)
  try {
    return await fetch(url, { cache: 'no-store', ...init, signal: abort.signal })
  } finally {
    window.clearTimeout(timer)
  }
}

/** Runs `check` now and every `everyMs` while the tab is visible (and at once when it comes back). */
function usePoll(check: () => void | Promise<void>, everyMs: number, enabled: boolean) {
  const latest = useRef(check)
  latest.current = check
  useEffect(() => {
    if (!enabled) return
    let timer = 0
    const run = () => {
      if (document.visibilityState === 'visible') void latest.current()
      timer = window.setTimeout(run, everyMs)
    }
    const onVisible = () => { if (document.visibilityState === 'visible') void latest.current() }
    run()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [everyMs, enabled])
}

export function ConnectionWarning({ local, hideAgentEngine = false }: { local: boolean; hideAgentEngine?: boolean }) {
  const connection = useOasisStore(s => s.agentEngine.connection)
  const kitLook = useKitStyle()
  const online = useCollabSession(s => (s.visitor ? 'visitor' as const : s.role ? 'own' as const : null))
  const [serverFailures, setServerFailures] = useState(0)
  // The server answers 401: it runs, but this browser has not got its local key (local-token.ts).
  const [keyMissing, setKeyMissing] = useState(false)
  const [relay, setRelay] = useState<{ running: boolean | null; seen: boolean }>({ running: null, seen: false })
  const [startingRelay, setStartingRelay] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  // The engine said "unknown command" (older than this page): until it connects again (a restart).
  const [outdatedAt, setOutdatedAt] = useState<number | null>(null)
  useEffect(() => {
    const onOutdated = () => setOutdatedAt(useOasisStore.getState().agentEngine.connection.connectedAt ?? 0)
    window.addEventListener(ENGINE_OUTDATED_EVENT, onOutdated)
    return () => window.removeEventListener(ENGINE_OUTDATED_EVENT, onOutdated)
  }, [])
  const engineOutdated = outdatedAt !== null && outdatedAt === (connection.connectedAt ?? 0)

  // Since when the engine has not been connected (the grace period counts from there). Not from its last status
  // change: while it is down it flips between connecting and offline on every retry.
  const engineDownSince = useRef<number | null>(null)
  if (connection.status === 'open' || connection.status === 'disabled') engineDownSince.current = null
  else engineDownSince.current ??= Date.now()

  usePoll(async () => {
    try {
      const res = await fetchWithTimeout('/api/health', undefined, HEALTH_TIMEOUT_MS)
      setKeyMissing(res.status === 401)
      setServerFailures(res.ok || res.status === 401 ? 0 : n => n + 1)
    } catch {
      setServerFailures(n => n + 1)
    }
  }, HEALTH_EVERY_MS, true)

  usePoll(async () => {
    try {
      const res = await fetchWithTimeout('/api/relay/local-dev')
      if (!res.ok) return setRelay(r => ({ ...r, running: null }))
      const body = await res.json() as { running?: boolean }
      setRelay(r => ({ running: body.running === true, seen: r.seen || body.running === true }))
    } catch {
      setRelay(r => ({ ...r, running: null }))
    }
  }, RELAY_EVERY_MS, local)

  // A clock for the grace period and the retry countdown, only while the engine isn't connected.
  const engineWaiting = connection.status === 'connecting' || connection.status === 'offline'
  useEffect(() => {
    if (!engineWaiting) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [engineWaiting])

  // An engine restart, said once (it used to sit in the Village bar's engine pill).
  const restart = connection.status === 'open' ? connection.server?.restart || null : null
  useEffect(() => {
    if (!restart?.line || Date.now() - restart.startedAt > 30 * 60_000) return
    const key = `oasis.engine.restartSaid.${restart.startedAt}`
    try {
      if (window.sessionStorage.getItem(key)) return
      window.sessionStorage.setItem(key, '1')
    } catch { /* storage blocked: say it anyway */ }
    const names = restart.resumed?.length ? ` Told to carry on: ${restart.resumed.map(a => a.name).join(', ')}.` : ''
    showNotice(`Agent engine ${restart.line}.${names}`, restart.stop?.planned === false ? 'warn' : 'info')
  }, [restart])

  // Why the restart this notice asks for would be refused (the update route asks the engine folder check).
  const engineBlocked = useOasisUpdate(s => s.status?.engine?.blocked ?? null)
  useEffect(() => (engineOutdated ? startUpdatePolling() : undefined), [engineOutdated])

  const found = connectionWarnings({
    now: Math.max(now, engineDownSince.current ?? 0),
    engine: hideAgentEngine
      ? { status: 'open', since: now, nextRetryAt: null, error: null }
      : { status: connection.status, since: engineDownSince.current ?? now, nextRetryAt: connection.nextRetryAt, error: connection.error },
    serverFailures,
    relay: local && !hideAgentEngine ? relay : null,
    engineOutdated,
    engineBlocked,
    listBroken: restart?.listBroken ?? null,
    keyMissing,
    packaged: process.env.NEXT_PUBLIC_OASIS_EDITION === 'slim',
    hosted: isHostedBuild(),
    otherDevice: openedOnAnotherDevice(),
    online,
  })
  // A hosted build never asks for the engine, so the address says nothing there.
  const testCopy = !isHostedBuild() && isCutOffEngineUrl() ? testCopyView(found) : null
  const lines = testCopy?.lines ?? found
  const mark = testCopy && (
    <div
      data-test-copy-mark=""
      role="status"
      className="pointer-events-none fixed bottom-1 right-2 z-[var(--z-hud)] select-none text-[10px] leading-none text-white/50 [text-shadow:0_1px_2px_#000]"
    >
      {testCopy.mark}
    </div>
  )
  const warningRef = useRef<HTMLDivElement | null>(null)
  const warningVisible = lines.length > 0
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    if (!warningVisible) {
      root.style.removeProperty(PHONE_CONNECTION_WARNING_CLEAR_VAR)
      return
    }
    let raf = 0
    const sync = () => {
      const rect = warningRef.current?.getBoundingClientRect()
      const clearPx = rect && rect.height > 0 ? computePhoneConnectionWarningClearPx(rect.bottom) : null
      if (clearPx !== null) root.style.setProperty(PHONE_CONNECTION_WARNING_CLEAR_VAR, `${clearPx}px`)
      else root.style.removeProperty(PHONE_CONNECTION_WARNING_CLEAR_VAR)
    }
    const scheduleSync = () => {
      if (raf) window.cancelAnimationFrame(raf)
      raf = window.requestAnimationFrame(() => { raf = 0; sync() })
    }
    sync()
    const resizeObserver = typeof ResizeObserver !== 'undefined' && warningRef.current
      ? new ResizeObserver(sync)
      : null
    if (resizeObserver && warningRef.current) resizeObserver.observe(warningRef.current)
    // When --oasis-mobile-top-right-clear changes (e.g. Map opens/closes), ConnectionWarning moves vertically
    // without changing height; observe :root style mutations so GlobalNotice tracks the new bottom immediately.
    const styleObserver = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(scheduleSync)
      : null
    styleObserver?.observe(root, { attributes: true, attributeFilter: ['style'] })
    window.addEventListener('resize', sync)
    window.addEventListener('orientationchange', sync)
    return () => {
      if (raf) window.cancelAnimationFrame(raf)
      resizeObserver?.disconnect()
      styleObserver?.disconnect()
      window.removeEventListener('resize', sync)
      window.removeEventListener('orientationchange', sync)
      root.style.removeProperty(PHONE_CONNECTION_WARNING_CLEAR_VAR)
    }
  }, [warningVisible, lines.length, kitLook])
  if (!lines.length) return <>{mark}<SecurityNotices /></>
  const engineRetry = lines.length === 1 && lines[0].action === 'retry-engine'

  const startRelay = async () => {
    setStartingRelay(true)
    try {
      const res = await fetchWithTimeout('/api/relay/local-dev', { method: 'POST' }).catch(() => null)
      const body = res ? await res.json().catch(() => null) as { running?: boolean; error?: string } | null : null
      if (body?.running) setRelay({ running: true, seen: true })
      else showNotice(`The relay did not start${body?.error ? `: ${body.error}` : ''}. Run pnpm dev:relay.`, 'error')
    } finally {
      setStartingRelay(false)
    }
  }

  const button = (line: ConnectionWarningLine) => {
    if (line.action === 'retry-engine') {
      return <KitButton data-part="retry" className="shrink-0" onClick={() => getAgentEngineClient().retryNow()}>Retry</KitButton>
    }
    if (line.action === 'start-relay') {
      return <KitButton data-part="start" disabled={startingRelay} className="shrink-0" onClick={() => void startRelay()}>{startingRelay ? 'Starting…' : 'Start'}</KitButton>
    }
    if (line.action === 'engine-settings') {
      return <KitButton data-part="engine-settings" className="shrink-0" onClick={() => { requestConfigTab('misc'); window.dispatchEvent(new CustomEvent('oasis:open-config')) }}>Open</KitButton>
    }
    return null
  }

  return (
    <>
    {mark}
    <SecurityNotices />
    <style>{WARNING_CSS}</style>
    <div
      ref={warningRef}
      data-connection-warning
      data-kit-style={kitLook}
      data-engine-retry={engineRetry ? '' : undefined}
      className="pointer-events-none fixed left-1/2 top-3 z-[calc(var(--z-hud)_+_15)] flex w-max max-w-[min(760px,calc(100vw-24px))] -translate-x-1/2 flex-col gap-1.5 max-[700px]:left-[116px] max-[700px]:right-2 max-[700px]:top-[var(--oasis-mobile-top-right-clear,60px)] max-[700px]:w-auto max-[700px]:max-w-none max-[700px]:translate-x-0 [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:left-[168px] [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:right-2 [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:top-[var(--oasis-mobile-top-right-clear,60px)] [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:w-auto [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:max-w-none [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:translate-x-0"
      role="alert"
    >
      {lines.map(line => (
        <div
          key={line.id}
          data-warning={line.id}
          data-kit-style={kitLook}
          className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-red-400/70 bg-red-950/90 px-3 py-2 text-red-50 shadow-[0_10px_30px_rgba(0,0,0,0.5),0_0_24px_rgba(239,68,68,0.35)] backdrop-blur-md max-[700px]:flex-wrap max-[700px]:gap-x-2 max-[700px]:gap-y-1"
          title={line.id === 'engine' && connection.error ? connection.error : undefined}
        >
          <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-red-500 shadow-[0_0_10px_#ef4444]" />
          {engineRetry && <span data-engine-short aria-hidden className="hidden text-[12px] font-black" title={line.detail}>Agents offline</span>}
          <span data-warning-copy data-warning-title className="shrink-0 text-[12px] font-black uppercase tracking-[0.12em] max-[700px]:shrink">{line.title}</span>
          <span data-warning-copy className="min-w-0 text-[12px] text-red-100/85 [overflow-wrap:anywhere]">{line.detail}</span>
          {button(line)}
        </div>
      ))}
    </div>
    </>
  )
}
