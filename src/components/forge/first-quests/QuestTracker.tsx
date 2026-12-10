'use client'

// ░▒▓ FIRST QUESTS — the tracker (Hipster; spec: 7c_oasis docs/missions/onboarding.md, "First quests") ▓▒░
// One quest at a time in a corner: its title, one hint line with the keys drawn as keys, "skip" and a smaller "skip
// all". When a quest is done it shows a tick and "Done!" with a soft sound for a moment, then the next one. After the
// last, a small card: "You are in." with the Academy and Settings > Controls. Never a modal: nothing here takes the
// keyboard or the mouse (only its own small buttons are clickable, and they never keep the focus). Top right on a
// desktop, under the old quest button's place; top centre and slim on a phone. The chain is Battlemage's
// (lib/first-quests/state.ts); this only draws it. The words: lib/first-quests/copy.ts.

import { useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { SettingsContext } from '@/components/scene-lib'
import { isFreeMouseMode } from '@/lib/camera-modes'
import { GameKeycap } from '@/components/forge/GameKeycap'
import { useIsMobileOasis } from '@/components/forge/MobileOasisControls'
import { OPEN_CONFIG_EVENT } from '@/components/game-menu/GameMenu'
import { requestConfigTab } from '@/components/forge/config/config-tab-request'
import { openAcademyMap } from '@/components/village/academy-store'
import { keyShort } from '@/lib/controls/keybindings'
import { useControlCodes } from '@/lib/controls/use-keybindings'
import { useAudioManager } from '@/lib/audio-manager'
import { useOasisStore } from '@/store/oasisStore'
import { getAgentsListState, subscribeAgentsListState } from '@/lib/village/agents-list-state'
import { CLOSING, TRACKER_WORDS, questCopy, type HintPart } from '@/lib/first-quests/copy'
import {
  chooseWelcome,
  closeFirstQuests,
  getFirstQuests,
  skipAllQuests,
  skipQuest,
  subscribeFirstQuests,
  welcomeConnectionsApply,
  type QuestId,
} from '@/lib/first-quests/state'
import { WELCOME } from '@/lib/first-quests/welcome'
import { connectionsHandedOff, subscribeConnections } from '@/lib/welcome/connections-store'

const GOLD = '#f5c96a'
const CYAN = '#3ef3e0'
/** How long a finished quest shows its tick before the next one. */
const DONE_MS = 1600

/** A button that never keeps the focus, so Space / Enter go on walking and casting in the world. */
function QuietButton({ onClick, className, children, ...data }: { onClick: () => void; className: string; children: ReactNode; [attr: `data-${string}`]: string | undefined }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      onMouseDown={event => event.preventDefault()}
      onClick={event => { event.stopPropagation(); onClick(); (event.currentTarget as HTMLButtonElement).blur() }}
      className={`pointer-events-auto ${className}`}
      {...data}
    >
      {children}
    </button>
  )
}

function Hint({ parts, codes, touch }: { parts: HintPart[]; codes: Record<string, string>; touch: boolean }) {
  return (
    <span className="leading-[1.65]">
      {parts.map((part, i) => {
        if (typeof part === 'string') return <span key={i}>{part}</span>
        if ('code' in part) return <code key={i} className="pointer-events-auto select-text break-all rounded bg-white/10 px-1 py-[1px] font-mono text-[10.5px] text-amber-100">{part.code}</code>
        if ('control' in part) return <span key={i} className="mx-[1px] inline-block align-middle"><GameKeycap accent={GOLD}>{keyShort(codes[part.control] ?? '')}</GameKeycap></span>
        return <span key={i} className="mx-[1px] inline-block align-middle"><GameKeycap accent={CYAN}>{touch ? 'tap' : part.mouse === 'drag' ? 'drag' : part.mouse === 'right' ? 'right button' : 'click'}</GameKeycap></span>
      })}
    </span>
  )
}

/** The quests whose finish was already announced (its voice line) on this page. */
const ANNOUNCED = new Set<QuestId>()

