'use client'

import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { worldQrImage } from '@/lib/collab/qr'
import { presentationKeyAction } from '@/lib/presentation-mode'
import { remapAudiencePlanForBoards } from '@/lib/powerpoint-studio-contract'
import type { Deck } from './pollSession'
import { usePoll, type Plan, type Question, type Role, type View } from './usePoll'
import styles from './poll.module.css'

const types = { poll: 'Poll', rating: 'Rating', words: 'Word cloud', qa: 'Q&A', quiz: 'Quiz', text: 'Text reveal' }
type Kind = keyof typeof types
const prompts = {
  poll: 'Where should we go next?', rating: 'How was the expedition?',
  words: 'What did the island feel like?', qa: 'What would you ask the crew?',
  quiz: 'Which planet has the most visible rings?', text: 'What will you remember tomorrow?',
}
const acceptsText = (k: Kind) => k === 'words' || k === 'qa' || k === 'text'
const sample = { question: 'Where should we go next?', options: ['Moon Valley', 'Coral Reef', 'Pine Forest', 'Neon City'] }
const color = (i: number) => ({ '--ink': ['#b2a1ff', '#ff977e', '#79e5be', '#ffd06b', '#92d4ff'][i] }) as CSSProperties
const letter = (i: number) => String.fromCharCode(i + 65)
const turnout = (v: View) => v.turnout + (v.kind === 'poll' ? ' vote' : ' answer') + (v.turnout === 1 ? '' : 's')
type Send = (action: string, choice?: number) => void

// The one projection surface. Future 3D renderers receive only the published totals.
export function Results({ v }: { v: View }) {
  const { kind, options, totals, turnout } = v
  if (acceptsText(kind)) {
    if (!v.shown?.length) return <p className={styles.quiet}>Waiting for the presenter to share {kind === 'words' ? 'words' : 'a response'}.</p>
    if (kind !== 'words') return <blockquote className={styles.quote}>{v.shown[0].label}</blockquote>
    return <div className={styles.cloud}>{v.shown.map((item, i) =>
      <span key={item.label} style={{ ...color(i%5), fontSize: (1 + item.count / v.shown![0].count) + 'em' }}>
        {item.label} <small>×{item.count}</small>
      </span>)}</div>
  }
  return <div className={styles.results} aria-label="Results">
    {v.average != null && <em>Average {v.average.toFixed(1)} / 5</em>}
    {v.correct != null && <em>{options[v.correct]} · {v.correctCount} of {turnout} correct</em>}
    {options.map((name, i) => <div key={i} style={color(i)}>
      <div className={styles.label}><b>{kind === 'rating' ? name : letter(i)}</b>
        {kind === 'rating' ? (i === 0 ? 'Poor' : i === 4 ? 'Excellent' : '') : name}
        {v.correct === i && ' ✓'}<strong>{totals?.[i] ?? ''}</strong></div>
      <div className={styles.track}><div style={{ width: (100 * (totals?.[i] ?? 0) / (turnout || 1)) + '%' }} /></div>
    </div>)}
  </div>
}

type SavedInsert = { after: number; poll: Question }

