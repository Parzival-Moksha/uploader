'use client'

// The Spells nudge (the owner, 28 Nov, on the demo: "could we make it obvious for people that they need to click
// spells?... otherwise people just don't know what to do"; Anorak's design): for someone who has never opened Spells,
// after their first steps or 8 seconds, whichever comes first, the Spells button glows and pulses and a small label
// leans against it, "Cast a spell". No box over the world they just arrived in; it never takes a tap (pointer-events
// none). Give it eight seconds of screen time outside the guided quests. A cast, opening the book or choosing
// Free Play retires it for good in this browser.
// Local Oasis: the same, but not for someone who has already used the Oasis (a menu style chosen counts as that).

import { useEffect, useState, useSyncExternalStore } from 'react'
import { useInputManager } from '@/lib/input-manager'
import { LEFT_ALONE_EVENT } from '@/lib/first-quests/free-play'
import { firstQuestsRunning, subscribeFirstQuests } from '@/lib/first-quests/state'
import { beamHolding, subscribeBeam } from '@/lib/forge/ultrahand-bridge'

const DONE_KEY = 'oasis-spells-nudge-done'
const SPELLS_BUTTON = '[aria-label="Spells menu"]'
const SPELL_BOOK_OPEN = '[data-spellbook-menu-panel]'
// The first-quest card (QuestTracker; data-first-quests), the online room card (OnlineSign; data-online-sign),
// connection warnings (ConnectionWarning; data-connection-warning), and the room voice overlay
// (CollabPlayback; data-voice-overlay) hang right of the button rail on a phone. The full pill is about 150 px wide
// and would lie on them (Innkeeper, 14 Dec; Citizens, 23 Dec). On the rail's wide plates (96 px, the Spells plate
// ends at x 104 and the cards start at x 116) not even the arrow fits: then only the glow stays.
const QUEST_CARD = '[data-first-quests]:not([data-first-quests="welcome"])'
const ROOM_CARD = '[data-online-sign]'
const WARNING_CARD = '[data-connection-warning] [data-warning]'
const VOICE_OVERLAY = '[data-voice-overlay]'
// The open Agents list (VillageAgentsMenu) stands right beside the rail on a computer: the pill lay on its first agent's name.
const AGENTS_LIST = '[data-agents-list]'
const FULL_PILL_W = 150
const ARROW_PILL_W = 44
const LEAN_PX = 7
const PILL_HALF_H = 18

type Box = { left: number; right: number; top: number; bottom: number }
export type PillShape = 'full' | 'arrow' | 'none'

function pillShapeForOne(button: Box, card: Box): PillShape {
  const left = button.right + 12
  const midY = button.top + (button.bottom - button.top) / 2
  const onRow = card.top < midY + PILL_HALF_H && card.bottom > midY - PILL_HALF_H
  if (!onRow || card.right <= left) return 'full'
  if (left + FULL_PILL_W + LEAN_PX <= card.left) return 'full'
  if (left + ARROW_PILL_W + LEAN_PX <= card.left) return 'arrow'
  return 'none'
}

/** What stands beside the Spells button: the full "Cast a spell" pill, only its arrow, or nothing (the glow alone), by what cards on that row leave free. */
export function pillShape(button: Box, card: Box | readonly Box[] | null): PillShape {
  if (!card) return 'full'
  if (!Array.isArray(card)) return pillShapeForOne(button, card as Box)
  let best: PillShape = 'full'
  for (const box of card) {
    const next = pillShapeForOne(button, box)
    if (next === 'none') return 'none'
    if (next === 'arrow') best = 'arrow'
  }
  return best
}

function blockingCardBoxes(): Box[] {
  const boxes: Box[] = []
  const push = (el: Element | null) => {
    if (!el) return
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) boxes.push(r)
  }
  document.querySelectorAll(QUEST_CARD).forEach(push)
  document.querySelectorAll(ROOM_CARD).forEach(el => push(el.firstElementChild ?? el))
  document.querySelectorAll(WARNING_CARD).forEach(push)
  document.querySelectorAll(VOICE_OVERLAY).forEach(push)
  document.querySelectorAll(AGENTS_LIST).forEach(push)
  document.querySelectorAll('[data-home-greeting]').forEach(push)
  return boxes
}

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

function alreadyDone(hosted: boolean): boolean {
  try {
    if (window.localStorage.getItem(DONE_KEY) === '1') return true
    // Local: someone who has set up their menus already knows the Oasis.
    if (!hosted && window.localStorage.getItem('oasis-menu-look')) return true
  } catch { /* private mode: show it */ }
  return false
}

function markDone(): void {
  try { window.localStorage.setItem(DONE_KEY, '1') } catch { /* private mode */ }
}

// Shoot arms a spell without opening the book. Listen even before the nudge can appear.
export function listenForSpellDismissal(onDone: () => void): () => void {
  const finish = () => { markDone(); onDone() }
  const events = [LEFT_ALONE_EVENT, 'oasis:spellbook-opened', 'oasis:spell-cast']
  for (const event of events) window.addEventListener(event, finish)
  return () => { for (const event of events) window.removeEventListener(event, finish) }
}

