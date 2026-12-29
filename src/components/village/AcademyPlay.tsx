'use client'

// ░▒▓ ACADEMY PLAY — the first three lessons as something you do ▓▒░
// Lives inside the hosted skill sheet, in the visitor's own Oasis theme (the UI kit). The only page the
// lesson loads is its own sandbox. The visitor copies a line and opens their AI by their own tap.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { KitButton, KitCard, KitProgress, KitTextField, useKitStyle } from '@/components/ui-kit'
import { copyText } from '@/lib/copy-text'
import {
  POSTER_DETAILS, RACE_GAMES, RACE_TITLE_MAX, posterDetailFeedback, racePoster, slipsFor, auditedTotal, lampStalls, answerFor, marketPrint,
  printArt, putRacePrize, racePrize, type PosterDetailId, type RaceGame, type RacePrize,
} from '@/lib/village/academy-mini'
import { FILM_SECONDS, signalFile, signalFilm, type FilmRescue, type FilmWorld } from '@/lib/village/academy-film'
import { playSoundMoment } from '@/lib/sound-moments'
import {
  ACADEMY_DOOR_PAGE,
  ACADEMY_DOOR_READY,
  ACADEMY_DOOR_WAIT_MS,
  AGENT_DECOYS,
  AGENT_IN_SHORT,
  AGENT_MISSES,
  AGENT_PARTS,
  AGENT_ROUNDS,
  APP_BROKEN_LINE,
  APP_WHO_MAX,
  DOOR_BROKEN_LINE,
  DOOR_LINE,
  FIRST_APPS,
  NEW_AGENT_BUILD,
  TALKING_AIS,
  WAKE_AGAIN_LINE,
  WAKE_LINE,
  agentIsBuilt,
  appIsForMe,
  appLine,
  appWho,
  canKeepFile,
  doorWishes,
  isMagicWord,
  keptName,
  keptPage,
  nextAgentRound,
  pageInAnswer,
  partsOn,
  placeAgentPart,
  readAppOrder,
  readPlayEnd,
  readPlayPlace,
  readWaitingApp,
  sealedPage,
  withDoorCode,
  writeAppOrder,
  writePlayEnd,
  writePlayPlace,
  type AcademyPlayEnd,
  type AcademyPlayId,
  type AgentDecoyId,
  type AgentPartId,
  type AppOrder,
} from '../../lib/village/academy-play'
import type { AcademyTraineeView } from '../../lib/village/village-academy'

const ding = () => { playSoundMoment('ui-confirm', 0.6) }

const FIGURE_CSS = `
.play-part { transition: opacity 260ms ease-out; }
.play-part[data-on="0"] { opacity: 0.3; stroke-dasharray: 3 4; }
.play-part[data-on="1"] { animation: playPop 420ms cubic-bezier(0.2, 1.5, 0.4, 1); transform-box: fill-box; transform-origin: center; }
.play-flame { animation: playFlicker 1.7s ease-in-out infinite; transform-box: fill-box; transform-origin: 50% 100%; }
@keyframes playPop { from { transform: scale(0.4); opacity: 0; } to { transform: none; opacity: 1; } }
@keyframes playFlicker { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.12, 0.93); } }
@media (prefers-reduced-motion: reduce) { .play-part, .play-flame { animation: none !important; transition: none !important; } }
`

/** The agent being built: what it still lacks is a dashed outline. Lines take the theme's ink. */
export function AgentFigure({ parts, joke = null, jokeTick = 0 }: { parts: readonly AgentPartId[]; joke?: AgentDecoyId | null; jokeTick?: number }) {
  const on = (id: AgentPartId) => (parts.includes(id) ? 1 : 0)
  const awake = on('spirit') === 1
  return (
    <svg viewBox="0 0 220 130" className="mx-auto block h-[clamp(96px,20vh,150px)] w-full" role="img"
      aria-label={parts.length ? `Your agent has: ${parts.map(id => AGENT_PARTS.find(part => part.id === id)!.name).join(', ')}` : 'Your agent, still empty'}
      fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <style>{FIGURE_CSS}</style>
      <g key={`home${on('home')}`} className="play-part" data-on={on('home')}>
        <path d="M34 60 110 8l76 52M46 53v69h128V53" stroke={on('home') ? '#5fae6b' : 'currentColor'} />
      </g>
      <path d="M14 122h192" opacity="0.5" />
      <rect x="86" y="36" width="48" height="34" rx="11" />
      {awake
        ? <><circle cx="100" cy="52" r="3.6" fill="currentColor" stroke="none" /><circle cx="120" cy="52" r="3.6" fill="currentColor" stroke="none" /><path d="M102 60q8 6 16 0" /></>
        : <path d="M96 52h8M116 52h8" opacity="0.5" />}
      {joke === 'hat' && (
        <g key={`hat-${jokeTick}`} className="play-part" data-on="1" data-joke="hat">
          <path d="M84 36h52" stroke="#f59e0b" strokeWidth="4" />
          <path d="M94 36 98 15h24l4 21Z" fill="#7c3aed" stroke="#f59e0b" strokeWidth="2.5" />
          <path d="M96 30h28" stroke="#fbbf24" strokeWidth="3" />
        </g>
      )}
      <g key={`body${on('body')}`} className="play-part" data-on={on('body')}>
        <rect x="88" y="74" width="44" height="36" rx="9" stroke={on('body') ? '#4c9be8' : 'currentColor'} />
        <path d="M88 82 70 94M132 82l18 12M100 110v12M120 110v12" stroke={on('body') ? '#4c9be8' : 'currentColor'} />
      </g>
      <g key={`spirit${on('spirit')}`} className="play-part" data-on={on('spirit')}>
        <path className={awake ? 'play-flame' : undefined} d="M110 80c1 6 8 8 8 15a8 8 0 0 1-16 0c0-4 2-6 4-8 1 3 2 4 3 4 0-4 0-7 1-11z"
          fill={awake ? '#ff9b3d' : 'none'} stroke={awake ? '#e0701a' : 'currentColor'} strokeWidth="2" />
      </g>
      <g key={`keys${on('keys')}`} className="play-part" data-on={on('keys')}>
        <path d="M161 88a6 6 0 1 0-12 0 6 6 0 0 0 12 0zM155 94v17M155 104h6M155 111h5" stroke={on('keys') ? '#d39a1c' : 'currentColor'} />
      </g>
      {joke === 'cake' && (
        <g key={`cake-${jokeTick}`} className="play-part" data-on="1" data-joke="cake">
          <path d="M148 100h34" stroke="currentColor" strokeWidth="2.5" />
          <rect x="152" y="85" width="26" height="14" rx="3" fill="#f9a8d4" stroke="#be185d" strokeWidth="2" />
          <path d="M152 90q6.5 4 13 0t13 0" stroke="#fff7ed" strokeWidth="2.2" />
          <path d="M165 85v-8" stroke="#fbbf24" strokeWidth="2.5" />
          <path className="play-flame" d="M165 69c1 3 3 4 3 6a3 3 0 0 1-6 0c0-2 2-3 3-6z" fill="#ff9b3d" stroke="#e0701a" strokeWidth="1.2" />
        </g>
      )}
    </svg>
  )
}

function Say({ children }: { children: ReactNode }) {
  return <p aria-live="polite" className="text-[15px] leading-snug">{children}</p>
}

/**
 * The line to give the AI: copy it, then go there. `sent`: the visitor has been there already.
 * `sameTalk`: what the AI did in the conversation this line belongs to; no link then, it would open a new one.
 * `code`: the door the line is about. It goes along, and then a new conversation does as well. `anyTalk`: the line needs no other.
 */