export function QuestTracker() {
  const state = useSyncExternalStore(subscribeFirstQuests, getFirstQuests, getFirstQuests)
  const codes = useControlCodes() as Record<string, string>
  // Quest 6 words what is on screen: the Agents list open (an empty village opens it by itself) or closed.
  const agentsList = useSyncExternalStore(subscribeAgentsListState, getAgentsListState, getAgentsListState)
  const touch = useIsMobileOasis()
  // The free-mouse view (the default soon): the walking and casting quests say to hold the right button and point.
  const freeMouse = isFreeMouseMode(useContext(SettingsContext).settings.controlMode)
  // The quest just finished: shown with its tick for a moment before the next.
  const [justDone, setJustDone] = useState<QuestId | null>(null)
  const lastCurrent = useRef<QuestId | null>(state.current)
  // With no agent runtime on the machine, Citizens' signal carries the one line that installs one (quest 4's hint).
  const [install, setInstall] = useState<string | null>(null)
  // Codex's one-time download (~540 MB) on the first summon: Summoner's progress sentence, sent again every 10 s while
  // it runs and gone when ready (Citizens, 818bcef2), so the quest reads as going, not stuck.
  const [setupLine, setSetupLine] = useState<string | null>(null)
  useEffect(() => {
    const onSignal = (event: Event) => {
      const detail = (event as CustomEvent<{ runtime?: unknown; install?: unknown; setup?: unknown }>).detail
      if (!detail || !('runtime' in detail)) return
      setInstall(detail.runtime === null && typeof detail.install === 'string' ? detail.install.slice(0, 200) : null)
      setSetupLine(typeof detail.setup === 'string' && detail.setup ? detail.setup.slice(0, 240) : null)
    }
    window.addEventListener('oasis:quest-signal', onSignal)
    return () => window.removeEventListener('oasis:quest-signal', onSignal)
  }, [])

  useEffect(() => {
    const before = lastCurrent.current
    lastCurrent.current = state.current
    if (!before || before === state.current || !state.done.includes(before)) return // skipped or unchanged: no tick
    setJustDone(before)
    // Once per quest on this page, whatever moves the tracker again (the owner's install film, 4 Dec 05:49 to 06:09:
    // "Objective Achieved" three times for two quests, "what do you mean Objective Achieved").
    if (ANNOUNCED.has(before)) return
    ANNOUNCED.add(before)
    try { useAudioManager.getState().play('objectiveAchieved') } catch { /* a sound never breaks a quest */ }
  }, [state.current, state.done])

  // The tick's own timer, keyed on the quest it shows: any other state change in those 1.6 s (the next quest's hits,
  // the XP booking) used to re-run the effect above, clear its timer and leave "Done!" up for good (Battlemage, 30 Nov).
  useEffect(() => {
    if (!justDone) return
    const timer = window.setTimeout(() => setJustDone(null), DONE_MS)
    return () => window.clearTimeout(timer)
  }, [justDone])

  // Quest 4, change your body: the signal is ours. Watch the worn body while that quest is current; a different one
  // ticks it. The first seconds after the page opens are ignored (the saved body arrives from the server then).
  const body = useOasisStore(s => s.avatar3dUrl)
  const bodyAtStart = useRef<{ quest: QuestId | null; url: string | null }>({ quest: null, url: null })
  const mountedAt = useRef(Date.now())
  useEffect(() => {
    if (state.current !== 'change-body') { bodyAtStart.current = { quest: state.current, url: body }; return }
    if (bodyAtStart.current.quest !== 'change-body' || Date.now() - mountedAt.current < 5000) { bodyAtStart.current = { quest: 'change-body', url: body }; return }
    if (body && body !== bodyAtStart.current.url) window.dispatchEvent(new CustomEvent('oasis:quest-signal', { detail: { quest: 'change-body' } }))
  }, [state.current, body])

  const handedOff = useSyncExternalStore(subscribeConnections, connectionsHandedOff, () => true)
  const shown = justDone ?? state.current

  // Desktop: top right, left of the key hints column (Scene's DesktopKeyHints, ~140 px wide at the very edge; the
  // 30 Nov still had the tracker over it). Phone: top, in the space right of the button rail (~112 px), slim.
  const frame = 'pointer-events-none fixed z-[calc(var(--z-hud)_+_14)] select-none text-white'
    + ' right-[168px] top-3 w-[300px]'
    + ' max-[700px]:right-2 max-[700px]:left-[116px] max-[700px]:top-2 max-[700px]:w-auto'
  const card = 'rounded-lg border bg-black/72 px-3 py-2 shadow-[0_0_24px_rgba(0,0,0,0.5)] backdrop-blur-md max-[700px]:px-2 max-[700px]:py-1 max-[700px]:[&_*]:!leading-snug'

  // The first arrival, before any quest: three answers. Buttons never keep focus, so W still walks.
  if (state.welcoming && welcomeConnectionsApply() && !handedOff) return null

  if (state.welcoming) {
    return (
      <div className={frame} data-first-quests="welcome" role="status" aria-live="polite">
        <div className={card} style={{ borderColor: `${GOLD}55` }}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[9.5px] font-black uppercase tracking-[0.18em] max-[700px]:text-[8.5px] max-[700px]:tracking-[0.1em]" style={{ color: GOLD }}>{WELCOME.header}</span>
            <span className="flex items-center gap-2">
              <QuietButton onClick={() => chooseWelcome('random')} className="text-[10.5px] font-bold text-white/60 hover:text-white" data-first-quests-skip="">{TRACKER_WORDS.skip}</QuietButton>
              <QuietButton onClick={() => skipAllQuests()} className="text-[9.5px] text-white/40 hover:text-white/80" data-first-quests-skip-all="">{TRACKER_WORDS.skipAll}</QuietButton>
            </span>
          </div>
          <div className="mt-0.5 text-[13.5px] font-black leading-tight max-[700px]:text-[11.5px]">{WELCOME.title}</div>
          <div className="mt-1 text-[11.5px] text-white/82 max-[700px]:text-[10px]">{WELCOME.line}</div>
          <div className="mt-2 flex flex-col gap-1.5">
            {WELCOME.choices.map(choice => (
              <QuietButton key={choice.id} onClick={() => chooseWelcome(choice.id)} className="rounded-md border border-white/15 bg-white/5 px-2 py-1.5 text-left hover:border-white/35" data-welcome-choice={choice.id}>
                <div className="text-[12px] font-bold">{choice.label}</div>
                <div className="text-[10.5px] text-white/60">{choice.note}</div>
              </QuietButton>
            ))}
          </div>
        </div>
      </div>
    )
  }

  // After the last quest: the closing card, until one of its buttons.
  if (state.finished && !justDone) {
    const go = (then: () => void) => { closeFirstQuests(); then() }
    return (
      <div className={frame} data-first-quests="closing" role="status">
        <div className={card} style={{ borderColor: `${GOLD}66`, boxShadow: `0 0 28px ${GOLD}26` }}>
          <div className="text-[15px] font-black tracking-wide" style={{ color: GOLD }}>{CLOSING.title}</div>
          <div className="mt-0.5 text-[11.5px] text-white/80">{CLOSING.body}</div>
          <div className="mt-2 flex flex-col gap-1.5">
            <QuietButton onClick={() => go(openAcademyMap)} className="rounded-md border border-white/15 bg-white/5 px-2 py-1.5 text-left hover:border-white/35" data-first-quests-next="academy">
              <div className="text-[12px] font-bold">{CLOSING.academy.label}</div>
              <div className="text-[10.5px] text-white/60">{CLOSING.academy.sub}</div>
            </QuietButton>
            <QuietButton onClick={() => go(() => { requestConfigTab('controls'); window.dispatchEvent(new CustomEvent(OPEN_CONFIG_EVENT)) })} className="rounded-md border border-white/15 bg-white/5 px-2 py-1.5 text-left hover:border-white/35" data-first-quests-next="controls">
              <div className="text-[12px] font-bold">{CLOSING.controls.label}</div>
              <div className="text-[10.5px] text-white/60">{CLOSING.controls.sub}</div>
            </QuietButton>
          </div>
          <div className="mt-1.5 text-right">
            <QuietButton onClick={() => closeFirstQuests()} className="text-[11px] font-bold text-white/70 underline-offset-2 hover:underline" data-first-quests-close="">{CLOSING.close}</QuietButton>
          </div>
        </div>
      </div>
    )
  }

  if (!state.active || !shown) return null
  const copy = questCopy(shown, state.runtime, touch, install, agentsList, state.elsewhere ? (state.home?.name || 'the world you started in') : null, freeMouse)
  const index = state.path.indexOf(shown)
  const total = state.path.length
  const done = justDone !== null

  return (
    <div className={frame} data-first-quests={shown} data-first-quests-done={done ? '1' : '0'} role="status" aria-live="polite">
      <div className={card} style={{ borderColor: done ? `${CYAN}88` : `${GOLD}55`, transition: 'border-color 200ms' }}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[9.5px] font-black uppercase tracking-[0.18em] max-[700px]:text-[8.5px] max-[700px]:tracking-[0.1em]" style={{ color: GOLD }}>{TRACKER_WORDS.header(index + 1, total)}</span>
          {!done && (
            <span className="flex items-center gap-2">
              <QuietButton onClick={() => skipQuest(shown)} className="text-[10.5px] font-bold text-white/60 hover:text-white" data-first-quests-skip="">{TRACKER_WORDS.skip}</QuietButton>
              <QuietButton onClick={() => skipAllQuests()} className="text-[9.5px] text-white/40 hover:text-white/80" data-first-quests-skip-all="">{TRACKER_WORDS.skipAll}</QuietButton>
            </span>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[13.5px] font-black leading-tight max-[700px]:text-[11.5px]">
          {done && <span aria-hidden className="text-[15px]" style={{ color: CYAN }}>✓</span>}
          <span style={done ? { color: CYAN } : undefined}>{done ? `${copy.title}: ${TRACKER_WORDS.done}` : copy.title}</span>
        </div>
        {!done && (
          <div className="mt-1 text-[11.5px] text-white/82 max-[700px]:text-[10px]">
            <Hint parts={copy.hint} codes={codes} touch={touch} />
            {shown === 'cast-dummy' && state.progress && (
              <div className="mt-0.5 text-[10.5px] font-bold" style={{ color: CYAN }}>{TRACKER_WORDS.hits(state.progress.n, state.progress.of)}</div>
            )}
            {shown === 'summon-agent' && setupLine && (
              <div className="mt-0.5 text-[10.5px] font-bold" style={{ color: CYAN }} data-first-quests-setup="">{setupLine}</div>
            )}
            {copy.note && <div className="mt-0.5 text-[10px] text-white/50">{copy.note}</div>}
          </div>
        )}
      </div>
    </div>
  )
}