export function SpellsNudge({ hosted }: { hosted: boolean }) {
  const studioOpen = useInputManager(state => state._uiLayerStack.includes('studio-station-panel'))
  // The guided walk and the closing choices already tell a newcomer what to do.
  const questRunning = useSyncExternalStore(subscribeFirstQuests, firstQuestsRunning, () => true)
  // Nor while he holds something with the beam: its key plates may hang right where the pill leans.
  const holding = useSyncExternalStore(subscribeBeam, beamHolding, () => false)
  const [phase, setPhase] = useState<'waiting' | 'shown' | 'expired' | 'done'>('waiting')
  const [rect, setRect] = useState<DOMRect | null>(null)
  const [shape, setShape] = useState<PillShape>('full')

  // Wait for the first steps or 8 s.
  useEffect(() => {
    if (phase !== 'waiting') return
    if (alreadyDone(hosted)) { setPhase('done'); return }
    const show = () => setPhase(current => (current === 'waiting' ? 'shown' : current))
    const timer = window.setTimeout(show, 8000)
    const onKey = (event: KeyboardEvent) => { if (MOVE_KEYS.has(event.code)) show() }
    // A phone's first steps: the joystick (any drag that starts in the lower half of the screen).
    const onTouch = (event: TouchEvent) => { const t = event.touches[0]; if (t && t.clientY > window.innerHeight * 0.5) show() }
    window.addEventListener('keydown', onKey)
    window.addEventListener('touchstart', onTouch, { passive: true })
    return () => { window.clearTimeout(timer); window.removeEventListener('keydown', onKey); window.removeEventListener('touchstart', onTouch) }
  }, [hosted, phase])

  const done = phase === 'done'
  useEffect(() => {
    if (!done) return listenForSpellDismissal(() => setPhase('done'))
  }, [done])

  // While shown: follow the button, and end for good when the spell book opens (or the button is pressed).
  useEffect(() => {
    if (phase !== 'shown' || questRunning) return
    const onPress = (event: Event) => {
      const target = event.target as Element | null
      if (target?.closest?.(SPELLS_BUTTON)) { markDone(); setPhase('done') }
    }
    const tick = () => {
      if (document.querySelector(SPELL_BOOK_OPEN)) { markDone(); setPhase('done'); return }
      if (document.querySelector('.oasis-intro')) { setRect(null); return }
      const button = document.querySelector(SPELLS_BUTTON)
      const box = button ? button.getBoundingClientRect() : null
      setRect(box)
      const cards = blockingCardBoxes()
      setShape(box && cards.length ? pillShape(box, cards) : 'full')
    }
    tick()
    const interval = window.setInterval(tick, 400)
    window.addEventListener('click', onPress, true)
    window.addEventListener('resize', tick)
    return () => { window.clearInterval(interval); window.removeEventListener('click', onPress, true); window.removeEventListener('resize', tick) }
  }, [phase, questRunning])

  const visible = !studioOpen && !questRunning && !holding && phase === 'shown' && !!rect?.width
  useEffect(() => {
    if (!visible) return
    // Let an ignored hint expire for this visit. A later cast still counts as learning the control.
    const timer = window.setTimeout(() => setPhase(current => current === 'shown' ? 'expired' : current), 8000)
    return () => window.clearTimeout(timer)
  }, [visible])

  if (!visible || !rect) return null
  const midY = rect.top + rect.height / 2
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0" style={{ zIndex: 'calc(var(--z-hud) + 60)' }} data-spells-nudge>
      <style>{`
        @keyframes oasisSpellsNudgeGlow { 0%, 100% { box-shadow: 0 0 0 2px rgba(255, 214, 107, 0.85), 0 0 14px 4px rgba(255, 190, 70, 0.45); } 50% { box-shadow: 0 0 0 3px rgba(255, 230, 150, 1), 0 0 30px 10px rgba(255, 190, 70, 0.75); } }
        @keyframes oasisSpellsNudgeLean { 0%, 100% { transform: translate(0, -50%); } 50% { transform: translate(-7px, -50%); } }
      `}</style>
      <div
        style={{
          position: 'fixed', left: rect.left - 3, top: rect.top - 3, width: rect.width + 6, height: rect.height + 6,
          borderRadius: 10, animation: 'oasisSpellsNudgeGlow 1.4s ease-in-out infinite',
        }}
      />
      {shape !== 'none' && <div
        style={{
          position: 'fixed', left: rect.right + 12, top: midY, animation: 'oasisSpellsNudgeLean 1.1s ease-in-out infinite',
          display: 'flex', alignItems: 'center', gap: 6, padding: shape === 'arrow' ? '7px 8px 7px 9px' : '7px 12px 7px 10px', borderRadius: 999,
          background: 'linear-gradient(180deg, #2b2a2e 0%, #141317 100%)', border: '1px solid #c9a256',
          color: '#f5d68a', font: '800 14px/1 var(--font-cinzel), Georgia, serif', letterSpacing: '0.06em', whiteSpace: 'nowrap',
          boxShadow: '0 4px 14px rgba(0,0,0,0.55), 0 0 18px rgba(255,190,70,0.35)', textShadow: '0 1px 0 rgba(0,0,0,0.8)',
        }}
      >
        <span style={{ fontSize: 16 }}>◀</span>{shape === 'full' ? ' Cast a spell' : null}
      </div>}
    </div>
  )
}