function GiveLine({ line, ai, sent = false, sameTalk, code = null, anyTalk = false, onOpened, onCopy }: { line: string; ai: string | null; sent?: boolean; sameTalk?: 'built your door' | 'built your app' | 'answered you'; code?: string | null; anyTalk?: boolean; onOpened?: () => void; onCopy?: () => void }) {
  const kit = useKitStyle()
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const text = useRef<HTMLDivElement>(null)
  const whole = withDoorCode(line, code)
  const carries = whole !== line
  // All of it is copied, so what is not shown is told (Hacker, 27 Dec).
  const shown = carries ? whole.slice(line.length).trim() : ''
  const more = shown.split('\n').length - 2
  const alone = carries || anyTalk
  useEffect(() => setState('idle'), [whole])
  const target = TALKING_AIS.find(item => item.id === ai)
  const name = target?.name ?? 'your AI'
  const copy = async () => {
    onCopy?.()
    const ok = await copyText(whole)
    // No clipboard here: the line is marked, so the visitor's own copy takes it.
    if (!ok && text.current) window.getSelection()?.selectAllChildren(text.current)
    if (ok) ding()
    setState(ok ? 'copied' : 'failed')
  }
  const copyFirst = state === 'idle' && !sent
  const told = state === 'failed'
    ? `The line is marked above: copy it from there${alone ? ', all of it' : sameTalk ? `, then paste it into the conversation where ${name} ${sameTalk}` : ''}.`
    : alone ? state === 'copied'
      ? 'Paste it into the same conversation. If that takes no more, open a new one: this line works there too.'
      : `${carries ? `The code of your ${sameTalk === 'built your app' ? 'app' : 'door'} goes along, so it` : 'It'} works in the same conversation and in a new one.`
    : sameTalk
      ? state === 'copied'
        ? `Now go back to the conversation where ${name} ${sameTalk}, and paste it there.`
        : `It goes into the same conversation, where ${name} ${sameTalk}.`
      : 'Paste the line in your AI, send it, then come back here.'
  return (
    <div className="flex flex-col gap-2">
      <KitCard>
        <div ref={text} className="select-text">
          <p data-play-line className="text-[13px] leading-snug">{line}</p>
          {carries && <pre data-play-line-code className="mt-1 max-h-[2.6em] overflow-hidden whitespace-pre-wrap break-all text-[11px] leading-snug opacity-70">{shown}</pre>}
          {carries && more > 0 && <p data-play-line-more className="select-none text-[11px] leading-snug opacity-70">and {more} more line{more === 1 ? '' : 's'}, copied too</p>}
        </div>
      </KitCard>
      <div className="flex flex-wrap gap-2">
        <KitButton variant={copyFirst ? 'primary' : 'plain'} data-play-copy className="min-h-[44px] flex-1" onClick={() => { void copy() }}>
          {state === 'copied' ? 'Copied ✓' : sent ? 'Copy it again' : 'Copy the line'}
        </KitButton>
        {target && (!sameTalk || alone) && (
          <a data-play-open data-kit-style={kit} data-variant={state !== 'idle' ? 'primary' : 'plain'} className="kit-btn flex min-h-[44px] flex-1 items-center justify-center text-center"
            href={target.link} target="_blank" rel="noopener noreferrer" onClick={onOpened}>
            Open {target.name}
          </a>
        )}
      </div>
      {told && <p role="status" data-play-told className="text-[12.5px]">{told}</p>}
    </div>
  )
}

function PickAi({ onPick }: { onPick: (id: string) => void }) {
  return (
    <>
      <Say>Somewhere out there a spirit is already awake. Whose door do you knock on?</Say>
      <div className="grid grid-cols-1 gap-2">
        {TALKING_AIS.map(item => (
          <KitButton key={item.id} data-play-ai={item.id} className="min-h-[52px] w-full" onClick={() => onPick(item.id)}>
            {item.name}
            <span className="block text-[12px] font-normal normal-case tracking-normal">{item.door}</span>
          </KitButton>
        ))}
      </div>
      <p className="text-[12.5px]">Never used one? Take the first. If you have one already, take yours.</p>
    </>
  )
}

function BuildAgent({ onWin }: { onWin: () => void }) {
  const [build, setBuild] = useState(NEW_AGENT_BUILD)
  const [joke, setJoke] = useState<AgentDecoyId | null>(null)
  const [jokeTick, setJokeTick] = useState(0)
  const jokeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (jokeTimer.current) clearTimeout(jokeTimer.current) }, [])
  const parts = partsOn(build)
  const round = AGENT_ROUNDS[Math.min(build.round, AGENT_ROUNDS.length - 1)]
  const last = build.round === AGENT_ROUNDS.length - 1
  const place = (id: AgentPartId | AgentDecoyId) => {
    const next = placeAgentPart(build, id)
    if (next.shown && !build.shown) ding()
    if (jokeTimer.current) { clearTimeout(jokeTimer.current); jokeTimer.current = null }
    if (!next.shown && (id === 'hat' || id === 'cake')) {
      setJoke(id)
      setJokeTick(value => value + 1)
      jokeTimer.current = setTimeout(() => { setJoke(null); jokeTimer.current = null }, 2600)
    } else {
      setJoke(null)
    }
    setBuild(next)
  }
  const goOn = () => {
    if (jokeTimer.current) { clearTimeout(jokeTimer.current); jokeTimer.current = null }
    setJoke(null)
    const next = nextAgentRound(build)
    if (agentIsBuilt(next)) onWin()
    else setBuild(next)
  }
  const has = (id: AgentPartId | AgentDecoyId) => parts.some(part => part === id)
  return (
    <>
      <AgentFigure parts={parts} joke={joke} jokeTick={jokeTick} />
      <Say>{build.shown ? round.works : round.trouble}</Say>
      {build.shown ? (
        <KitButton autoFocus variant="primary" data-play-next className="min-h-[46px] w-full" onClick={goOn}>{last ? 'Let it run' : 'Go on'}</KitButton>
      ) : (
        <>
          <p role="status" className="text-[12.5px] font-bold">{build.missed ? AGENT_MISSES[build.missed] : 'Which part does it need?'}</p>
          <div className="grid grid-cols-3 gap-2">
            {[...AGENT_PARTS, ...AGENT_DECOYS].map(part => (
              <KitButton key={part.id} data-play-part={part.id} disabled={has(part.id)} className="min-h-[52px] w-full" onClick={() => place(part.id)}>
                {part.name}
                <span className="block whitespace-nowrap text-[11px] font-normal normal-case tracking-normal">{has(part.id) ? 'has it' : part.hint}</span>
              </KitButton>
            ))}
          </div>
        </>
      )}
    </>
  )
}

