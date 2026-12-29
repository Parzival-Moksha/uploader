'use client'

// ░▒▓ CONNECTION WARNING — a red card at the top while one of the Oasis's processes is offline ▓▒░
// Stays as long as it is down, goes away by itself when it is back (lib/connection-watch.ts decides):
// - the Oasis server: /api/health every 10 s;
// - the agent engine: its WebSocket (only where this page uses one), with a Retry button;
// - the relay (local only): through /api/relay/local-dev every 15 s, once it was seen running, with Start.
// It replaces the old Village bar's engine pill. An engine restart it reports is said once, as a notice.

import { useEffect, useRef, useState } from 'react'
import { requestConfigTab } from './config/config-tab-request'

import { useOasisStore } from '../../store/oasisStore'
import { useCollabSession } from '../../lib/collab/collab-session'
import { ENGINE_OUTDATED_EVENT, getAgentEngineClient } from '../../lib/agent-engine-client'
import { connectionWarnings, openedOnAnotherDevice, type ConnectionWarningLine } from '../../lib/connection-watch'
import { startUpdatePolling, useOasisUpdate } from '../../lib/oasis-update-client'
import { showNotice } from './GlobalNotice'
import { SecurityNotices } from './SecurityNotices'
import { KitButton, useKitStyle } from '@/components/ui-kit'
import { isHostedBuild } from '../../lib/hosted-build'

const questCard = '[data-first-quests]:not([data-first-quests="welcome"])'
const questRetry = `body:has(${questCard}) [data-engine-retry]`

/** The warning cards stay red (it is an alarm); in Forged they wear the red plate edge, their buttons are slim kit buttons. */
const WARNING_CSS = `
[data-connection-warning] [data-warning][data-kit-style="forged"] { border: 3px solid transparent; border-image: url(/ui/rail/plate-red.png) 46 / 14px / 2px stretch; border-radius: 0; background: linear-gradient(180deg, rgba(40,8,8,0.97), rgba(22,4,4,0.98)); backdrop-filter: none; padding: 3px 10px; box-shadow: 0 10px 30px rgba(0,0,0,0.5), 0 0 24px rgba(239,68,68,0.3); }
[data-connection-warning] [data-warning] .kit-btn { padding: 5px 12px 4px; font-size: 11px; letter-spacing: 0.08em; white-space: nowrap; }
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

export function ConnectionWarning({ local }: { local: boolean }) {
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

  const lines = connectionWarnings({
    now: Math.max(now, engineDownSince.current ?? 0),
    engine: { status: connection.status, since: engineDownSince.current ?? now, nextRetryAt: connection.nextRetryAt, error: connection.error },
    serverFailures,
    relay: local ? relay : null,
    engineOutdated,
    engineBlocked,
    listBroken: restart?.listBroken ?? null,
    keyMissing,
    packaged: process.env.NEXT_PUBLIC_OASIS_EDITION === 'slim',
    hosted: isHostedBuild(),
    otherDevice: openedOnAnotherDevice(),
    online,
  })
  if (!lines.length) return <SecurityNotices />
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
    <SecurityNotices />
    <style>{WARNING_CSS}</style>
    <div
      data-connection-warning
      data-engine-retry={engineRetry ? '' : undefined}
      className="pointer-events-none fixed left-1/2 top-3 z-[calc(var(--z-hud)_+_15)] flex w-max max-w-[min(760px,calc(100vw-24px))] -translate-x-1/2 flex-col gap-1.5 max-[700px]:left-[116px] max-[700px]:right-2 max-[700px]:top-[60px] max-[700px]:w-auto max-[700px]:max-w-none max-[700px]:translate-x-0 [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:left-[168px] [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:right-2 [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:top-[60px] [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:w-auto [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:max-w-none [@media(min-width:701px)_and_(max-height:480px)_and_(pointer:coarse)]:translate-x-0"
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
          <span data-warning-copy className="shrink-0 text-[12px] font-black uppercase tracking-[0.12em] max-[700px]:shrink">{line.title}</span>
          <span data-warning-copy className="min-w-0 text-[12px] text-red-100/85 [overflow-wrap:anywhere]">{line.detail}</span>
          {button(line)}
        </div>
      ))}
    </div>
    </>
  )
}
