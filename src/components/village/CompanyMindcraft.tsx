'use client'

// ░▒▓ COMPANY MINDCRAFT — the team's day: each person's time, every agent with its owner, the leaderboard ▓▒░
// Mindcraft's Company tab. Reads /api/village/company (this Oasis's card, the teammates' pasted cards, the day's board).
// A teammate's card comes by hand: they press Copy my card in their Oasis and send it in any chat; it is pasted here.

import { useEffect, useState } from 'react'

import { createCompanySync, draftAfterSend } from './company-sync'

import { formatClock } from '../../lib/village/work-vow'
import type { CompanyBoard, CompanyCard } from '../../lib/village/company-mindcraft'

interface CompanyState {
  me: string | null
  day: string
  card: CompanyCard
  teammates: CompanyCard[]
  board: CompanyBoard
}

const stop = (event: React.KeyboardEvent) => event.stopPropagation()

const companySync = createCompanySync<CompanyState>(async init => {
  const response = await fetch('/api/village/company', init
    ? { method: init.method, headers: { 'content-type': 'application/json' }, body: init.body }
    : { cache: 'no-store' })
  const body = await response.json().catch(() => null) as (CompanyState & { error?: string }) | null
  return { ok: response.ok, status: response.status, body }
})
const minutes = (m: number) => formatClock(Math.round(m * 60))