/** It ends in one of three ways, and the page says which: right at once, right after being told, or never right. */
function WakeAgent({ onWin }: { onWin: (end: AcademyPlayEnd) => void }) {
  const [place, setPlace] = useState(() => readPlayPlace('spirit', 2))
  const [word, setWord] = useState('')
  const [wrong, setWrong] = useState(false)
  const again = place.fix === true
  const move = (next: typeof place) => { setPlace(next); writePlayPlace('spirit', next) }
  const tryWord = () => {
    if (isMagicWord(word)) onWin(again ? 'mended' : 'won')
    else setWrong(true)
  }
  const tellIt = () => { move({ ...place, fix: true }); setWrong(false); setWord('') }
  if (!place.ai || place.step === 0) return <PickAi onPick={ai => move({ ai, step: 1 })} />
  const retry = !again && place.step === 2
  const switchAi = () => { setWrong(false); setWord(''); move({ ai: null, step: 0 }) }
  return (
    <>
      {retry ? <RetryLine onSwitch={switchAi} /> : <Say>{again ? 'Ask it to check the word again.' : 'Ask for the magic word. It comes on the last line.'}</Say>}
      {again
        ? <GiveLine line={WAKE_AGAIN_LINE} ai={place.ai} sameTalk="answered you" anyTalk />
        : <GiveLine line={WAKE_LINE} ai={place.ai} sent={place.step === 2} onOpened={() => move({ ...place, step: 2 })} />}
      <form className="flex flex-col gap-2" onSubmit={event => { event.preventDefault(); tryWord() }}>
        <KitTextField size="large" data-play-word label="The magic word it told you" autoComplete="off" autoCapitalize="none" spellCheck={false} value={word}
          onChange={(event: { target: { value: string } }) => { setWord(event.target.value); setWrong(false) }} />
        {wrong && (
          <div role="status" className="flex flex-col gap-2 text-[12.5px]">
            <p>Not that one. It has five letters. Is this really what it told you?</p>
            {!again && <KitButton data-play-tell-it className="min-h-[44px] w-full" onClick={tellIt}>Yes: tell it that it is wrong</KitButton>}
          </div>
        )}
        <KitButton type="submit" variant="primary" data-play-say disabled={!word.trim()} className="min-h-[46px] w-full">Say the word</KitButton>
      </form>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {!retry && <button type="button" data-play-back className="min-h-[32px] text-[12.5px] underline" onClick={switchAi}>another AI</button>}
        {/* Without an account a closed tab is a lost conversation: the first line opens a new one. */}
        {again && <button type="button" data-play-lost className="min-h-[32px] text-[12.5px] underline" onClick={() => { setWrong(false); setWord(''); move({ ai: place.ai, step: 1 }) }}>I lost that conversation</button>}
        {again
          ? <button type="button" data-play-without className="min-h-[32px] text-[12.5px] underline" onClick={() => onWin('nearly')}>still no word: go on without it</button>
          : <button type="button" data-play-no-word className="min-h-[32px] text-[12.5px] underline" onClick={tellIt}>it answered, but gave no word</button>}
      </div>
    </>
  )
}

/**
 * The small frame page applies the extra network restrictions in browsers that support them. If it does
 * not answer, the sandbox still hides the world path, but only the inline policy is available.
 */
function SealedFrame({ page, title }: { page: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const onSite = /^https?:$/.test(window.location.protocol)
  const [direct, setDirect] = useState(!onSite)
  // Before the browser goes on: neither its word nor its load may come while nobody listens.
  useLayoutEffect(() => {
    const el = frame.current
    if (direct || !el) return
    let settled = false
    const fallback = () => {
      if (settled) return
      settled = true
      setDirect(true)
    }
    let timer = setTimeout(fallback, ACADEMY_DOOR_WAIT_MS)
    const ready = (event: MessageEvent) => {
      if (settled || event.source !== el.contentWindow || event.data !== ACADEMY_DOOR_READY) return
      settled = true
      clearTimeout(timer)
      el.contentWindow?.postMessage(sealedPage(page), '*')
    }
    // Loaded and no word from it: something else is at that address.
    const loaded = () => {
      if (settled) return
      clearTimeout(timer)
      timer = setTimeout(fallback, 400)
    }
    window.addEventListener('message', ready)
    el.addEventListener('load', loaded)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('message', ready)
      el.removeEventListener('load', loaded)
    }
  }, [direct, page])
  const look = 'block h-[clamp(240px,42dvh,420px)] w-full rounded-lg border border-current bg-black'
  return direct
    ? <iframe key="direct" data-play-door="direct" title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={sealedPage(page, onSite ? `${window.location.origin}/` : undefined)} className={look} />
    : <iframe key="door" ref={frame} data-play-door="page" title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" src={ACADEMY_DOOR_PAGE} className={look} />
}

function RetryLine({ onSwitch }: { onSwitch: () => void }) {
  return <Say>No answer? Copy it again or try <button type="button" data-play-back className="min-h-[32px] underline" onClick={onSwitch}>another AI</button>.</Say>
}

/** Opening a tab tells us nothing about the answer. Ask about a broken preview only after they have one. */
function ReplyChoice({ onCode, onPreview }: { onCode: () => void; onPreview: () => void }) {
  return (
    <div className="flex flex-col gap-1">
      <KitButton data-play-only-code variant="primary" className="min-h-[46px] w-full" onClick={onCode}>I got code · paste it here</KitButton>
      <button type="button" data-play-preview className="min-h-[40px] text-[13px] underline" onClick={onPreview}>I got a preview in my AI</button>
    </div>
  )
}

type Gift = { name: string; mine: boolean; quiet?: boolean }

function DoorHere({ page, onPage, fixed = false, title = 'The door your agent built', gift }: { page: string | null; onPage: (page: string | null) => void; fixed?: boolean; title?: string; gift?: Gift }) {
  const [text, setText] = useState('')
  const [paste, setPaste] = useState(false)
  const canKeep = gift && typeof window !== 'undefined' && window.navigator && canKeepFile(window.navigator)
  if (page) {
    return (
      <div className="flex flex-col gap-1">
        <SealedFrame key={page} page={page} title={title} />
        {canKeep && <KeepIt page={page} gift={gift} />}
        {!fixed && <button type="button" data-play-other-code className="min-h-[32px] self-start text-[12.5px] underline" onClick={() => onPage(null)}>paste a newer one</button>}
      </div>
    )
  }
  if (gift && !canKeep) return null
  if (gift && !paste) {
    if (gift.quiet) return (
      <button type="button" data-play-attach title={gift.name} className="min-h-[36px] self-start text-[12.5px] underline" onClick={() => setPaste(true)}>
        Paste the code to keep this door
      </button>
    )
    return <KitButton data-play-attach title={gift.name} className="min-h-[46px] w-full" onClick={() => setPaste(true)}>Paste the code to keep a copy</KitButton>
  }
  return (
    <KitTextField multiline rows={3} data-play-code label="Paste the whole answer or just the code" autoComplete="off" spellCheck={false} value={text}
      hint={text.trim() ? 'I see no page in this. Copy the whole answer, from its first line to its last.' : 'Only paste your own result. Leave out personal details.'}
      onChange={(event: { target: { value: string } }) => {
        const found = pageInAnswer(event.target.value)
        setText(found ? '' : event.target.value)
        if (found) { ding(); onPage(found) }
      }} />
  )
}