function Editor({ id, count, initial, remove }: { id: number, count?: number, initial?: SavedInsert, remove?: () => void }) {
  const prefix = id + '-'
  const [kind, setKind] = useState<Kind>(initial?.poll.kind ?? 'poll')
  const usesSaved = initial && kind === initial.poll.kind
  const choices = usesSaved && initial.poll.options.length >= 2
    ? initial.poll.options
    : kind === 'quiz'
      ? ['Mars', 'Saturn', 'Venus', 'Mercury']
      : sample.options
  const defaultQuestion = usesSaved ? initial.poll.question : prompts[kind]
  const defaultAfter = Math.min(count ?? 499, Math.max(1, initial?.after ?? id))
  const defaultCorrect = usesSaved && initial.poll.correct != null
    ? String(Math.min(choices.length - 1, Math.max(0, initial.poll.correct)))
    : '1'
  return <section className={styles.editor}>
    <label>After board<input type="number" min={1} max={count ?? 499} name={prefix+'after'} required defaultValue={defaultAfter} /></label>
    <label>Slide type<select name={prefix+"type"} value={kind} onChange={event => setKind(event.target.value as Kind)}>
      {Object.entries(types).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
    </select></label>
    <label>Question<input key={kind} required maxLength={80} name={prefix+'question'} defaultValue={defaultQuestion} /></label>
    {(kind === 'poll' || kind === 'quiz') && choices.map((text, i) => <label key={`${kind}-${i}-${text}`} style={color(i)}>
      <span>{letter(i)}</span><input aria-label={'Choice ' + letter(i)} required={kind === 'quiz' || i < 2} pattern={kind === 'quiz' ? '.*\\S.*' : undefined} maxLength={30} name={prefix+'option'} defaultValue={text} />
    </label>)}
    {kind === 'quiz' && <label>Correct choice<select name={prefix+'correct'} defaultValue={defaultCorrect}>
      {choices.map((_, i) => <option key={i} value={i}>{letter(i)}</option>)}
    </select></label>}
    {acceptsText(kind) && <p>Pair a remote to choose what goes on the wall.</p>}
    {remove && <button type="button" onClick={remove}>Remove question</button>}
  </section>
}

function Setup({ start, count, initialPlan }: { start: (r: { poll: Plan }) => void, count?: number, initialPlan?: Plan | null }) {
  const [rows, setRows] = useState<Array<{ id: number; initial?: SavedInsert }>>(() =>
    initialPlan?.inserts.length
      ? initialPlan.inserts.map((ins, idx) => ({ id: idx + 1, initial: ins }))
      : [{ id: 1 }],
  )
  const [dirty, setDirty] = useState(false)
  useEffect(() => {
    if (dirty || !initialPlan?.inserts.length) return
    setRows(initialPlan.inserts.map((ins, idx) => ({ id: idx + 1, initial: ins })))
  }, [dirty, initialPlan])
  return <form className={styles.form} onChange={() => setDirty(true)} onSubmit={event => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const inserts = rows.map(({ id }) => {
      const prefix = id + '-'
      const kind = fields.get(prefix+'type') as Kind
      const entered = fields.getAll(prefix+'option').map(String)
      const options = kind === 'quiz' ? entered : entered.filter(s => s.trim())
      const correct = kind === 'quiz' ? Number(fields.get(prefix+'correct')) : undefined
      return { after: Number(fields.get(prefix+'after')), poll: {
        kind, question: String(fields.get(prefix+'question')), options, correct,
      } }
    })
    start({ poll: { boards: count ?? Math.max(...inserts.map(item => item.after)) + 1, inserts } })
  }}>
    <h1>Ask the room</h1>
    <p>
      {count ? count + ' boards from this picture onward.' : 'Board 1 opens the show. A closing board follows the last question.'}
      {' '}Questions on the same board play in the order below.
      {initialPlan?.inserts.length ? ` Loaded ${initialPlan.inserts.length} saved 2way.space card${initialPlan.inserts.length === 1 ? '' : 's'} from this deck.` : ''}
    </p>
    {rows.map(row => (
      <Editor
        key={`${row.id}-${row.initial ? 'saved' : 'new'}`}
        id={row.id}
        count={count}
        initial={row.initial}
        remove={rows.length === 1 ? undefined : () => { setDirty(true); setRows(rows.filter(r => r.id !== row.id)) }}
      />
    ))}
    {rows.length < 24 && <button type="button" onClick={() => { setDirty(true); setRows([...rows, { id: Math.max(...rows.map(r => r.id)) + 1 }]) }}>Add question</button>}
    <button className={styles.primary}>Start presentation</button>
  </form>
}

function Join({ start }: { start: (r: { code: string }) => void }) {
  const [code, setCode] = useState('')
  useEffect(() => {
    const digits = new URLSearchParams(location.search).get('code')
    if (digits && /^\d{6}$/.test(digits)) setCode(digits)
  }, [])
  return <form className={styles.form} onSubmit={event => { event.preventDefault(); start({ code }) }}>
    <h1>Pair a remote</h1>
    <label>Code on the wall<input type="text" inputMode="numeric" pattern="[0-9]{6}" required
      autoComplete="off" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" /></label>
    <button className={styles.primary}>Request pairing</button>
  </form>
}

