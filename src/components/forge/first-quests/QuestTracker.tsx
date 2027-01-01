'use client'

// ░▒▓ FIRST QUESTS — the tracker (Hipster; spec: 7c_oasis docs/missions/onboarding.md, "First quests") ▓▒░
// One quest at a time in a corner: its title, one hint line with the keys drawn as keys, "skip" and a smaller "skip
// all". When a quest is done it shows a tick and "Done!" with a soft sound for a moment, then the next one. After the
// last, a small card: "You did it!" with Choose a spell, Change your body and Free play. Never a modal: nothing here takes the
// keyboard or the mouse (only its own small buttons are clickable, and they never keep the focus). Top right on a
// desktop, under the old quest button's place; top centre and slim on a phone. The chain is Battlemage's
// (lib/first-quests/state.ts); this only draws it. The words: lib/first-quests/copy.ts.

import { KitChip, KitPanel, KitTileButton } from '@/components/ui-kit'
import { forgedPlateBgCss } from '@/components/ui-kit/theme-tokens'
import { keptWorld } from '@/lib/keep/keep-it'
import { useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { SettingsContext } from '@/components/scene-lib'
import { isFreeMouseMode } from '@/lib/camera-modes'
import { GameKeycap } from '@/components/forge/GameKeycap'
import { useIsMobileOasis } from '@/components/forge/MobileOasisControls'
import { openCharacter } from '@/components/village/character-store'
import { freePlay, getThreeSpells, restartThreeSpells } from '@/lib/three-spells'
import { controlCodes, keyShort } from '@/lib/controls/keybindings'
import { useControlCodes } from '@/lib/controls/use-keybindings'
import { preloadSound, preloadSoundUrl, useAudioManager } from '@/lib/audio-manager'
import { useWorldWalkable } from '@/lib/ui-kit/image-pool'
import { QUEST_STEP_SOUND_URL, QUEST_XP_STRIKE_SOUND_URL } from '@/lib/first-quests/audio'
import { useInputManager } from '@/lib/input-manager'
import { useOasisStore } from '@/store/oasisStore'
import { getAgentsListState, subscribeAgentsListState } from '@/lib/village/agents-list-state'
import { CLOSING, TRACKER_WORDS, questCopy, type HintPart } from '@/lib/first-quests/copy'
import { NewcomerMissionList } from './NewcomerMissionList'
import {
  chooseWelcome,
  closeFirstQuests,
  getFirstQuests,
  isWelcomeShoot,
  skipQuest,
  subscribeFirstQuests,
  welcomeConnectionsApply,
  type QuestId,
} from '@/lib/first-quests/state'
import { startFreePlay } from '@/lib/first-quests/free-play'
import { watchOutsidePress } from '@/lib/first-quests/outside-press'
import { WELCOME, welcomeChooserShows } from '@/lib/first-quests/welcome'
import { basicStepLabel, basicStepsFor, spotlitStep, stepKeyName, type BasicStep, type StepContext } from '@/lib/first-quests/basics'
import { connectionsHandedOff, subscribeConnections } from '@/lib/welcome/connections-store'

const GOLD = '#f5c96a'
const CYAN = '#3ef3e0'
const GREEN = '#4ade80'
/** How long a finished quest shows its tick before the next one. */
const DONE_MS = 1600
/** The light-ray pop on a step or a quest done (the owner, 13 Dec: half a second). */
const POP_MS = 500
/** A small step done: a coin jingle (Kenney RPG, CC0). The quest's own sound stays objectiveAchieved. */
/** XP a small step pays (xp.ts QUEST_STEP_COMPLETE), shown on the step's bar. */
const STEP_XP = 25

const TRACKER_CSS = `@keyframes oasisQuestRays{0%{transform:scale(.3) rotate(0deg);opacity:1}100%{transform:scale(1.9) rotate(30deg);opacity:0}}
@keyframes oasisQuestChip{0%{transform:scale(1)}35%{transform:scale(1.18)}100%{transform:scale(1)}}
@keyframes oasisQuestXpUp{0%{transform:translateY(4px);opacity:0}20%{opacity:1}100%{transform:translateY(-10px);opacity:0}}
@keyframes oasisJoystickRipple{0%{transform:scale(.85);opacity:.9}100%{transform:scale(1.55);opacity:0}}
@keyframes oasisButtonRipple{0%{transform:scale(1);opacity:.75}100%{transform:scale(1.35,1.6);opacity:0}}
@keyframes oasisChipWait{0%,100%{box-shadow:0 0 0 0 rgba(245,201,106,0)}50%{box-shadow:0 0 0 3px rgba(245,201,106,.45),0 0 12px rgba(245,201,106,.5)}}
@media (prefers-reduced-motion: reduce){[data-quest-pop]{animation:none!important;opacity:0!important}[data-step-waiting]{animation:none!important}}`

/**
 * Where the first question stands: low in the middle, one row of four, from its first moment (while the world loads: the
 * owner, 13 Dec, "coming before one enters the Oasis") until the answer, so nothing jumps under a mouse. The runes stand
 * above it and never under it: they get the height the question leaves, the question keeps its size (Anorakdev, 24 Dec).
 * An upright phone: two by two at the bottom, below the body; its runes have room as they are, on a short one they move up too.
 */
const WELCOME_CSS = `
/* This sheet is on the page only while the question is: a phone's stick and buttons stood half covered under it, and a
   touch meant for the stick answered "Build" (Perf's phone visit, 24 Dec). They come back with the answer. */
[data-mobile-joystick], [data-mobile-stack] { visibility: hidden !important; }
.kq-welcome { align-items: flex-end; justify-content: center; padding: 0 16px 84px; }
.kq-welcome-card { width: min(92vw, 660px); animation: kqWelcomeIn 200ms ease-out 220ms backwards; }
/* The runes move up first (IntroOverlay's transition), then the question shows: never on their lower edge. */
@keyframes kqWelcomeIn { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .kq-welcome-card { animation: none; } }
.kq-welcome-answers { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 10px; }
.kq-welcome-answers > button { min-height: 104px; }
.kq-welcome-answers .kit-tile-pic::after { background: linear-gradient(180deg, transparent 22%, rgba(0,0,0,0.86) 88%); }
@media not all and (max-width: 700px) and (orientation: portrait) {
  .oasis-intro > svg { height: calc(100% - 260px); }
  .oasis-intro .oasis-intro-eta { bottom: 44px; }
}
@media (max-height: 720px) and (min-height: 501px) { .kq-welcome-answers > button { min-height: 76px; } .oasis-intro > svg { height: calc(100% - 232px); } }
@media (max-height: 500px) and (orientation: landscape) {
  .kq-welcome { padding-bottom: 32px; }
  .kq-welcome-answers { margin-top: 4px; }
  .kq-welcome-answers > button { min-height: 60px; }
  .oasis-intro > svg { height: calc(100% - 160px); }
  .oasis-intro .oasis-intro-eta { bottom: 7px; }
}
@media (max-width: 700px) and (orientation: portrait) {
  .kq-welcome { padding-bottom: calc(env(safe-area-inset-bottom) + 86px); }
  .oasis-intro .oasis-intro-eta { bottom: calc(env(safe-area-inset-bottom) + 62px); }
  .kq-welcome-answers { grid-template-columns: 1fr 1fr; gap: 5px; margin-top: 4px; }
  .kq-welcome-answers > button { min-height: 60px; }
  .kq-welcome-answers .kit-tile-text { padding: 6px 8px; gap: 2px; }
  .kq-welcome-answers .kit-tile-pic::after { background: linear-gradient(180deg, rgba(0,0,0,0.28) 0%, rgba(0,0,0,0.86) 68%); }
  .kq-welcome-note { display: block; margin-top: 2px; font-size: 10.5px; line-height: 1.22; font-weight: 600; color: rgba(255,255,255,0.92); text-shadow: 0 1px 4px #000; }
}
@media (max-width: 380px) and (orientation: portrait) {
  .kq-welcome { padding-left: 8px; padding-right: 8px; }
  .kq-welcome-card { width: min(96vw, 660px); }
  .kq-welcome-answers > button { min-height: 58px; }
  .kq-welcome-answers .kit-tile-text { padding: 5px 7px; }
  .kq-welcome-note { font-size: 9.8px; line-height: 1.18; }
}
@media (max-height: 500px) and (orientation: landscape) and (pointer: coarse) {
  .kq-welcome-note { display: block; margin-top: 1px; font-size: 9.5px; line-height: 1.15; font-weight: 600; color: rgba(255,255,255,0.9); text-shadow: 0 1px 4px #000; }
}`

/** Rays of light bursting out from the middle of its parent, once, in half a second. Never clickable. */
function RayPop({ color, size = 72 }: { color: string; size?: number }) {
  const mask = 'radial-gradient(circle, transparent 16%, #000 30%, transparent 70%)'
  return (
    <span
      aria-hidden
      data-quest-pop=""
      className="pointer-events-none absolute left-1/2 top-1/2 rounded-full"
      style={{
        width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2,
        background: `repeating-conic-gradient(${color}dd 0deg 7deg, transparent 7deg 30deg)`,
        maskImage: mask, WebkitMaskImage: mask,
        animation: `oasisQuestRays ${POP_MS}ms ease-out forwards`,
      }}
    />
  )
}

/** Walk-to-light's small steps: a chip each, green with a pop when done, and a bar that fills with them. */
function StepChips({ done, popped, touch, freeMouse, paid, ctx }: { done: readonly BasicStep[]; popped: BasicStep | null; touch: boolean; freeMouse: boolean; paid: BasicStep | null; ctx: StepContext }) {
  const steps = basicStepsFor(touch)
  // Jump or Dash waiting: its chip glows a few times (a desktop has no button to light; on a phone it matches the button's ring).
  const waiting = spotlitStep(done, touch, ctx)
  const count = steps.filter(step => done.includes(step)).length
  return (
    <div className="mt-1.5" data-first-quests-steps={`${count}/${steps.length}`}>
      <div className="flex flex-wrap gap-1">
        {steps.map(step => {
          const ok = done.includes(step)
          return (
            <span
              key={step}
              data-step={step}
              data-step-done={ok ? '1' : '0'}
              data-step-waiting={waiting === step ? '' : undefined}
              className="relative inline-flex items-center gap-1 rounded-full border px-2 py-[2px] text-[10.5px] font-bold max-[700px]:text-[9.5px]"
              style={{
                ...(ok ? { borderColor: GREEN, color: GREEN, background: `${GREEN}22`, boxShadow: `0 0 10px ${GREEN}55` } : { borderColor: 'rgba(255,255,255,0.22)', color: 'rgba(255,255,255,0.78)' }),
                transition: 'color 150ms, border-color 150ms, background 150ms',
                ...(popped === step ? { animation: `oasisQuestChip ${POP_MS}ms ease-out` } : waiting === step ? { animation: `oasisChipWait ${WAIT_PULSE_MS}ms ease-in-out ${WAIT_PULSES}`, borderColor: `${GOLD}aa` } : {}),
              }}
            >
              {popped === step && <RayPop color={GREEN} size={78} />}
              <span aria-hidden>{ok ? '✓' : '○'}</span>
              {basicStepLabel(step, touch, freeMouse, ctx)}
            </span>
          )
        })}
      </div>
      <div className="relative mt-1 flex items-center gap-1.5">
        <span className="shrink-0 text-[10px] font-bold">{TRACKER_WORDS.practice}</span>
        <div className="relative h-[5px] flex-1 overflow-hidden rounded-full bg-white/10">
          <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(count / steps.length) * 100}%`, background: `linear-gradient(90deg, ${GOLD}, ${GREEN})`, boxShadow: `0 0 8px ${GREEN}88`, transition: 'width 400ms cubic-bezier(.2,.9,.3,1.2)' }} />
        </div>
        <span className="relative w-[46px] text-right text-[10px] font-black" style={{ color: GOLD }}>
          XP
          {paid && <span key={paid} data-quest-pop="" data-quest-step-paid={paid} className="absolute -top-1 right-0 whitespace-nowrap text-[11px]" style={{ color: GOLD, textShadow: `0 0 8px ${GOLD}`, animation: `oasisQuestXpUp 900ms ease-out forwards` }}>+{STEP_XP}</span>}
        </span>
      </div>
    </div>
  )
}

/** The Jump / Dash wait glow: a few slow pulses, then still (Anorakdev, 14 Dec: brief and subtle). */
const WAIT_PULSE_MS = 1400
const WAIT_PULSES = 4

/**
 * A phone's Jump or Dash button while its step waits (Anorakdev, 14 Dec): a thin gold ring that ripples out a few
 * times and then stays faint, never over the button's own press (pointer-events none). Follows the button as the
 * dock moves it; nothing when the button is not on screen (Jump only shows while walking).
 */
function ButtonSpotlight({ step }: { step: 'jump' | 'dash' }) {
  const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  useEffect(() => {
    const find = () => {
      const r = document.querySelector(`[data-mobile-${step}]`)?.getBoundingClientRect()
      setRect(prev => {
        if (!r || r.width <= 0) return null
        if (prev && prev.left === r.left && prev.top === r.top && prev.width === r.width && prev.height === r.height) return prev
        return { left: r.left, top: r.top, width: r.width, height: r.height }
      })
    }
    find()
    const timer = window.setInterval(find, 600)
    return () => window.clearInterval(timer)
  }, [step])
  if (!rect) return null
  const pad = 4
  const ring = { position: 'fixed' as const, left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, borderRadius: 13, zIndex: 'calc(var(--z-hud) + 15)' }
  return (
    <div aria-hidden className="pointer-events-none" data-first-quests-button={step}>
      <div style={{ ...ring, border: `1.5px solid ${GOLD}99`, boxShadow: `0 0 10px ${GOLD}55` }} />
      {[0, 700].map(delay => (
        <div key={`${step}-${delay}`} data-quest-pop="" style={{ ...ring, border: `1.5px solid ${GOLD}`, animation: `oasisButtonRipple 1400ms ease-out ${delay}ms ${WAIT_PULSES - 1} both` }} />
      ))}
    </div>
  )
}

/** A phone's joystick, ringed and rippling while the move step waits (the owner, 13 Dec: spotlight it). */
function JoystickSpotlight() {
  const [rect, setRect] = useState<{ x: number; y: number; size: number } | null>(null)
  useEffect(() => {
    const find = () => {
      const el = document.querySelector('[data-mobile-joystick]')
      const r = el?.getBoundingClientRect()
      setRect(r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2, size: r.width } : null)
    }
    find()
    const timer = window.setInterval(find, 600)
    return () => window.clearInterval(timer)
  }, [])
  if (!rect) return null
  const size = rect.size + 18
  const ring = { position: 'fixed' as const, left: rect.x - size / 2, top: rect.y - size / 2, width: size, height: size, borderRadius: '50%' }
  return (
    <div aria-hidden className="pointer-events-none" data-first-quests-joystick="">
      <div style={{ ...ring, zIndex: 'calc(var(--z-hud) + 15)', border: `2px solid ${GOLD}`, boxShadow: `0 0 18px ${GOLD}aa, inset 0 0 14px ${GOLD}55` }} />
      {[0, 600].map(delay => (
        <div key={delay} data-quest-pop="" style={{ ...ring, zIndex: 'calc(var(--z-hud) + 15)', border: `2px solid ${GOLD}`, animation: `oasisJoystickRipple 1200ms ease-out ${delay}ms infinite` }} />
      ))}
    </div>
  )
}

/** A button that never keeps the focus, so Space / Enter go on walking and casting in the world. */
function QuietButton({ onClick, className, children, ...data }: { onClick: () => void; className: string; children: ReactNode; title?: string; [attr: `data-${string}`]: string | undefined }) {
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

/** The card: the Forged frame, slimmer than a panel's (it sits in a corner), and plate buttons for the answers. */
const KQ_CSS = `
.kq-card[data-kit-style="forged"] { border-width: 24px 18px 18px 18px; border-image-width: 24px 18px 18px 18px; }
.kq-card .kit-panel-body { padding: 0 2px 0; overflow: visible; }
.kq-choice { border: 0; cursor: pointer; text-align: left; padding: 15px 30px 14px; color: #efe6d2; ${forgedPlateBgCss('silver')} filter: drop-shadow(0 3px 4px rgba(0,0,0,0.5)); transition: filter 140ms; }
.kq-choice.kq-choice-low { min-width: 0; padding: 10px 14px 9px; text-align: center; white-space: nowrap; }
.kq-choice:hover { filter: brightness(1.2) drop-shadow(0 0 7px rgba(245,201,106,0.7)); }
@media (max-width: 700px) {
  .kq-choice { padding: 14px 26px 13px; }
  .kq-choice.kq-choice-low { padding: 8px 13px 7px; white-space: normal; text-wrap: balance; line-height: 1.18; }
  .kq-choice.kq-choice-low > div { font-size: 11px; line-height: 1.18; }
}
@media (max-height: 480px) and (pointer: coarse) { .kq-choice { padding: 9px 24px 8px; } .kq-choice > div + div { display: none; } .kq-card .mt-2 { margin-top: 4px; } }
`

/**
 * The closing card's "Choose a spell": where Three Spells is on (the deployed Oasis), its cards come as soon as the chain
 * has closed (they were waiting for it), or come again after free play; elsewhere the spell book opens.
 */
function chooseASpell(): void {
  const phase = getThreeSpells().phase
  if (phase === 'waiting' || phase === 'cue' || phase === 'choosing' || phase === 'casting') return
  if (phase === 'free') { restartThreeSpells(); return }
  window.dispatchEvent(new CustomEvent('oasis:open-spellbook'))
}

/** The quests whose finish was already announced (its voice line) on this page. */
const ANNOUNCED = new Set<QuestId>()

export function QuestTracker() {
  const state = useSyncExternalStore(subscribeFirstQuests, getFirstQuests, getFirstQuests)
  const walkable = useWorldWalkable()
  const objectiveSound = useAudioManager(s => s.selections.objectiveAchieved)
  useEffect(() => {
    if (!walkable || !state.active || state.finished) return
    preloadSound('objectiveAchieved')
    preloadSoundUrl(QUEST_XP_STRIKE_SOUND_URL)
    preloadSoundUrl(QUEST_STEP_SOUND_URL)
  }, [walkable, state.active, state.finished, objectiveSound])
  const codes = useControlCodes() as Record<string, string>
  // Quest 6 words what is on screen: the Agents list open (an empty village opens it by itself) or closed.
  const agentsList = useSyncExternalStore(subscribeAgentsListState, getAgentsListState, getAgentsListState)
  const touch = useIsMobileOasis()
  // Leave the personal door visible for visitors who already kept a world.
  const [folded, setFolded] = useState(() => Boolean(keptWorld()))
  // Jump and Dash as they work now: the keys that really do them (an extra key when the main was cleared, none at
  // all = null; `codes` above re-renders on a rebinding), and whether the walking body is what moves (Merge Kid, 14 Dec).
  const walking = useInputManager(s => s.inputState === 'third-person')
  const stepCtx: StepContext = { jumpKey: stepKeyName(controlCodes('jump'), keyShort), dashKey: stepKeyName(controlCodes('run'), keyShort), walking }
  // The free-mouse view (the default soon): the walking and casting quests say to hold the right button and point.
  const freeMouse = isFreeMouseMode(useContext(SettingsContext).settings.controlMode)
  // What waits to be put down, by name: the placing quest then says only the last step.
  const holding = useOasisStore(s => s.placementPending?.name ?? null)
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

  // A small step done: its chip pops, the coins jingle. Its "+25" shows only once FirstQuestsLayer's award went through
  // (oasis:quest-step-paid; a 429 keeps the step owed and shows nothing; Merge Kid, 13 Dec).
  const [popped, setPopped] = useState<BasicStep | null>(null)
  const [paidPop, setPaidPop] = useState<BasicStep | null>(null)
  useEffect(() => {
    const onStep = (event: Event) => {
      const step = (event as CustomEvent<{ step?: BasicStep }>).detail?.step
      if (!step) return
      setPopped(step)
      // When the 5-step newcomer stack (choice === 'steps') is active, NewcomerMissionList plays Gina's
      // dedicated buzz-cracks-explosion sound — skip handleCoins.ogg so steps never double-chime.
      if (getFirstQuests().choice === 'steps') return
      try { useAudioManager.getState().playUrl(QUEST_STEP_SOUND_URL, 0.7) } catch { /* a sound never breaks a quest */ }
    }
    const onPaid = (event: Event) => {
      const step = (event as CustomEvent<{ step?: BasicStep }>).detail?.step
      if (step) setPaidPop(step)
    }
    window.addEventListener('oasis:quest-step', onStep)
    window.addEventListener('oasis:quest-step-paid', onPaid)
    return () => { window.removeEventListener('oasis:quest-step', onStep); window.removeEventListener('oasis:quest-step-paid', onPaid) }
  }, [])
  useEffect(() => {
    if (!popped) return
    const timer = window.setTimeout(() => setPopped(null), 900)
    return () => window.clearTimeout(timer)
  }, [popped])
  useEffect(() => {
    if (!paidPop) return
    const timer = window.setTimeout(() => setPaidPop(null), 900)
    return () => window.clearTimeout(timer)
  }, [paidPop])

  useEffect(() => {
    const before = lastCurrent.current
    lastCurrent.current = state.current
    if (!before || before === state.current || !state.done.includes(before)) return // skipped or unchanged: no tick
    // On the 5-step newcomer stack (choice === 'steps'), NewcomerMissionList plays Gina's dedicated impact,
    // confirmation, and finale audio — suppress the legacy "Objective Achieved" announcement so Talk to Anorak
    // completing last never triggers extra audio. Older quest flows keep it unchanged.
    if (state.choice === 'steps') return
    setJustDone(before)
    // Once per quest on this page, whatever moves the tracker again (the owner's install film, 4 Dec 05:49 to 06:09:
    // "Objective Achieved" three times for two quests, "what do you mean Objective Achieved").
    if (ANNOUNCED.has(before)) return
    ANNOUNCED.add(before)
    try { useAudioManager.getState().play('objectiveAchieved') } catch { /* a sound never breaks a quest */ }
  }, [state.current, state.done, state.choice])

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
  // Any menu or panel: each one registers here while it is open (useUILayer; the main menu in menu-store).
  const menuOpen = useInputManager(s => s._uiLayerStack.length > 0)
  const shown = justDone ?? state.current
  // Shoot starts with a clear view. Show progress and Skip only after the
  // player has actually fired, even if the first shot misses the dummy.
  const shooting = isWelcomeShoot(state)
  const [fired, setFired] = useState(false)
  useEffect(() => {
    if (!shooting) { setFired(false); return }
    const onCast = () => setFired(true)
    window.addEventListener('oasis:spell-cast', onCast, { once: true })
    return () => window.removeEventListener('oasis:spell-cast', onCast)
  }, [shooting])

  // Desktop: top right, left of the key hints column (Scene's DesktopKeyHints, ~140 px wide at the very edge; the
  // 30 Nov still had the tracker over it). Phone: top, in the space right of the button rail (~112 px), slim.
  const frame = 'pointer-events-none fixed z-[calc(var(--z-hud)_+_14)] select-none text-white'
    + ' right-[168px] top-3 w-[300px]'
    // A phone's top row (y 8) is the Menu row: Fullscreen at the right edge, the vitals strip in the middle. The card hangs below it (top 60 px), right of the rail, so it
    // never shares a row with either and keeps the whole width between the rail and the edge (a 320 px screen left it 94 px between the rail and Fullscreen).
    + ' max-[700px]:right-2 max-[700px]:left-[116px] max-[700px]:top-[60px] max-[700px]:w-auto [@media(max-height:480px)_and_(pointer:coarse)]:top-[60px]'
  const card = 'kq-card max-[700px]:[&_*]:!leading-snug'

  // The world stands and somebody presses into it, past the question: they want to play, so that is Free Play, and a phone's stick
  // and buttons come at once (Anorakdev, 25 Dec: Perf's phone visitor could not walk while it was open).
  const asking = state.welcoming && !(welcomeConnectionsApply() && !handedOff) && welcomeChooserShows(state.welcoming, menuOpen)
  useEffect(() => (asking && walkable ? watchOutsidePress(startFreePlay) : undefined), [asking, walkable])

  // On a fresh local install, WelcomeConnections ("What AI do you already use?") runs before the newcomer steps or choices.
  if (welcomeConnectionsApply() && !handedOff) return null

  // Newcomer 5-box mission list (MOVE / LOOK / RUN / JUMP / TALK TO ANORAK) — lands directly with no question screen first.
  // The Build / Shoot / Random / Free Play question screen below stays 100% intact and reachable via openWelcomeQuestion() / ?quests=ask.
  if (state.choice === 'steps') {
    return <NewcomerMissionList />
  }

  // The chooser waits under any open menu (it covered Character's Keys cards on the demo, and the main menu's lower
  // tiles on the stage): nothing is drawn, and the answer is still owed, so it comes back when the menu closes.
  if (state.welcoming && !welcomeChooserShows(state.welcoming, menuOpen)) return null

  // The first arrival: four painted answers above the intro, so they can be answered while the world is still coming in
  // (the owner, 13 Dec: "concise textured buttons, no verbose text", shown while the textures stream; 24 Dec: Free Play
  // as big as the others). Only the card takes clicks; the buttons never keep the focus, so W still walks. Where it
  // stands is WELCOME_CSS: low in the middle, clear of the runes.
  if (state.welcoming) {
    const answers = [
      ...WELCOME.choices.map(choice => ({ ...choice, picture: WELCOME.pictures[choice.id], accent: choice.id === 'shoot' ? '#ff8a3d' : choice.id === 'build' ? CYAN : GOLD, take: () => chooseWelcome(choice.id) })),
      { id: 'free' as const, ...WELCOME.free, picture: WELCOME.pictures.free, accent: GREEN, take: startFreePlay },
    ]
    return (
      <div className="kq-welcome pointer-events-none fixed inset-0 flex select-none text-white" style={{ zIndex: 'calc(var(--z-splash) + 1)' }} role="status" aria-live="polite">
        <style>{KQ_CSS}</style>
        <style>{WELCOME_CSS}</style>
        {/* data-first-quests on the card itself: the phone's corner controls measure it and must not see a full screen. */}
        <div className="kq-welcome-card pointer-events-auto" data-first-quests="welcome">
          <KitPanel className={card}>
            <div className="text-center text-[19px] font-black tracking-wide max-[700px]:text-[16px]" style={{ color: GOLD }}>{WELCOME.title}</div>
            <div className="kq-welcome-answers">
              {answers.map(answer => (
                <KitTileButton
                  key={answer.id}
                  picture={answer.picture}
                  label={<span className="text-[15px] font-black max-[700px]:text-[13px]">{answer.label}</span>}
                  sub={touch ? <span className="kq-welcome-note" data-welcome-note={answer.id}>{answer.note}</span> : undefined}
                  accent={answer.accent}
                  tabIndex={-1}
                  title={answer.note}
                  onMouseDown={event => event.preventDefault()}
                  onClick={event => { event.stopPropagation(); answer.take(); (event.currentTarget as HTMLButtonElement).blur() }}
                  data-welcome-choice={answer.id}
                />
              ))}
            </div>
          </KitPanel>
        </div>
      </div>
    )
  }

  // After the last quest: the closing card, until one of its buttons.
  if (state.finished && !justDone) {
    const go = (then: () => void) => { closeFirstQuests(); then() }
    // A one-quest path (a read-only Build) ends at the light: the controls not yet tried stay on this card and still
    // count (Merge Kid, 13 Dec).
    const stepsLeft = popped !== null || paidPop !== null || basicStepsFor(touch).some(step => !state.basics.includes(step))
    const closingSpotlit = stepsLeft ? spotlitStep(state.basics, touch, stepCtx) : null
    if (touch && folded) {
      return (
        <div className={`${frame} !w-auto`} data-first-quests="closing" data-folded="">
          <KitChip className="pointer-events-auto" style={{ minHeight: 34 }} onClick={() => setFolded(false)}>{CLOSING.title}</KitChip>
        </div>
      )
    }
    return (
      <div className={`${frame} !w-[350px] max-[700px]:!w-auto`} data-first-quests="closing" role="status">
        <style>{KQ_CSS}</style>
        <style>{TRACKER_CSS}</style>
        {touch && closingSpotlit && <ButtonSpotlight key={closingSpotlit} step={closingSpotlit} />}
        <KitPanel className={card}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="relative inline-block text-[15px] font-black tracking-wide" style={{ color: GOLD }} title={CLOSING.body}>{CLOSING.title}<RayPop color={GOLD} size={120} /></span>
            {/* Free play ends the guided round too: cards still waiting for the chain must not come after it (Merge Kid, 14 Dec). */}
            <QuietButton onClick={() => go(freePlay)} className="text-[11px] font-bold text-white/70 underline-offset-2 hover:underline" data-first-quests-close="">{CLOSING.close}</QuietButton>
          </div>
          {stepsLeft && <div className="mt-1 text-[11.5px] text-white/82 max-[700px]:text-[10px]"><StepChips done={state.basics} popped={popped} paid={paidPop} touch={touch} freeMouse={freeMouse} ctx={stepCtx} /></div>}
          {/* One low row: the card must not hide what stands in the world behind it (a gate of the demo's first world; Anorakdev, 24 Dec). */}
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <QuietButton onClick={() => go(chooseASpell)} className="kq-choice kq-choice-low" title={CLOSING.spell.sub} data-first-quests-next="spell">
              <div className="text-[12px] font-bold">{CLOSING.spell.label}</div>
            </QuietButton>
            <QuietButton onClick={() => go(() => openCharacter('character'))} className="kq-choice kq-choice-low" title={CLOSING.body2.sub} data-first-quests-next="body">
              <div className="text-[12px] font-bold">{CLOSING.body2.label}</div>
            </QuietButton>
          </div>
        </KitPanel>
      </div>
    )
  }

  if (!state.active || !shown) return null
  if (shooting && !justDone) {
    if (!fired) return null
    return (
      <div className={`${frame} flex justify-end max-[700px]:mt-8 [@media(max-height:480px)_and_(pointer:coarse)]:mt-8`} data-first-quests={shown} role="status" aria-live="polite">
        <div className="flex items-center gap-3 rounded-md bg-black/70 pl-3 text-xs font-bold">
          {state.progress && <span style={{ color: CYAN }}>{TRACKER_WORDS.hits(state.progress.n, state.progress.of)}</span>}
          <QuietButton onClick={startFreePlay} className="px-3 py-2 text-white/80 hover:text-white" data-first-quests-skip-all="">{TRACKER_WORDS.skipAll}</QuietButton>
        </div>
      </div>
    )
  }
  const copy = questCopy(shown, state.runtime, touch, install, agentsList, state.elsewhere ? (state.home?.name || 'the world you started in') : null, freeMouse, holding)
  const index = state.path.indexOf(shown)
  const total = state.path.length
  const done = justDone !== null
  // The control chips: under walk-to-light, and under any later quest while one is still open (Merge Kid, 13 Dec: one
  // who reached the light first can still earn look and pinch), or while the last one's pop still plays.
  // Keep the preview visible while aiming. The movement tips return on Cancel, with progress intact.
  const aiming = touch && shown === 'place-thing' && Boolean(holding)
  const stepsOpen = !aiming && (shown === 'walk-to-light' || popped !== null || paidPop !== null || basicStepsFor(touch).some(step => !state.basics.includes(step)))
  const spotlit = stepsOpen ? spotlitStep(state.basics, touch, stepCtx) : null

  return (
    <div className={frame} data-first-quests={shown} data-first-quests-done={done ? '1' : '0'} role="status" aria-live="polite">
      <style>{KQ_CSS}</style>
      <style>{TRACKER_CSS}</style>
      {touch && !done && stepsOpen && !state.basics.includes('move') && <JoystickSpotlight />}
      {touch && !done && spotlit && <ButtonSpotlight key={spotlit} step={spotlit} />}
      <KitPanel className={card} style={{ filter: done ? `drop-shadow(0 0 12px ${GREEN}aa)` : undefined, transition: 'filter 200ms' }}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[9.5px] font-black uppercase tracking-[0.18em] max-[700px]:text-[8.5px] max-[700px]:tracking-[0.1em]" style={{ color: GOLD }}>{TRACKER_WORDS.header(index + 1, total)}</span>
          {!done && (
            <span className="flex items-center gap-2">
              <QuietButton onClick={() => skipQuest(shown)} className="text-[10.5px] font-bold text-white/60 hover:text-white" data-first-quests-skip="">{TRACKER_WORDS.skip}</QuietButton>
              <QuietButton onClick={startFreePlay} className="text-[9.5px] text-white/40 hover:text-white/80" data-first-quests-skip-all="">{TRACKER_WORDS.skipAll}</QuietButton>
            </span>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[13.5px] font-black leading-tight max-[700px]:text-[11.5px]">
          {done && <span aria-hidden className="relative text-[15px]" style={{ color: GREEN }}>✓<RayPop color={GREEN} size={96} /></span>}
          <span style={done ? { color: GREEN } : undefined}>
            {done ? `${copy.title}: ${TRACKER_WORDS.done}` : TRACKER_WORDS.activeTitle(shown, copy.title, state)}
          </span>
        </div>
        {!done && (
          <div className="mt-1 text-[11.5px] text-white/82 max-[700px]:text-[10px]">
            <Hint parts={copy.hint} codes={codes} touch={touch} />
            {stepsOpen && <StepChips done={state.basics} popped={popped} paid={paidPop} touch={touch} freeMouse={freeMouse} ctx={stepCtx} />}
            {shown === 'cast-dummy' && state.progress && (
              <div className="mt-0.5 text-[10.5px] font-bold" style={{ color: CYAN }}>{TRACKER_WORDS.hits(state.progress.n, state.progress.of)}</div>
            )}
            {shown === 'summon-agent' && setupLine && (
              <div className="mt-0.5 text-[10.5px] font-bold" style={{ color: CYAN }} data-first-quests-setup="">{setupLine}</div>
            )}
            {copy.note && <div className="mt-0.5 text-[10px] text-white/50">{copy.note}</div>}
          </div>
        )}
      </KitPanel>
    </div>
  )
}
