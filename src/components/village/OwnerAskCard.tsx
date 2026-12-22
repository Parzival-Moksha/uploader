'use client'

// ░▒▓ YOUR YES OR NO — a request only the owner answers, on the agent it is about and in Mindcraft ▓▒░
// The owner, 10 Dec, about a request that came on Telegram only: "why a Telegram message? isn't it good enough that I'm
// talking to you here?" The engine (confirm.js asks) holds the request and writes its words; his click here goes through
// his page's own socket, the same way as an agent's mode, and the engine refuses it from anywhere else. Telegram still works.

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import type { EngineOwnerAsk } from '../../lib/agent-engine-types'
import { showNotice } from '../forge/GlobalNotice'
import { focusVillageAgent } from './village-actions'

const BUTTON = 'rounded-md border px-5 py-1.5 text-[15px] font-bold transition disabled:cursor-not-allowed disabled:opacity-40'
const YES = `${BUTTON} border-emerald-300/40 bg-emerald-400/15 text-emerald-100 hover:bg-emerald-400/30`
const NO = `${BUTTON} border-rose-300/40 bg-rose-400/10 text-rose-100 hover:bg-rose-400/25`

/**
 * A real press of the mouse or a finger, once. Not a script's click (isTrusted), not Enter or Space on a focused button
 * (the browser makes those a trusted click with a count of 0; Merge Kid, 10 Dec), and not the second half of a
 * double-click, which could land on the request that moved up.
 */
export const isOwnPress = (event: { isTrusted: boolean; detail: number }) => event.isTrusted && event.detail === 1

/**
 * One request, what matters first and the full list behind a click, with its two buttons always in sight: a long one scrolls in its own lines (alone, it shrinks to
 * the place there is). No key answers it: the
 * panel's Enter and Esc belong to permission cards, and its buttons take no focus (he may be typing to the agent).
 */
function OwnerAskCard({ ask, agentName, settled, alone }: { ask: EngineOwnerAsk; agentName?: string; settled: boolean; alone: boolean }) {
  const [busy, setBusy] = useState(false)
  // Text below the fold is said beside the buttons: he should not say Yes to what he did not see.
  const lines = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  // The first lines name every change; the full list is behind his click (the owner, 22 Dec: far too long).
  const [open, setOpen] = useState(false)
  const folds = ask.first !== undefined && ask.first < ask.lines.length
  const shown = folds && !open ? ask.lines.slice(0, ask.first) : ask.lines
  const measure = useCallback(() => { const el = lines.current; if (el) setMore(el.scrollHeight - el.clientHeight - el.scrollTop > 4) }, [])
  useEffect(() => {
    measure()
    if (!lines.current || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(lines.current)
    return () => watch.disconnect()
  }, [measure, ask.id, open])
  const answer = (yes: boolean) => (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    if (busy || !settled || !isOwnPress(event.nativeEvent)) return
    setBusy(true)
    getAgentEngineClient().cmd('answerAsk', { askId: ask.id, yes })
      .then(() => showNotice(yes ? `Yes: ${ask.what}` : 'No. Nothing changed.', 'info', { hint: true }))
      .catch(error => showNotice(`Your answer did not go through: ${error instanceof Error ? error.message : String(error)}`, 'error'))
      .finally(() => setBusy(false))
  }
  return (
    <div data-owner-ask={ask.id} className={`flex flex-col rounded-lg border border-amber-300/50 bg-amber-500/10 px-3 py-2.5 text-white ${alone ? 'min-h-0' : 'shrink-0'}`}>
      <div className="mb-1 shrink-0 text-[12px] font-bold text-amber-200">{agentName ? `${agentName} needs your Yes or No` : 'Needs your Yes or No'}</div>
      <div data-owner-ask-what className="shrink-0 break-words text-[16px] font-semibold leading-snug">{ask.what}</div>
      <div ref={lines} onScroll={measure} data-owner-ask-lines className={`mt-1.5 flex flex-col gap-1 overflow-y-auto overscroll-contain text-[14px] leading-snug text-white/85 ${alone ? 'min-h-0' : 'max-h-[26vh]'}`}>
        {shown.map((line, index) => <div key={index} className="shrink-0 break-words">{line}</div>)}
      </div>
      <div className="mt-2.5 flex shrink-0 items-center gap-2">
        <button type="button" tabIndex={-1} onMouseDown={event => event.preventDefault()} data-owner-ask-yes className={YES} disabled={busy || !settled} onClick={answer(true)}>Yes</button>
        <button type="button" tabIndex={-1} onMouseDown={event => event.preventDefault()} data-owner-ask-no className={NO} disabled={busy || !settled} onClick={answer(false)}>No</button>
        {folds && <button type="button" tabIndex={-1} onMouseDown={event => event.preventDefault()} data-owner-ask-full className="rounded-md px-2 py-1 text-[13px] font-semibold text-sky-200 underline underline-offset-2 hover:text-sky-100" onClick={event => { event.stopPropagation(); setOpen(!open) }}>{open ? 'Show less' : 'Show the full list'}</button>}
        {more && <span data-owner-ask-more className="text-[13px] font-semibold text-amber-200">The text goes on: scroll it to read the rest.</span>}
      </div>
    </div>
  )
}

/** The small desk window: no buttons there (as a permission card), it opens the panel. */
export function OwnerAskShort({ agentId, ask }: { agentId: string; ask: EngineOwnerAsk }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-300/50 bg-amber-500/10 px-2.5 py-2">
      <span className="line-clamp-2 min-w-0 break-words text-[12px] font-semibold text-white">{ask.what}</span>
      <button type="button" className="rounded-md border border-sky-300/35 bg-sky-400/10 px-2.5 py-1 text-[11px] font-bold text-sky-100 hover:bg-sky-400/25" onClick={event => { event.stopPropagation(); focusVillageAgent(agentId) }}>review</button>
    </div>
  )
}