function Controls({ v, send, wall }: { v: View, send: Send, wall: boolean }) {
  return <div className={styles.controls} data-film-hide="">
    <button disabled={!v.slide} onClick={() => send('back')}>← Back</button>
    <button className={styles.primary} disabled={v.slide + 1 === v.length || (v.kind === 'quiz' && !v.closed)} onClick={() => send('next')}>
      Next slide →</button>
    {v.board == null && <>
      {acceptsText(v.kind) ? <button onClick={() => send('clear')}>Clear wall</button>
        : v.kind !== 'quiz' && <button onClick={() => send('results')}>{v.revealed ? 'Hide results' : 'Reveal results'}</button>}
      <button disabled={v.closed} onClick={() => send('close')}>{v.closed ? 'Poll closed' : v.kind === 'quiz' ? 'Close & reveal' : 'Close voting'}</button>
    </>}
    {wall && <>
      {v.pairing && <button className={styles.primary} onClick={() => send('pair')}>Pair remote {v.pairing}</button>}
      {(v.pairing || v.paired) && <button onClick={() => send('revoke')}>{v.paired ? 'Disconnect remote' : 'Decline'}</button>}
      <button onClick={() => send('end')}>End show</button>
    </>}
  </div>
}

function Wall({ v, send, deck }: { v: View, send: Send, deck: boolean }) {
  const guestHost = '127.0.0.1:' + (Number(process.env.NEXT_PUBLIC_POLL_PORT) + 1)
  const qr = useMemo(() => worldQrImage('http://' + guestHost + '/join?code=' + v.code), [guestHost, v.code])
  const presenting = deck && v.board != null
  return <>
    <div className={presenting ? styles.inset : styles.wall}>
      <section>
        {v.board == null ? <>
          <div className={styles.kicker}>{v.closed ? 'Closed' : types[v.kind]} · <span data-turnout={v.turnout}>{turnout(v)}</span></div>
          <h1>{v.question}</h1>
          <Results v={v} />
        </> : !deck && <>
          <div className={styles.kicker}>Oasis · Board {(v.board ?? 0) + 1}</div>
          <h1>{v.slide + 1 === v.length ? 'Thank you for answering.' : v.slide ? 'Follow along' : 'The next question'}</h1>
          <p>{v.slide + 1 === v.length ? 'Your answers are in.' : 'Join on your phone.'}</p>
        </>}
      </section>
      {(v.board == null || v.slide + 1 < v.length) && <aside>
        {qr && <img alt="Scan to join the poll" src={qr} />}
        <small>{guestHost}/join</small>
        <strong data-code={v.code}>{v.code}</strong>
      </aside>}
    </div>
    <Controls v={v} send={send} wall />
  </>
}

function Remote({ v, send }: { v: View, send: Send }) {
  if (!v.control) return <section className={styles.form}>
    <h1>{v.pairing ? 'Match this number' : 'Remote unavailable'}</h1>
    {v.pairing && <strong>{v.pairing}</strong>}
    <p>{v.pairing ? 'Approve this number on the presenter’s screen within one minute.' : 'Ask the presenter to disconnect the old remote, then join again.'}</p>
  </section>
  return <section className={styles.phone}>
    <div className={styles.kicker}>Slide {v.slide + 1} / {v.length} {v.board == null && '· ' + turnout(v)}</div>
    <h1>{v.board == null ? v.question : 'Board ' + (v.board + 1)}</h1>
    {v.board == null && <Results v={v} />}
    <Controls v={v} send={send} wall={false} />
    {v.board == null && v.queue && <div className={styles.queue}>
      <h2>Only on this remote</h2>
      {v.queue.length === 0 && <p>Waiting for answers…</p>}
      {v.kind === 'words' && v.shown?.length === 12 && <p>Hide a word to make room for another.</p>}
      {v.queue.map(item => <button key={item.id} disabled={v.kind === 'words' && !item.shown && v.shown?.length === 12} aria-pressed={item.shown} onClick={() => send('publish', item.id)}>
        <span>{item.label}{v.kind === 'words' && ' ×' + item.count}</span> <strong>{item.shown ? 'Hide' : 'Show'}</strong>
      </button>)}
      {v.older && <button onClick={() => send('older')}>Previous answers</button>}
      {v.more && <button onClick={() => send('more')}>More answers</button>}
    </div>}
  </section>
}