function BuildDoor({ onWin, reward }: { onWin: () => void; reward: ReactNode }) {
  const [place, setPlace] = useState(() => readPlayPlace('body', 2))
  const [open, setOpen] = useState(false)
  const [thing, setThing] = useState('')
  const [code, setCode] = useState(false)
  const [preview, setPreview] = useState(false)
  const [page, setPage] = useState<string | null>(null)
  /** The door's code last seen here, for the lines about it; only as long as this page is open. */
  const [kept, setKept] = useState<string | null>(null)
  const [wish, setWish] = useState<string | null>(null)
  const broken = place.fix === true
  const move = (next: typeof place) => { setPlace(next); writePlayPlace('body', next) }
  const setBroken = (fix: boolean) => { if (fix !== broken) move({ ai: place.ai, step: place.step, ...(fix ? { fix: true as const } : {}) }) }
  // An AI preview can also come with code. Accept it at the reveal or before choosing the change.
  const revealed = open || place.step === 2
  const firstDoor = (code || revealed) && (
    <DoorHere key="door" page={page} fixed={revealed} onPage={next => {
      setPage(next)
      if (next) { setCode(true); setPreview(false); setKept(next); setBroken(false) }
    }} gift={revealed ? { name: 'my-first-door.html', mine: true, quiet: true } : undefined} />
  )
  if (reward) {
    return (
      <>
        <DoorHere key="door" page={page} fixed onPage={setPage} gift={{ name: 'my-door.html', mine: true }} />
        {reward}
      </>
    )
  }
  if (!place.ai) return <PickAi onPick={ai => move({ ai, step: 0 })} />
  if (place.step < 2) {
    const sent = place.step === 1
    const retry = sent && !broken && !code && !preview
    const switchAi = () => { setCode(false); setPreview(false); setPage(null); setKept(null); move({ ai: null, step: 0 }) }
    // One tree for both: the door somebody has just opened stays the same frame, and open, while they say what is in it.
    return (
      <>
        {retry ? <RetryLine onSwitch={switchAi} /> : !open && !preview && <Say>{broken ? 'Ask it to fix the door.' : code ? (page ? 'There it is, your door. Tap it!' : 'Your door will open here.') : 'Ask your AI to build a secret door.'}</Say>}
        {!open && !preview && (broken
          ? <GiveLine line={DOOR_BROKEN_LINE} ai={place.ai} sameTalk="built your door" code={kept} />
          : !code && <GiveLine line={DOOR_LINE} ai={place.ai} sent={sent} onOpened={() => move({ ...place, step: 1 })} />)}
        {firstDoor}
        {!open && !page && !preview && !code && <ReplyChoice onCode={() => setCode(true)} onPreview={() => setPreview(true)} />}
        {open ? (
          <form className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); if (thing.trim()) { ding(); move({ ai: place.ai, step: 2 }) } }}>
            <Say>What did you find?</Say>
            <KitTextField autoFocus size="large" data-play-thing label="Behind my door is" autoComplete="off" maxLength={40} value={thing}
              onChange={(event: { target: { value: string } }) => setThing(event.target.value)} />
            <KitButton type="submit" variant="primary" data-play-found disabled={!thing.trim()} className="min-h-[46px] w-full">That is what I found</KitButton>
            <button type="button" data-play-look-again className="min-h-[32px] self-start text-[12.5px] underline" onClick={() => setOpen(false)}>wait, let me look again</button>
          </form>
        ) : page || preview ? (
          <>
            <p className="text-[13px] font-bold">{code ? '' : 'Tap the door in the preview. '}Does it open, with something behind it?</p>
            <div className="grid grid-cols-2 gap-2">
              <KitButton data-play-opened variant="primary" className="min-h-[46px] w-full" onClick={() => setOpen(true)}>Yes!</KitButton>
              <KitButton data-play-broken className="min-h-[46px] w-full" onClick={() => { setBroken(true); setPreview(false); setPage(null) }}>No</KitButton>
            </div>
          </>
        ) : null}
        {!open && (
          <div className="flex flex-wrap gap-x-4 text-[12.5px]">
            {broken && <button type="button" data-play-first-line className="min-h-[32px] underline" onClick={() => { setBroken(false); setPreview(false); setCode(false); setPage(null); setKept(null) }}>Start again</button>}
            {!broken && !page && (code || preview) && <button type="button" data-play-retry className="min-h-[32px] underline" onClick={() => { setCode(false); setPreview(false) }}>back to the line</button>}
            {!retry && <button type="button" data-play-back className="min-h-[32px] underline" onClick={switchAi}>another AI</button>}
          </div>
        )}
      </>
    )
  }
  const showChanged = (next: string | null) => { setPage(next); if (next) setKept(next) }
  const wishes = doorWishes(thing)
  const picked = wishes.find(item => item.id === wish)
  const lost = (
    // Without an account a closed tab is a lost conversation: the way back is a new door.
    <button type="button" data-play-lost className="min-h-[32px] self-start text-[12.5px] underline" onClick={() => { setOpen(false); setCode(false); setPreview(false); setPage(null); setKept(null); setThing(''); setWish(null); move({ ai: place.ai, step: 0 }) }}>I lost that conversation</button>
  )
  // The changed door is here: only the door and the way on, so the last button is not below the edge (Wizard, 27 Dec).
  if (picked && page) {
    return (
      <>
        <Say>There it is again, and changed. Tap it!</Say>
        <DoorHere key="door" page={page} onPage={showChanged} />
        <KitButton data-play-done variant="primary" className="min-h-[46px] w-full" onClick={onWin}>I saw it change</KitButton>
        {lost}
      </>
    )
  }
  return (
    <>
      {!picked && firstDoor}
      <Say>{thing.trim() ? `Behind your door: ${thing.trim()}. ` : 'Your door. '}Now have it changed. What do you want there?</Say>
      <div className="grid grid-cols-1 gap-2">
        {wishes.map(item => (
          <KitButton key={item.id} data-play-wish={item.id} aria-pressed={wish === item.id} variant={wish === item.id ? 'primary' : 'plain'} className="min-h-[44px] w-full" onClick={() => { setWish(item.id); setPage(null) }}>{item.label}</KitButton>
        ))}
      </div>
      {picked && <GiveLine line={picked.line} ai={place.ai} sameTalk="built your door" code={kept} />}
      {picked && code && <DoorHere page={page} onPage={showChanged} />}
      {picked && !code && <KitButton data-play-only-code className="min-h-[44px] w-full" onClick={() => setCode(true)}>Paste the new reply</KitButton>}
      {picked && <KitButton data-play-done className="min-h-[46px] w-full" onClick={onWin}>I saw it change</KitButton>}
      {lost}
    </>
  )
}