/** After any request comes, goes or is asked again in other words, no button works for this long. */
export const ASK_SETTLE_MS = 700

/**
 * Which change of the standing requests this is. Counted, never named by the requests themselves: A, then A and B, then A
 * again is two changes, and the cards moved at both (Merge Kid, 10 Dec).
 */
export type AsksSeen = { standing: string; change: number }
export const seeAsks = (seen: AsksSeen, standing: string): AsksSeen => (seen.standing === standing ? seen : { standing, change: seen.change + 1 })

/** True once these requests have stood unchanged for ASK_SETTLE_MS. */
function useSettled(standing: string): boolean {
  const [seen, setSeen] = useState<AsksSeen>({ standing, change: 0 })
  const [settled, setSettled] = useState(-1)
  const next = seeAsks(seen, standing)
  if (next !== seen) setSeen(next) // during the render, so the buttons are never on for the new cards, not for a frame
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(next.change), ASK_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [next.change])
  return settled === next.change
}

/**
 * Several requests share one capped, scrolling place, so what is under them stays in sight. A changed one takes the place
 * of the old, so a click on its way to the old words must not answer the new ones (Merge Goat, 10 Dec).
 */
function OwnerAskGroup({ asks, place }: { asks: Array<{ ask: EngineOwnerAsk; agentName?: string }>; place: 'mindcraft' | 'thread' }) {
  const standing = asks.map(({ ask }) => ask.id).join(' ')
  const settled = useSettled(standing)
  if (!asks.length) return null
  return (
    <div data-owner-asks={place} className="flex max-h-[60%] shrink-0 flex-col gap-2 overflow-y-auto overscroll-contain">
      {asks.map(({ ask, agentName }) => <OwnerAskCard key={ask.id} ask={ask} agentName={agentName} settled={settled} alone={asks.length === 1} />)}
    </div>
  )
}

/** On the agent they are about, above its thread. */
export function OwnerAskThread({ asks }: { asks: EngineOwnerAsk[] }) {
  return <OwnerAskGroup place="thread" asks={asks.map(ask => ({ ask }))} />
}

const SEP = String.fromCharCode(1)

/** Every request standing on an agent, oldest first. */
export function useOwnerAsks(): Array<{ agentId: string; name: string; ask: EngineOwnerAsk }> {
  // A string key, so Mindcraft redraws only when a request comes or goes (not on every agent event).
  const key = useOasisStore(s => s.agentEngine.order.map(id => s.agentEngine.agents[id]).filter(a => a?.asks?.length)
    .flatMap(a => a.asks.map(ask => JSON.stringify({ agentId: a.id, name: a.name || '', ask }))).join(SEP))
  return useMemo(() => (key ? key.split(SEP).map(line => JSON.parse(line) as { agentId: string; name: string; ask: EngineOwnerAsk }).sort((a, b) => a.ask.at - b.ask.at) : []), [key])
}

/** In Mindcraft, above his missions (also while those are still read): the same cards. Nothing when nobody asks. */
export function OwnerAskRows() {
  return <OwnerAskGroup place="mindcraft" asks={useOwnerAsks().map(({ name, ask }) => ({ ask, agentName: name }))} />
}