type Props = { role: Role, deck?: Deck, boardKeys?: string[], onSlide?: (slide: number) => void, exit?: () => void }

export default function PollStage({ role, deck, boardKeys, onSlide, exit }: Props) {
  const { view, start, status, busy, connected, ended, send, leave, resuming, unavailable } = usePoll(role, deck)
  const wall = role === 'wall'
  const slide = view?.board
  const [savedPlan, setSavedPlan] = useState<Plan | null>(null)
  const worldId = deck?.world
  const deckBoards = deck?.boards
  useEffect(() => {
    if (!wall || !worldId || !deckBoards?.length || view || resuming) return
    const ctrl = new AbortController()
    fetch(`/api/slides/plan?worldId=${encodeURIComponent(worldId)}`, { credentials: 'same-origin', signal: ctrl.signal })
      .then(res => (res.ok ? res.json() : null))
      .then(body => {
        if (ctrl.signal.aborted || !body || typeof body !== 'object') return
        const data = body as { plan?: unknown; anchors?: Array<string | null> }
        const plan = remapAudiencePlanForBoards(data.plan, deckBoards, {
          anchors: data.anchors ?? null,
          boardKeys: boardKeys ?? null,
        })
        if (plan) setSavedPlan(plan)
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [wall, worldId, deckBoards, boardKeys, view, resuming])
  useEffect(() => {
    if (ended) exit?.()
    else if (slide != null) onSlide?.(slide)
  }, [ended, slide, onSlide, exit])
  useEffect(() => {
    if (!wall) return
    const keys = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || (e.target instanceof HTMLButtonElement && ['Enter', 'Space'].includes(e.code))) return
      const step = presentationKeyAction(e)
      if (!step || !view || (step === 'next' && view.kind === 'quiz' && !view.closed)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) send(step === 'next' ? 'next' : 'back')
    }
    window.addEventListener('keydown', keys, true)
    return () => window.removeEventListener('keydown', keys, true)
  }, [wall, send, view])
  // Film mode keeps a running poll on the wall: its question and results are the slide. Its buttons and alarms go.
  return <main className={styles.page} data-film-keep={wall && view && !ended ? '' : undefined} data-ui-panel="" data-overlay={!!onSlide && !!view && slide != null} data-role={role} data-slide={view?.slide}>
    <header><span>◈ &nbsp; OASIS</span><span>{wall ? 'Presentation' : 'Presenter remote'} {view && !wall ? ' · ' + view.code : ''}</span></header>
    {ended ? <section className={styles.form}><h1>{unavailable ? 'Show unavailable' : 'Show ended'}</h1>
        <p>{unavailable ? 'Check the original browser or start a new show.' : 'Answers have been cleared.'}</p><button onClick={() => location.reload()}>Start again</button></section>
      : resuming ? <section className={styles.form}><h1>Reconnecting to the show…</h1>
        <button onClick={() => { leave(); if (exit) exit(); else location.reload() }}>Return to setup</button></section>
      : !view ? <fieldset disabled={busy}>
        {wall ? <Setup start={start} count={deck?.boards.length} initialPlan={savedPlan} /> : <Join start={start} />}
        {exit && <button onClick={exit}>Cancel</button>}
      </fieldset>
      : <fieldset disabled={!connected}>{wall ? <Wall v={view} send={send} deck={!!onSlide} /> : <Remote v={view} send={send} />}</fieldset>}
    {status && !ended && <div role="alert" data-film-hide="" className={styles.status}>{status}</div>}
    {!ended && view && !connected && <button data-film-hide="" onClick={() => { leave(); if (exit) exit(); else location.reload() }}>
      {exit ? 'Leave poll' : wall ? 'Return to setup' : 'Pair again'}
    </button>}
  </main>
}