/** Builder's first step: what and for whom are the visitor's, the building is the agent's. */
function BuildApp({ onWin, reward, waiting }: { onWin: (order: AppOrder) => void; reward: ReactNode; waiting: ReturnType<typeof readWaitingApp> }) {
  const [place, setPlace] = useState(() => waiting?.place ?? readPlayPlace('firstapp', 2))
  const [order, setOrder] = useState(() => waiting?.order ?? readAppOrder(reward ? 'won' : 'draft'))
  const [who, setWho] = useState(order.who)
  const [code, setCode] = useState(false)
  const [preview, setPreview] = useState(false)
  const [page, setPage] = useState<string | null>(null)
  /** The app's code last seen here, for the line that has it mended; only as long as this page is open. */
  const [kept, setKept] = useState<string | null>(null)
  const broken = place.fix === true
  const move = (next: typeof place) => { setPlace(next); writePlayPlace('firstapp', next, order) }
  const keepOrder = (next: typeof order) => { setOrder(next); writeAppOrder(next) }
  const fresh = () => { setCode(false); setPreview(false); setPage(null); setKept(null) }
  if (reward) {
    const gift = { name: keptName(order.app ?? '', order.who), mine: appIsForMe(order.who) }
    return (
      <>
        <DoorHere key="app" page={page} fixed onPage={setPage} title="The app your agent built" gift={gift} />
        {reward}
      </>
    )
  }
  if (place.step === 0 || !order.app) {
    const app = FIRST_APPS.find(item => item.id === order.app)
    return (
      <>
        <Say>You are the boss now. What do you want to have built?</Say>
        <div className="grid grid-cols-1 gap-2">
          {FIRST_APPS.map(item => (
            <KitButton key={item.id} data-play-app={item.id} aria-pressed={order.app === item.id} variant={order.app === item.id ? 'primary' : 'plain'} className="min-h-[50px] w-full" onClick={() => keepOrder({ ...order, app: item.id })}>
              {item.label}
              <span className="block text-[12px] font-normal normal-case tracking-normal">{item.hint}</span>
            </KitButton>
          ))}
        </div>
        {app && (
          <form className="flex flex-col gap-2" onSubmit={event => { event.preventDefault(); if (!appWho(who)) return; ding(); keepOrder({ app: app.id, who: appWho(who) }); fresh(); move({ ai: place.ai, step: 1 }) }}>
            <KitTextField size="large" data-play-who label="Who is it for?" hint="A friend, a cat, a tired pirate. It will look like it." autoComplete="off" maxLength={APP_WHO_MAX} value={who}
              onChange={(event: { target: { value: string } }) => setWho(event.target.value)} />
            <KitButton type="submit" variant="primary" data-play-order disabled={!appWho(who)} className="min-h-[46px] w-full">Write the order</KitButton>
          </form>
        )}
      </>
    )
  }
  if (!place.ai) return <PickAi onPick={ai => move({ ...place, ai })} />
  const again = () => { fresh(); move({ ai: place.ai, step: 0 }) }
  const retry = place.step === 2 && !broken && !code && !preview
  const switchAi = () => { fresh(); move({ ai: null, step: 1 }) }
  return (
    <>
      {retry ? <RetryLine onSwitch={switchAi} /> : !preview && <Say>{page ? `There it is, made for ${appIsForMe(order.who) ? 'you' : order.who}. Tap it!` : broken ? 'Ask it to fix the app.' : code ? 'Your app will open here.' : 'Give your builder this order.'}</Say>}
      {!page && !preview && (broken
        ? <GiveLine line={APP_BROKEN_LINE} ai={place.ai} sameTalk="built your app" code={kept} />
        : !code && <GiveLine line={appLine(order.app, order.who)} ai={place.ai} sent={place.step === 2}
          onCopy={() => writePlayPlace('firstapp', { ...place, step: 2 }, order)} onOpened={() => move({ ...place, step: 2 })} />)}
      {code && <DoorHere key="app" title="The app your agent built" page={page} onPage={next => { setPage(next); if (next) { setKept(next); if (broken) move({ ai: place.ai, step: 2 }) } }} />}
      {!code && !preview && <ReplyChoice onCode={() => setCode(true)} onPreview={() => setPreview(true)} />}
      {(page || preview) && (
        <>
          <p className="text-[13px] font-bold">Play a round, then tell us how it went.</p>
          <div className="grid grid-cols-2 gap-2">
            <KitButton data-play-works className="min-h-[46px] w-full whitespace-normal" onClick={() => onWin(order)}>I played it</KitButton>
            <KitButton data-play-broken className="min-h-[46px] w-full whitespace-normal" onClick={() => { setPreview(false); setPage(null); move({ ai: place.ai, step: place.step, fix: true }) }}>It did not work</KitButton>
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {broken && <button type="button" data-play-first-line className="min-h-[32px] text-[12.5px] underline" onClick={() => { fresh(); move({ ai: place.ai, step: 1 }) }}>Start again</button>}
        {!broken && !page && (code || preview) && <button type="button" data-play-retry className="min-h-[32px] text-[12.5px] underline" onClick={fresh}>back to the order</button>}
        <button type="button" data-play-other-order className="min-h-[32px] text-[12.5px] underline" onClick={again}>another order</button>
        {!retry && <button type="button" data-play-back className="min-h-[32px] text-[12.5px] underline" onClick={switchAi}>another AI</button>}
      </div>
    </>
  )
}

/** The download is made locally. Reopening it from disk cannot apply the server's headers. */
function KeepIt({ page, gift: { name, mine, quiet }, compact }: { page: string; gift: Gift; compact?: boolean }) {
  const [saved, setSaved] = useState(false)
  const where = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (saved) where.current?.scrollIntoView({ block: 'nearest' }) }, [saved])
  const keep = () => {
    const url = URL.createObjectURL(new Blob([keptPage(page, name.replace(/\.html$/, '').replace(/-/g, ' '))], { type: 'text/html' }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30_000)
    ding()
    setSaved(true)
  }
  if (compact) return (
    <div className="flex flex-col gap-1">
      <KitButton variant="primary" data-play-keep className="min-h-[54px] w-full" onClick={keep}>
        {saved ? 'Save again' : 'Keep it'}
        <span role="status" data-play-kept={saved || undefined} className="block text-[12px] normal-case tracking-normal">
          {saved ? 'See Downloads' : name}
        </span>
      </KitButton>
      <span className="min-h-[36px] text-center text-[12px]">{saved ? 'Look for the file in Downloads.' : 'Save this version before you replay, reload or leave.'}</span>
    </div>
  )
  if (quiet) return (
    <div className="flex items-center gap-2 text-[12.5px]">
      <button type="button" data-play-keep title={name} onClick={keep} className="min-h-[36px] shrink-0 underline">{saved ? 'Save again' : 'Keep it'}</button>
      {saved && <span role="status" data-play-kept>Check downloads for {name}.</span>}
    </div>
  )
  return (
    <>
      <KitButton variant="primary" data-play-keep className="min-h-[48px] w-full" onClick={keep}>
        {saved ? 'Save again' : 'Keep it'}
        <span className="block whitespace-normal break-all text-[12px] font-normal normal-case tracking-normal">{name}</span>
      </KitButton>
      {saved && <p ref={where} role="status" data-play-kept className="text-[12.5px]">
        {mine ? 'Check your downloads. Open the file in a browser on a computer or an Android phone.'
          : 'Find the file in Downloads. Attach it in a chat that accepts files. Tell them to open it in a browser on a computer.'}
      </p>}
    </>
  )
}

type RaceProps = { reward: ReactNode; onWin: (prize: RacePrize) => void }

/** A silent scene made on this device. The take only starts when the director asks. */
function DirectFilm({ reward, onWin }: RaceProps) {
  const [world, setWorld] = useState<FilmWorld>('ice')
  const [rescue, setRescue] = useState<FilmRescue>('ship')
  const [take, setTake] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [finished, setFinished] = useState(false)
  const finish = useRef(onWin)
  useEffect(() => { finish.current = onWin }, [onWin])
  useEffect(() => {
    if (!take || !loaded) return
    const timer = setTimeout(() => {
      setFinished(true)
      if (take === 1) finish.current({
        page: signalFile(world, rescue), name: `homeward-${world}-${rescue}.html`, art: signalFilm(world, rescue, false),
        caption: `Homeward · ${rescue === 'ship' ? 'Saucer' : 'Sky whale'}`,
      })
    }, FILM_SECONDS * 1000)
    return () => clearTimeout(timer)
  }, [take, loaded, world, rescue])
  const show = (next: number) => { setLoaded(false); setFinished(false); setTake(next) }
  if (reward && !take) return <>{reward}</>
  const svg = signalFilm(world, rescue, take > 0)
  const caption = `A robot signals a ${rescue === 'ship' ? 'flying saucer' : 'sky whale'} over ${world === 'ice' ? 'ice peaks' : 'red dunes'}.`
  return (
    <>
      {!take && <Say>A robot is stranded. Give Tyler two directions for a seven-second rescue film.</Say>}
      {/* A static or animated SVG generated entirely from the two fixed choices. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={take} data-film-shot={take} className="block w-full rounded-lg" width={512} height={296}
        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}#take${take}`} alt={caption} onLoad={() => setLoaded(true)} />
      {take === 0 ? (
        <>
          <fieldset>
            <legend className="mb-1 text-[13px] font-bold">Where are we?</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['ice', 'sand'] as const).map(item => (
                <KitButton key={item} data-film-world={item} className="min-h-[46px] whitespace-normal" aria-pressed={world === item}
                  variant={world === item ? 'primary' : 'plain'} onClick={() => setWorld(item)}>{item === 'ice' ? 'Ice peaks' : 'Red dunes'}</KitButton>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1 text-[13px] font-bold">Who answers the signal?</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['ship', 'whale'] as const).map(item => (
                <KitButton key={item} data-film-rescue={item} className="min-h-[46px] whitespace-normal" aria-pressed={rescue === item}
                  variant={rescue === item ? 'primary' : 'plain'} onClick={() => setRescue(item)}>{item === 'ship' ? 'Saucer' : 'Sky whale'}</KitButton>
              ))}
            </div>
          </fieldset>
          <KitButton data-film-roll variant="primary" className="min-h-[48px] w-full" onClick={() => { ding(); show(1) }}>Roll camera</KitButton>
        </>
      ) : (
        <>
          <p role="status" className="text-[13px]">{finished ? 'Homeward · A film by you and Tyler' : 'Now playing · Homeward'}</p>
          {finished && <button type="button" className="min-h-[36px] underline" data-film-replay onClick={() => show(take + 1)}>Watch again</button>}
          {!reward && <button type="button" className="min-h-[36px] underline" data-film-edit onClick={() => show(0)}>Change the scene</button>}
          {reward}
        </>
      )}
    </>
  )
}

function MakePoster({ reward, onWin }: RaceProps) {
  const [title, setTitle] = useState('Moon Run')
  const [created, setCreated] = useState(false)
  const [night, setNight] = useState(true)
  const [picked, setPicked] = useState<PosterDetailId[]>([])
  const [triedPrint, setTriedPrint] = useState(false)
  if (reward && !created) return <>{reward}</>
  const name = title.trim()
  const count = Array.from(name).length
  const empty = count === 0
  const tooLong = count > RACE_TITLE_MAX
  const check = posterDetailFeedback(picked)
  const canPrint = count > 0 && !tooLong && check.ok
  const art = racePoster(name, night, {
    showDock: picked.includes('dock'),
    showTime: picked.includes('time'),
    extraStars: picked.includes('stars'),
    cheerBanner: picked.includes('banner'),
  })
  const toggleDetail = (id: PosterDetailId) => {
    setTriedPrint(false)
    setPicked(current => {
      if (current.includes(id)) return current.filter(item => item !== id)
      return current.length >= 2 ? [current[1], id] : [...current, id]
    })
  }
  return (
    <>
      {!reward && (
        <Say>
          You’re throwing a race on the moon. Name it, then have Creator — an agent who designs pictures and posts — make the invitation.
        </Say>
      )}
      {/* The same SVG goes into the file and the preview. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img data-race-art className="block w-full rounded-md" width={640} height={424}
        alt={`${name || 'Moon Run'} · ${picked.includes('dock') ? 'Meet at dock 7' : 'Meeting dock missing'} ${picked.includes('time') ? (night ? 'at 22:00' : 'at 05:00') : 'time missing'}.`}
        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(art)}`} />
      {reward || (
        <>
          <div className="grid grid-cols-2 gap-2">
            {(['Sunrise', 'Night'] as const).map(time => (
              <KitButton key={time} aria-pressed={night === (time === 'Night')} data-race-time={time}
                variant={night === (time === 'Night') ? 'primary' : 'plain'} className="min-h-[46px]"
                onClick={() => setNight(time === 'Night')}>{time}</KitButton>
            ))}
          </div>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-[13px] font-bold">Which two details must a guest find on the invitation?</legend>
            <div className="grid grid-cols-2 gap-2">
              {POSTER_DETAILS.map(item => {
                const on = picked.includes(item.id)
                return (
                  <KitButton
                    key={item.id}
                    data-race-detail={item.id}
                    aria-pressed={on}
                    variant={on ? 'primary' : 'plain'}
                    className="min-h-[50px] whitespace-normal"
                    onClick={() => toggleDetail(item.id)}
                  >
                    {item.label}
                    <span className="block text-[11px] font-normal normal-case tracking-normal">{item.hint}</span>
                  </KitButton>
                )
              })}
            </div>
            {(picked.length > 0 || triedPrint) && (
              <p role="status" data-race-detail-feedback className="text-[12.5px] font-bold leading-snug">
                {check.message}
              </p>
            )}
          </fieldset>
          <form className="flex flex-col gap-3" onSubmit={event => {
            event.preventDefault()
            if (!canPrint) { setTriedPrint(true); return }
            setCreated(true)
            onWin({ page: printArt(art), name: night ? 'moon-race-night.html' : 'moon-race-dawn.html', art, caption: name })
          }}>
            <KitTextField size="large" data-race-name autoComplete="off" value={title} aria-invalid={tooLong || empty}
              label={count >= RACE_TITLE_MAX - 6 ? `Name the race · ${count}/${RACE_TITLE_MAX}` : 'Name the race'}
              hint={
                tooLong
                  ? <span role="alert">Shorten the name to {RACE_TITLE_MAX} characters.</span>
                  : empty
                    ? <span role="alert" data-race-empty-hint>Type a name for your race to finish the poster.</span>
                    : undefined
              }
              onFocus={event => event.currentTarget.select()} onChange={(event: { target: { value: string } }) => setTitle(event.target.value)} />
            <KitButton type="submit" data-race-print disabled={!canPrint} variant="primary" className="w-full min-h-[48px]">Finish my poster</KitButton>
          </form>
        </>
      )}
    </>
  )
}

function CheckSlips({ reward, onWin, round }: RaceProps & { round: number }) {
  const [picked, setPicked] = useState<number[]>([])
  const [left, right] = picked
  const receipts = slipsFor(round)
  const corrected = auditedTotal(left, right, receipts)
  const sum = receipts.reduce((total, item) => total + item.coins, 0)
  if (reward && corrected === null) return <>{reward}</>
  return (
    <>
      {!reward && <Say>Sally scanned one moon race receipt twice. Tap the two slips for the same purchase.</Say>}
      <div className="grid grid-cols-2 gap-2">
        {receipts.map((slip, index) => (
          <button type="button" className="min-w-0 text-left disabled:cursor-default" key={index}
            data-slip={index} aria-pressed={picked.includes(index)} disabled={corrected !== null}
            onClick={() => {
              if (picked.length === 2 || !picked.length) setPicked([index])
              else if (index === left) setPicked([])
              else setPicked([left, index])
            }}>
            <span className={`block rounded-lg border border-dashed p-3 ${picked.includes(index) ? 'border-current ring-1 ring-current' : 'border-current opacity-80'}`}>
              <span className="flex items-center justify-between gap-1 font-mono text-[14px] font-bold">
                {slip.ref}<span aria-hidden>{picked.includes(index) ? '✓' : '·'}</span>
              </span>
              <span className={`mt-1 block text-[13px] ${index === right && corrected !== null ? 'line-through' : ''}`}>{slip.item} · {slip.coins}</span>
            </span>
          </button>
        ))}
      </div>
      <p data-audit-total className="text-center text-[18px] font-bold" aria-live="polite">
        {corrected !== null ? <><s>{sum}</s> → {corrected}</> : sum} coins
      </p>
      {reward || (corrected !== null ? (
        <>
          <Say>The numbers match. You caught the second copy of {receipts[left].ref}.</Say>
          <KitButton data-file-total className="w-full min-h-[48px]" variant="primary" onClick={() => onWin(marketPrint(corrected, racePrize('firstposter')?.caption))}>File {corrected} coins</KitButton>
        </>
      ) : (
        <Say>{picked.length === 2 ? 'Different receipt numbers. The price can match even when the purchases are different. Tap any slip to start a new pair.'
          : picked.length ? 'Find the other copy of ' + receipts[left].ref + '.' : 'A pair will change the total.'}</Say>
      ))}
    </>
  )
}

function NightMarket({ reward, onWin }: RaceProps) {
  const [picked, setPicked] = useState('')
  const [pitch, setPitch] = useState('')
  const stall = lampStalls.find(item => item.id === picked)
  const reply = answerFor(picked, pitch)
  const [offer, setOffer] = useState('')
  const lit = offer === 'trial'
  if (reward && !lit) return <>{reward}</>
  return (
    <>
      {!reward && <Say>{reply === 'miss' ? 'You have one solar lamp at the moon race. Who could use it?' : 'The tea seller asks what makes your lamp a good fit.'}</Say>}
      <svg viewBox="0 0 400 126" role="img" aria-label={lit ? 'The lamp lights up the tea stall.' : 'A row of dark stalls before the race.'}
        className="block w-full rounded-md" data-lamp={lit ? 'lit' : 'dark'}>
        <rect width="400" height="126" fill="#171833" />
        <path fill="#414076" d="M0 72L55 44 87 69 160 23 288 76 357 29 400 67V126H0Z" />
        <g fill="#f3edcf"><circle cx="23" cy="22" r="2"/><circle cx="83" cy="33" r="2"/><circle cx="186" cy="11" r="2"/><circle cx="366" cy="14" r="2"/></g>
        <circle cx="46" cy="20" r="15" fill="#b5acfc"/>
        <path d="M0 107Q120 91 200 101T400 91V126H0Z" fill="#101127"/>
        {lit ? <g>
          <path d="M116 37h168v79H116Z" fill="#ac4527"/>
          <path d="M113 40h174l-22-20H135Z" fill="#f07847"/>
          <path d="M106 42h188v10H106Z" fill="#c94c55"/>
          <path d="M200 48 110 112H290Z" fill="#ffdb6c" opacity=".62"/>
          <path d="M200 47v12" stroke="#18162d" strokeWidth="3" />
          <circle cx="200" cy="63" r="8" fill="#fffecc" />
          <g fill="#fff1be"><path d="M143 74h21q0 17-11 17t-10-17m20 1q14 0 0 10Z"/>
            <text x="218" y="88" fontSize="22" fontWeight="bold" fontFamily="sans-serif">TEA</text></g>
          <rect x="106" y="91" width="188" height="10" rx="3" fill="#ffac50" />
        </g> : [28, 155, 282].map((x, index) => (
          <g transform={`translate(${x} 39)`} key={x}>
            <rect y="16" width="90" height="57" fill="#252444"/>
            <path d="M-5 18h100L80 1H10Z" fill={['#58a1c9', '#f07847', '#8872d2'][index]}/>
            <rect x="-5" y="16" width="100" height="6" fill="#4a456f"/>
            <text x="45" y="47" fill="#a298c9" fontSize="16" fontWeight="bold" fontFamily="sans-serif" textAnchor="middle">{['ICE','TEA','TRACK'][index]}</text>
            <rect x="-4" y="52" width="98" height="7" fill="#625475"/>
          </g>
        ))}
      </svg>
      {reward || (
        <div className="flex flex-col gap-2">
          {reply === 'miss' ? (
            <>
              {lampStalls.map(item => (
                <KitButton key={item.id} data-stall={item.id} aria-pressed={picked === item.id} className="min-h-[62px] w-full whitespace-normal"
                  onClick={() => setPicked(item.id)}>
                  {item.shop}
                  <span className="block text-[13px] normal-case tracking-normal">{item.request}</span>
                </KitButton>
              ))}
              {stall && <Say>{stall.why}</Say>}
            </>
          ) : (
            <>
              {reply === 'yes' ? (
                <>
                  <Say>“My stall is in the shade. How can I tell if this will work here?”</Say>
                  <KitButton data-offer="promise" className="min-h-[54px] w-full whitespace-normal" onClick={() => setOffer('promise')}>Promise all-night light</KitButton>
                  <KitButton data-offer="trial" className="min-h-[54px] w-full whitespace-normal" onClick={() => { setOffer('trial'); onWin(marketPrint(undefined, racePrize('firstposter')?.caption)) }}>Try it on the roof until closing</KitButton>
                  {offer === 'promise' && <Say>“Have you tried that here? I want to see it work first.”</Say>}
                </>
              ) : (
                <>
                  <Say>“We pack up in the dark. No outlets.”</Say>
                  <KitButton data-pitch="color" className="min-h-[56px] w-full whitespace-normal" onClick={() => setPitch('color')}>Pick a color to match your sign</KitButton>
                  <KitButton data-pitch="power" className="min-h-[56px] w-full whitespace-normal" onClick={() => setPitch('power')}>Charge by day, light at dusk</KitButton>
                  {pitch === 'color' && <Say>“But how will I power it?”</Say>}
                </>
              )}
              <button type="button" className="min-h-[40px] underline" data-market-back onClick={() => { setPitch(''); setPicked(''); setOffer('') }}>Visit another stall</button>
            </>
          )}
        </div>
      )}
    </>
  )
}

const STEP_LABELS: Record<string, string> = {
  firstposter: 'A poster for a moon race',
  firstaudit: 'A mystery in four receipts',
  firstmatch: 'A sale at the night market',
  firstapp: 'An app for a friend',
  firstfilm: 'A seven-second rescue film',
}

const WON: Record<AcademyPlayId, { head: string; text: string }> = {
  firstposter: { head: 'Your poster is ready.', text: 'Your invitation shows the race time and meeting place.' },
  firstaudit: { head: 'Sally counted it once.', text: 'Matching receipt numbers caught a duplicate that the price alone could not.' },
  firstmatch: { head: '“I’ll take it!”', text: 'At closing time the stall lit up. You answered a doubt by offering a trial.' },
  firstfilm: { head: 'Your film is ready.', text: 'You chose the setting and cast. Try changing just one to see what it does to the story.' },
  agent101: { head: 'All four are in.', text: 'This one was a toy. But spirit, body, keys, home: every real agent is made of these four. Now wake up a real one.' },
  spirit: { head: 'It is awake.', text: 'You gave an order and it was carried out to the last letter. That is all there is to talking to an agent.' },
  body: { head: 'You just built something.', text: 'You asked for a door, tried it and changed it.' },
  firstapp: { head: 'Your first app.', text: 'You said what it is and who it is for, and an agent built it. That is how a Builder works.' },
}

/** It got the word wrong, was told, and got it right. */
const MENDED = { head: 'It is awake.', text: 'It made a mistake, you told it, and it put it right. That is all there is to talking to an agent.' }

/** It answered, but not right: true, and worth knowing. */
const NEARLY = { head: 'It is awake, and it makes mistakes.', text: 'It answered you, but the word never came out right. So always look at what an agent gives you, and tell it when it is wrong.' }

/** Only the checklist survives a page reload. A past win must never promise a missing prize. */
const AFTER_RELOAD: Record<RaceGame, string> = {
  firstposter: 'You can design another poster.',
  firstfilm: 'You can direct another film.',
  firstaudit: 'You can check new receipts.',
  firstmatch: 'You can visit the market again.',
}

const TICKED = { head: 'This one is done.', text: 'It is ticked off in your Academy. You can still play it.' }

export interface AcademyPlayProps {
  skillId: AcademyPlayId
  trainee: AcademyTraineeView
  /** What the lesson is worth. */
  xp: number
  done: boolean
  onDone: () => void
  /** What comes after this one, and how to get there. */
  next: { title: string; open: () => void; website?: boolean } | null
  /** After the third: the agents a visitor can go on to build. */
  paths: ReadonlyArray<{ lane: string; name: string; what: string; skillId: string; open: () => void }>
  /** Local Oasis games count ("Games: 2 of 5" / "All five games done"), kept distinct from real-agent XP/levels. */
  gameProgress?: { done: number; total: number }
  /** Local Oasis finale: opens the Summon window after all five practice games are complete. */
  onSummon?: () => void
}

export function AcademyPlay({ skillId, trainee, xp, done, onDone, next, paths, gameProgress, onSummon }: AcademyPlayProps) {
  const [waiting] = useState(() => skillId === 'firstapp' ? readWaitingApp() : null)
  const [won, setWon] = useState(done && !waiting)
  const [levelBefore, setLevelBefore] = useState(trainee.level.name)
  const [fresh, setFresh] = useState(false)
  const [end, setEnd] = useState(() => readPlayEnd(skillId))
  // Replay resets local state. Winning keeps the running frame, including the open door or the score.
  const [round, setRound] = useState(0)
  const levelUp = fresh && trainee.level.name !== levelBefore

  const win = (how: AcademyPlayEnd = 'won', order?: AppOrder) => {
    setEnd(how)
    writePlayEnd(skillId, how, order)
    setLevelBefore(trainee.level.name)
    setFresh(!done)
    setWon(true)
    ding()
    if (!done) onDone()
  }

  const replay = () => {
    setFresh(false)
    if (skillId !== 'firstapp') writePlayPlace(skillId, { ai: null, step: 0 })
    setRound(value => value + 1)
    setWon(false)
  }
  const game = RACE_GAMES.find(id => id === skillId)
  const [prize, setPrize] = useState(() => done ? racePrize(skillId) : undefined)
  const [fromShelf, setFromShelf] = useState(!!prize)
  const finish = (result: RacePrize) => {
    if (!game) return
    putRacePrize(game, result)
    setPrize(result)
    setFromShelf(false)
    win()
  }
  const nextGame = game && paths.find(path => path.skillId !== game && RACE_GAMES.includes(path.skillId as RaceGame))
  const goal = trainee.level.next
  const said = game && end === 'won' && !prize
    ? { head: 'Your progress is saved.', text: `The last prize is no longer on this page. ${AFTER_RELOAD[game]}` }
    : end === 'won' ? WON[skillId] : end === 'mended' ? MENDED : end === 'nearly' ? NEARLY : TICKED
  const reward = won && (
    <>
      {game && prize && (
        <>
          {fromShelf && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="block w-full rounded-md" data-prize-image alt={prize.caption} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(prize.art)}`} />
          )}
          {typeof window !== 'undefined' && window.navigator && canKeepFile(window.navigator) && (
            <KeepIt key={round} compact page={prize.page} gift={{ name: prize.name, mine: true }} />
          )}
        </>
      )}
      {(skillId === 'agent101' || skillId === 'spirit') && <AgentFigure parts={['spirit', 'body', 'keys', 'home']} />}
      <div role="status">
        <p className="text-[21px] font-bold leading-tight">{said.head}</p>
        <Say>{said.text}</Say>
      </div>
      {gameProgress ? (
        <KitProgress
          label={gameProgress.done >= gameProgress.total ? 'All five games done' : `Games: ${gameProgress.done} of ${gameProgress.total}`}
          value={gameProgress.done}
          max={Math.max(1, gameProgress.total)}
          format={() => ''}
          accent="#f0b429"
        />
      ) : (
        <KitProgress label={levelUp ? `Level up: ${trainee.level.name}` : `Level: ${trainee.level.name}`} value={trainee.xp.score} max={goal ? goal.xp : trainee.xp.score || 1}
          format={() => `${fresh ? `+${xp} XP · ` : ''}${trainee.xp.score}${goal ? ` of ${goal.xp} to ${goal.name}` : ' XP'}`} accent="#f0b429" />
      )}
      {skillId === 'body' ? (
        <>
          <p className="text-[15px] font-bold">What do you want to make next?</p>
          <div className="grid grid-cols-1 gap-2">
            {[...paths].sort((a, b) => Number(b.lane === 'builder') - Number(a.lane === 'builder')).map(path => (
              <KitButton key={path.lane} data-play-path={path.lane} title={path.what} className="min-h-[52px] w-full" onClick={path.open}>
                {STEP_LABELS[path.skillId] ?? AGENT_IN_SHORT[path.lane] ?? path.what}
                <span className="block text-[12px] font-normal normal-case tracking-normal">{path.name}</span>
              </KitButton>
            ))}
          </div>
        </>
      ) : skillId === 'firstapp' ? (
        <>
          <KitButton data-play-another className="min-h-[48px] w-full" onClick={replay}>Build another one</KitButton>
          {next && (
            <KitButton data-play-onward className="min-h-[48px] w-full" onClick={next.open}>
              Next: {next.title}
              {next.website && <span className="block text-[12px] font-normal normal-case tracking-normal">takes longer, and needs an account</span>}
            </KitButton>
          )}
        </>
      ) : game ? (
        <>
          {nextGame ? (
            <KitButton variant="primary" data-play-next-game className="min-h-[54px] w-full whitespace-normal" onClick={nextGame.open}>
              Next game
              <span className="block text-[12px] normal-case tracking-normal">{STEP_LABELS[nextGame.skillId]}</span>
            </KitButton>
          ) : next ? (
            <KitButton variant="primary" data-play-onward className="min-h-[54px] w-full whitespace-normal" onClick={next.open}>
              <span className="block text-[12px] normal-case tracking-normal">Next skill</span>
              {next.title}
            </KitButton>
          ) : onSummon && (
            <KitButton autoFocus variant="primary" data-play-summon className="min-h-[56px] w-full whitespace-normal" onClick={onSummon}>
              Summon your first real agent
            </KitButton>
          )}
          <button type="button" data-play-again className="min-h-[44px] text-[13px] underline" onClick={replay}>
            {game === 'firstaudit' ? 'Check new receipts' : game === 'firstfilm' ? 'Direct another film' : game === 'firstposter' ? 'Design another' : 'Try the sale again'}
          </button>
        </>
      ) : next ? (
        <KitButton autoFocus variant="primary" data-play-onward className="min-h-[48px] w-full" onClick={next.open}>Next: {next.title}</KitButton>
      ) : onSummon && (
        <KitButton autoFocus variant="primary" data-play-summon className="min-h-[56px] w-full whitespace-normal" onClick={onSummon}>
          Summon your first real agent
        </KitButton>
      )}
      {!game && skillId !== 'firstapp' && <button type="button" data-play-again className="min-h-[32px] self-start text-[12.5px] underline" onClick={replay}>
        {end ? 'play it again' : 'play it'}
      </button>}
    </>
  )
  return (
    <div data-academy-play={skillId} data-play-won={won || undefined} className="flex flex-col gap-3">
      {game && round > 0 && !won && <p className="text-[13px]">Just for fun · No extra XP</p>}
      {skillId === 'body' ? <BuildDoor key={round} reward={reward} onWin={() => win()} />
        : skillId === 'firstposter' ? <MakePoster key={round} reward={reward} onWin={finish} />
        : skillId === 'firstaudit' ? <CheckSlips key={round} round={round} reward={reward} onWin={finish} />
        : skillId === 'firstmatch' ? <NightMarket key={round} reward={reward} onWin={finish} />
        : skillId === 'firstfilm' ? <DirectFilm key={round} reward={reward} onWin={finish} />
        : skillId === 'firstapp' ? <BuildApp key={round} reward={reward} waiting={round === 0 ? waiting : null} onWin={order => win('won', order)} />
        : reward || (skillId === 'agent101' ? <BuildAgent onWin={() => win()} /> : <WakeAgent onWin={win} />)}
    </div>
  )
}