export function CompanyMindcraft() {
  const [state, setState] = useState<CompanyState | null>(() => companySync.last())
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [name, setName] = useState('')
  const [paste, setPaste] = useState('')

  // One sync for the page, kept across leaving the tab and coming back (company-sync.ts): this panel only listens.
  useEffect(() => {
    const undo = companySync.listen({
      onState: next => { setState(next); setError('') },
      onLoadError: message => setError(message),
      onNote: message => setNote(message),
    })
    void companySync.load()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void companySync.load() }, 30_000)
    return () => { undo(); window.clearInterval(timer) }
  }, [])
  const post = companySync.post

  const copyCard = async () => {
    if (!state) return
    try {
      await navigator.clipboard.writeText(JSON.stringify(state.card))
      setNote('Your card is on the clipboard: send it to your teammate.')
    } catch {
      setNote('The clipboard refused. Select the card below and copy it.')
    }
  }

  if (error && !state) return <div className="p-6 text-rose-200">Company Mindcraft can&rsquo;t read the book: {error}</div>
  if (!state) return <div className="p-6 text-white/50">Opening the company book…</div>

  const { board } = state
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto px-2 pb-2" data-mindcraft="company">
      <div className="flex flex-wrap items-end gap-3">
        <form
          className="flex items-end gap-2"
          onSubmit={event => {
            event.preventDefault()
            const sent = name
            // Clear only the name that was sent: a new draft typed meanwhile stays.
            if (sent.trim()) void post({ me: sent }).then(ok => { if (ok) setName(current => draftAfterSend(current, sent)) })
          }}
        >
          <label className="flex flex-col text-[12px] text-white/60">
            You are
            <input
              value={name}
              onChange={event => setName(event.target.value)}
              onKeyDown={stop}
              placeholder={state.me || 'Your name'}
              maxLength={40}
              className="mt-1 w-44 rounded border border-white/15 bg-black/50 px-2 py-1 text-[14px] text-white"
              data-company-name
            />
          </label>
          <button type="submit" disabled={!name.trim()} className="mc-tab px-3 py-1.5 text-[13px] disabled:opacity-40">Set name</button>
        </form>
        <button type="button" onClick={() => void copyCard()} className="mc-tab px-3 py-1.5 text-[13px]" data-company-copy>Copy my card</button>
        <form
          className="flex min-w-[260px] flex-1 items-end gap-2"
          onSubmit={event => {
            event.preventDefault()
            const sent = paste
            if (sent.trim()) void post({ card: sent }).then(ok => { if (ok) setPaste(current => draftAfterSend(current, sent)) })
          }}
        >
          <label className="flex flex-1 flex-col text-[12px] text-white/60">
            A teammate&rsquo;s card
            <input
              value={paste}
              onChange={event => setPaste(event.target.value)}
              onKeyDown={stop}
              placeholder="Paste the card they sent you"
              className="mt-1 w-full rounded border border-white/15 bg-black/50 px-2 py-1 font-mono text-[12px] text-white"
              data-company-paste
            />
          </label>
          <button type="submit" disabled={!paste.trim()} className="mc-tab px-3 py-1.5 text-[13px] disabled:opacity-40">Add</button>
        </form>
      </div>
      {note && <div className="text-[13px] text-amber-100/90">{note}</div>}
      {!state.me && <div className="text-[13px] text-white/60">Set your name first, so your card and your agents carry it.</div>}

      <section>
        <h3 className="mc-title text-[22px]">Today&rsquo;s leaderboard <span className="text-[13px] text-white/45">({board.day}: own time plus agents&rsquo; net time)</span></h3>
        <table className="mt-1 w-full text-left text-[14px]">
          <thead className="text-[12px] uppercase tracking-wider text-white/50">
            <tr><th className="py-1 pr-3">#</th><th className="pr-3">Person</th><th className="pr-3">Carbon (own time)</th><th className="pr-3">Silicon net</th><th>Total</th></tr>
          </thead>
          <tbody>
            {board.leaderboard.map(row => (
              <tr key={row.user} className="border-t border-white/10">
                <td className="py-1 pr-3 font-bold">{row.rank}</td>
                <td className="pr-3">{row.user}</td>
                <td className="pr-3 tabular-nums">{minutes(row.carbonMin)}</td>
                <td className="pr-3 tabular-nums">{minutes(row.siliconNetMin)}</td>
                <td className="tabular-nums font-bold">{minutes(row.score)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h3 className="mc-title text-[22px]">Silicon: every agent</h3>
        {board.agents.length === 0 ? <div className="text-[13px] text-white/50">No agent work on the cards yet today.</div> : (
          <table className="mt-1 w-full text-left text-[14px]">
            <thead className="text-[12px] uppercase tracking-wider text-white/50">
              <tr><th className="py-1 pr-3">Agent</th><th className="pr-3">Owner</th><th className="pr-3" title="Inside its turns plus its helpers">Gross</th><th className="pr-3" title="Inside its own turns">Net</th><th>Tokens</th></tr>
            </thead>
            <tbody>
              {board.agents.map(agent => (
                <tr key={`${agent.owner}/${agent.name}`} className="border-t border-white/10">
                  <td className="py-1 pr-3">{agent.name}</td>
                  <td className="pr-3">{agent.owner}</td>
                  <td className="pr-3 tabular-nums">{formatClock(agent.grossSec)}</td>
                  <td className="pr-3 tabular-nums">{formatClock(agent.netSec)}</td>
                  <td className="tabular-nums text-white/50">{agent.tokens === null ? 'not counted' : agent.tokens.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <h3 className="mc-title text-[22px]">Cards</h3>
        <ul className="mt-1 flex flex-col gap-1 text-[13px]">
          <li className="text-white/70">{state.card.user} (you): made from your own book, live.</li>
          {state.teammates.map(card => (
            <li key={`${card.user}/${card.day}`} className="flex items-center gap-2 text-white/70">
              <span>{card.user}: pasted, {card.day}</span>
              <button type="button" onClick={() => void post({ remove: { user: card.user, day: card.day } })} className="rounded border border-white/15 px-2 text-[12px] text-white/60 hover:bg-white/10">Remove</button>
            </li>
          ))}
        </ul>
        <details className="mt-2 text-[12px] text-white/50">
          <summary>Your card as text</summary>
          <textarea readOnly value={JSON.stringify(state.card)} onKeyDown={stop} className="mt-1 h-20 w-full rounded border border-white/10 bg-black/40 p-1 font-mono text-[11px] text-white/70" />
        </details>
      </section>
    </div>
  )
}
