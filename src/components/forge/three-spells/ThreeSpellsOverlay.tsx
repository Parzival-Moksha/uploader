'use client'
// ░▒▓ THREE SPELLS — the cue, three big cards, the chosen spell's time, three new cards ▓▒░
// The page side of src/lib/three-spells.ts (the owner, 1 Dec: "in your face, everything shakes... I need to choose what?").
// - The cue: the 3D view shakes and flashes once (CSS on the canvas: nothing for the GPU to redraw).
// - Three cards, big enough for a thumb; a small "Free play" under them. A tap casts through the spell book's own path
//   (oasis:cast-spell -> Scene's handleSpellbookCast, so the deployed Oasis's locks hold); "a random object" starts a
//   placement of a catalog thing, "a new sky" shows a row of skies to pick from.
// - A timed spell shows its seconds and is taken away at the end ("we should force them"); an untimed one (typing, a
//   file) ends when it has made something, or after UNTIMED_CAP_MS. Then three new cards.
// - The spell book opened, or "Free play": the round ends for this visit.
// - Counted for the Innkeeper's daily line (fixed names, pool values only): offer, choose, cast, leave, free.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import {
  CUE_MS,
  SPELL_SECONDS,
  THREE_SPELLS_EVENTS,
  armThreeSpells,
  chooseSpell,
  freePlay,
  getThreeSpells,
  offerCards,
  setMediaUploads,
  setRefusedSpells,
  restartThreeSpells,
  THREE_SPELLS_POOL,
  spellDone,
  spellTimeUp,
  subscribeThreeSpells,
  threeSpellsEnabled,
  type PoolSpellId,
} from '@/lib/three-spells'
import { trackOasisEvent } from '@/lib/oasis-telemetry-client'
import { subscribePlayerSpellCasting } from '@/lib/player-avatar-runtime'
import { SKY_BACKGROUNDS, skyPreviewPath } from '@/lib/sky-backgrounds'
import { ASSET_CATALOG } from '@/components/scene-lib/constants'
import { useOasisStore } from '@/store/oasisStore'
import { useInputManager } from '@/lib/input-manager'
import { hostedNotInBuild } from '@/lib/spellbook'
import { useMediaUploadsOn } from '@/lib/media-uploads-client'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'

/** An untimed spell's longest life (a window left open and forgotten). */
const UNTIMED_CAP_MS = 240_000
/** After an untimed spell's work is done: time to look at it before the next cards (the owner, 3 Dec: '5 to 10 s'). */
const SAVOR_MS = 8000
/** An untimed spell whose window never opened (refused, failed): the next cards after this long. */
const NEVER_BUSY_MS = 10_000
/** The row of skies with none picked: the next cards after this long. */
const SKY_PICK_MS = 45_000
/** The skies offered: the ones with a small picture to show (the generated five). */
const SKY_CHOICES = SKY_BACKGROUNDS.filter(s => !s.id.endsWith('_sky') && s.path?.startsWith('/skies/'))

/** The spell book id each card opens a window for (spelltab-<id> on the UI layer stack while it is open). */
const WINDOW_LAYER: Partial<Record<PoolSpellId, string>> = {
  'portal-create': 'spelltab-portal-create',
  'text-to-3d': 'spelltab-text-to-3d',
  'own-media': 'spelltab-own-image-upload',
  'browser': 'spelltab-browser',
}
let craftsActive = 0
/** When a craft last ended with something standing (ms). */
let craftMadeAt = 0
if (typeof window !== 'undefined') window.addEventListener('oasis:crafts-active', event => {
  const detail = (event as CustomEvent<{ count?: number; made?: boolean }>).detail
  craftsActive = Number(detail?.count) || 0
  if (detail?.made) craftMadeAt = Date.now()
})
/** Typing the next prompt: words in the focused box. */
function typingSomething(): boolean {
  const el = document.activeElement
  return (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) && el.value.trim().length > 0
}

/**
 * Is the visitor still at it? Their own signals only (things other visitors make in a shared world are not theirs): the
 * spell's window or panel open, a placement waiting for its tap, a craft still building (the owner, 3 Dec: the cards
 * came back while he was still picking a portal, typing, and while the crocodile was being built).
 */
function stillBusy(id: PoolSpellId, chosenAt: number): boolean {
  const store = useOasisStore.getState()
  if (store.placementPending) return true
  if (id === 'text-3d' && store.text3dPanelOpen) return true
  if (id === 'text-to-3d') {
    if (craftsActive > 0) return true
    // The thing is built (the owner, 8 Dec: 'the next spell never came'): its window left open no longer holds the cards.
    if (craftMadeAt >= chosenAt) return typingSomething()
  }
  const layer = WINDOW_LAYER[id]
  return Boolean(layer && useInputManager.getState()._uiLayerStack.includes(layer))
}

/** Card words and art (the spell book's tile art; the two random ones borrow their family's). */
const CARDS: Record<PoolSpellId, { title: string; line: string; tile: string }> = {
  'firebolt': { title: 'Firebolt', line: 'Throw fire. 10 seconds.', tile: 'firebolt' },
  'lightning-bolt': { title: 'Lightning', line: 'Strike anything. 10 seconds.', tile: 'lightning-bolt' },
  'ice-bolt': { title: 'Ice bolt', line: 'Freeze it. 10 seconds.', tile: 'ice-bolt' },
  'machine-gun': { title: 'Machine gun', line: 'Hold to fire. 10 seconds.', tile: 'machine-gun' },
  'brush-wand': { title: 'Brush wand', line: 'Paint in the air. 60 seconds.', tile: 'brush-wand' },
  'random-object': { title: 'Something unexpected', line: 'A surprise thing: tap where it goes.', tile: 'catalog-place' },
  'random-sky': { title: 'A new sky', line: 'Pick the sky over everyone.', tile: 'sky-background' },
  'portal-create': { title: 'A portal', line: 'Open a door to another world.', tile: 'portal-create' },
  'text-to-3d': { title: 'Say it, see it built', line: 'Type a thing; watch it come together.', tile: 'text-to-3d' },
  'text-3d': { title: 'Words in 3D', line: 'Write something huge.', tile: 'text-3d' },
  'own-media': { title: 'Your own picture', line: 'Put up a picture, a video or a sound.', tile: 'own-image-upload' },
  'browser': { title: 'A browser window', line: 'A real web page, in the world.', tile: 'browser' },
}

const SPELLBOOK_ID: Partial<Record<PoolSpellId, string>> = { 'own-media': 'own-image-upload' }

function track(eventType: string, metadata: Record<string, string> = {}, beacon = false): void {
  trackOasisEvent({ eventType, metadata, worldId: useOasisStore.getState().activeWorldId || null, source: 'three-spells' }, beacon ? { beacon: true } : undefined)
}

/** What the world holds that a spell could have made (things, scenes, portals, text, paint, windows). */
function madeCount(): number {
  const s = useOasisStore.getState()
  return s.placedCatalogAssets.length + s.craftedScenes.length + s.worldConjuredAssetIds.length + s.portalGates.length
    + s.text3dObjects.length + s.paintStrokes.length + s.placedAgentWindows.length
}

async function readUploadsFlag(): Promise<void> {
  try {
    const answer = await fetch('/api/media/list', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)) as { uploads?: unknown } | null
    setMediaUploads(answer?.uploads === true)
  } catch { setMediaUploads(false) }
}

function castPoolSpell(id: PoolSpellId): void {
  const store = useOasisStore.getState()
  if (id === 'random-object') {
    const choices = ASSET_CATALOG.filter(a => a.path && a.defaultScale)
    const pick = choices[Math.floor(Math.random() * choices.length)]
    if (pick) store.enterPlacementMode({ type: 'catalog', catalogId: pick.id, name: pick.name, path: pick.path, defaultScale: pick.defaultScale })
    return
  }
  if (id === 'random-sky') return // the row of skies does it
  window.dispatchEvent(new CustomEvent('oasis:cast-spell', { detail: { spellId: SPELLBOOK_ID[id] ?? id } }))
}

/** The spell's time is over: take it away (the hand empties, a placement or a brush panel closes). */
function endPoolSpell(id: PoolSpellId | null): void {
  const store = useOasisStore.getState()
  store.cancelPlacement()
  if (id === 'brush-wand') store.setPaintBrushPanelOpen(false)
  if (id === 'text-to-3d') window.dispatchEvent(new Event('oasis:close-spelltabs'))
  if (id === 'text-3d') store.setText3dPanelOpen(false)
  if (store.selectedSpellId) store.setSelectedSpellId(null)
}

export function ThreeSpellsOverlay() {
  const [enabled, setEnabled] = useState(false)
  // What the spell book here refuses never becomes a card (on the deployed Oasis: the browser, the upload spells).
  const hosted = useIsHostedOasis()
  // The upload card follows the doorman's live switch too (Innkeeper's stranger walk, 3 Dec: never offered while on).
  const uploadsOn = useMediaUploadsOn(hosted)
  useEffect(() => {
    const refused = hostedNotInBuild(uploadsOn) as Record<string, unknown>
    setRefusedSpells(hosted ? THREE_SPELLS_POOL.filter(id => Boolean(refused[SPELLBOOK_ID[id] ?? id])) : [])
  }, [hosted, uploadsOn])
  const state = useSyncExternalStore(subscribeThreeSpells, getThreeSpells, getThreeSpells)
  const [now, setNow] = useState(() => Date.now())
  const castSent = useRef(false)
  const madeAtChoice = useRef(0)
  const chosenAt = useRef(0)
  const skyPickedAt = useRef(0)
  const worldSky = useOasisStore(s => s.worldSkyBackground)

  useEffect(() => {
    if (!threeSpellsEnabled()) return
    setEnabled(true)
    void readUploadsFlag()
    armThreeSpells()
  }, [])

  // One new round at a time: the spell's end is seen on several ticks while the uploads flag is read (the first browser
  // check counted one round twice).
  const roundPending = useRef(false)
  const newRound = useCallback(async () => {
    if (roundPending.current) return
    roundPending.current = true
    try {
      await readUploadsFlag() // the owner's uploads switch, read again before each round
      const before = getThreeSpells().rounds
      const offer = offerCards()
      if (getThreeSpells().rounds > before) track(THREE_SPELLS_EVENTS.offer, { a: offer[0], b: offer[1], c: offer[2] })
    } finally {
      roundPending.current = false
    }
  }, [])

  // The cue: shake and flash, then the first cards.
  useEffect(() => {
    if (state.phase !== 'cue') return
    const canvas = document.getElementById('uploader-canvas')
    canvas?.animate([
      { transform: 'translate(0, 0)' }, { transform: 'translate(-10px, 6px)' }, { transform: 'translate(9px, -7px)' },
      { transform: 'translate(-6px, -4px)' }, { transform: 'translate(4px, 5px)' }, { transform: 'translate(0, 0)' },
    ], { duration: CUE_MS, easing: 'ease-out' })
    const timer = window.setTimeout(() => { void newRound() }, CUE_MS)
    return () => window.clearTimeout(timer)
  }, [state.phase, newRound])

  // The chosen spell: its seconds, its first cast, its end.
  useEffect(() => {
    if (state.phase !== 'casting' || !state.chosen) return
    const chosen = state.chosen
    let wasBusy = false
    let doneAt: number | null = null
    const tick = window.setInterval(() => {
      const t = Date.now()
      setNow(t)
      let untimedDone = false
      if (chosen === 'random-sky') {
        // Time to look at the picked sky (another pick starts it again) before the next cards.
        untimedDone = skyPickedAt.current ? t - skyPickedAt.current >= SAVOR_MS : t - chosenAt.current >= SKY_PICK_MS
      } else if (spellDone()) {
        const busy = stillBusy(chosen, chosenAt.current)
        if (busy) { wasBusy = true; doneAt = null }
        else if (wasBusy && doneAt === null) {
          doneAt = t
          // Its work is done: counted as cast if it made something.
          if (!castSent.current && madeCount() > madeAtChoice.current) { castSent.current = true; track(THREE_SPELLS_EVENTS.cast, { spellId: chosen }) }
        }
        untimedDone = (doneAt !== null && t - doneAt >= SAVOR_MS)
          || (!wasBusy && t - chosenAt.current >= NEVER_BUSY_MS)
          || t - chosenAt.current >= UNTIMED_CAP_MS
      }
      if ((spellTimeUp(t) || untimedDone) && !roundPending.current) {
        endPoolSpell(chosen)
        void newRound()
      }
    }, 250)
    const offCasting = subscribePlayerSpellCasting(() => {
      if (!castSent.current) { castSent.current = true; track(THREE_SPELLS_EVENTS.cast, { spellId: chosen }) }
    })
    const onBolt = () => { if (!castSent.current) { castSent.current = true; track(THREE_SPELLS_EVENTS.cast, { spellId: chosen }) } }
    window.addEventListener('oasis:spell-cast', onBolt)
    return () => { window.clearInterval(tick); offCasting(); window.removeEventListener('oasis:spell-cast', onBolt) }
  }, [state.phase, state.chosen, newRound])

  // Cards up: the mouse is free to click them (the owner, 3 Dec: he had to press Esc first).
  useEffect(() => {
    if (state.phase === 'choosing' && document.pointerLockElement) document.exitPointerLock()
  }, [state.phase, state.rounds])

  // The spell book opened during the round: free play.
  useEffect(() => {
    if (!enabled) return
    const onBook = () => {
      const phase = getThreeSpells().phase
      if (phase === 'choosing' || phase === 'casting' || phase === 'cue') { freePlay(); track(THREE_SPELLS_EVENTS.free) }
    }
    window.addEventListener('oasis:spellbook-opened', onBook)
    return () => window.removeEventListener('oasis:spellbook-opened', onBook)
  }, [enabled])

  // Left while three cards were shown and none chosen: counted once.
  useEffect(() => {
    if (!enabled) return
    let sent = false
    const onHide = () => {
      if (sent || getThreeSpells().phase !== 'choosing') return
      sent = true
      track(THREE_SPELLS_EVENTS.leave, {}, true)
    }
    window.addEventListener('pagehide', onHide)
    return () => window.removeEventListener('pagehide', onHide)
  }, [enabled])

  const choose = (id: PoolSpellId) => {
    if (!chooseSpell(id)) return
    castSent.current = false
    madeAtChoice.current = madeCount()
    chosenAt.current = Date.now()
    skyPickedAt.current = 0
    track(THREE_SPELLS_EVENTS.choose, { spellId: id })
    castPoolSpell(id)
  }
  const pickSky = (skyId: string) => {
    useOasisStore.getState().setWorldSkyBackground(skyId)
    skyPickedAt.current = Date.now()
    if (!castSent.current) { castSent.current = true; track(THREE_SPELLS_EVENTS.cast, { spellId: 'random-sky' }) }
  }
  const freePlayNow = () => {
    endPoolSpell(getThreeSpells().chosen)
    freePlay()
    track(THREE_SPELLS_EVENTS.free)
  }

  if (!enabled) return null
  if (state.phase === 'cue') {
    return <div data-three-spells-cue="" className="pointer-events-none fixed inset-0 z-[calc(var(--z-hud)_+_20)] bg-white" style={{ animation: `oasisThreeSpellsFlash ${CUE_MS}ms ease-out forwards` }}>
      <style>{`@keyframes oasisThreeSpellsFlash { 0% { opacity: 0.85; } 100% { opacity: 0; } }`}</style>
    </div>
  }
  if (state.phase === 'choosing') {
    return (
      <div data-three-spells="" className="pointer-events-none fixed inset-0 z-[calc(var(--z-hud)_+_20)] flex flex-col items-center justify-center gap-3 px-3 max-[560px]:justify-start max-[560px]:gap-2 max-[560px]:pt-[256px]">
        <style>{`@keyframes oasisThreeSpellsIn { 0% { opacity: 0; transform: translateY(18px) scale(0.92); } 100% { opacity: 1; transform: none; } }`}</style>
        <div className="text-center text-[15px] font-black uppercase tracking-[0.22em] text-amber-100 [text-shadow:0_0_14px_rgba(0,0,0,0.9)]">Choose a spell</div>
        <div className="flex w-full max-w-[720px] items-stretch justify-center gap-3 max-[560px]:flex-col max-[560px]:items-center">
          {state.offer.map((id, i) => (
            <button
              key={`${state.rounds}-${id}`}
              type="button"
              data-three-spells-card={id}
              onClick={() => choose(id)}
              className="pointer-events-auto flex w-[210px] flex-col overflow-hidden rounded-xl border-2 border-amber-200/60 bg-black/75 text-left shadow-[0_0_34px_rgba(251,191,36,0.35)] backdrop-blur-md transition hover:scale-[1.04] active:scale-95 max-[560px]:w-[min(320px,92vw)] max-[560px]:flex-row max-[560px]:items-center"
              style={{ animation: `oasisThreeSpellsIn 320ms ${i * 90}ms ease-out both` }}
            >
              <img src={`/ui/spellbook/tiles/${CARDS[id].tile}.gpt2.webp`} alt="" draggable={false} className="aspect-square w-full object-cover max-[560px]:h-16 max-[560px]:w-16" />
              <div className="p-3 max-[560px]:px-3 max-[560px]:py-1.5">
                <div className="text-[16px] font-black text-amber-50">{CARDS[id].title}</div>
                <div className="mt-1 text-[12px] font-semibold text-white/75">{CARDS[id].line}</div>
              </div>
            </button>
          ))}
        </div>
        <button type="button" data-three-spells-free="" onClick={freePlayNow} className="pointer-events-auto mt-1 rounded-md px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-white/70 underline decoration-dotted underline-offset-4 hover:text-white">
          Free play
        </button>
      </div>
    )
  }
  if (state.phase === 'casting' && state.chosen) {
    const left = state.endsAt === null ? null : Math.max(0, Math.ceil((state.endsAt - now) / 1000))
    return (
      <div data-three-spells-casting={state.chosen} className="pointer-events-none fixed inset-x-0 top-14 z-[calc(var(--z-hud)_+_6)] flex flex-col items-center gap-2 max-[560px]:top-[256px]">
        <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-black/60 px-4 py-1.5 backdrop-blur-sm">
          <span className="text-[13px] font-black text-amber-100">{CARDS[state.chosen].title}</span>
          {left !== null ? <span className="font-mono text-[13px] font-bold text-white">{left}s</span> : null}
          <button type="button" onClick={freePlayNow} className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/60 hover:text-white">Free play</button>
        </div>
        {state.chosen === 'random-sky' ? (
          <div data-three-spells-skies="" className="pointer-events-auto flex max-w-[94vw] flex-wrap justify-center gap-2 rounded-xl bg-black/60 p-2 backdrop-blur-sm">
            {SKY_CHOICES.map(sky => (
              <button key={sky.id} type="button" data-three-spells-sky={sky.id} onClick={() => pickSky(sky.id)}
                className={`overflow-hidden rounded-lg border-2 transition hover:scale-[1.06] active:scale-95 ${worldSky === sky.id ? 'border-amber-300' : 'border-white/20'}`}>
                <img src={skyPreviewPath(sky.id) ?? ''} alt="" draggable={false} className="h-14 w-28 object-cover max-[560px]:h-12 max-[560px]:w-[88px]" />
                <div className="px-1 py-0.5 text-[10px] font-bold text-amber-50">{sky.name}</div>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    )
  }
  if (state.phase === 'free') {
    return (
      <div className="pointer-events-none fixed inset-x-0 top-14 z-[calc(var(--z-hud)_+_6)] flex justify-center">
        <button type="button" data-three-spells-again="" onClick={() => restartThreeSpells()} title="Three spells to choose from again" className="pointer-events-auto rounded-full bg-black/45 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-amber-100/80 backdrop-blur-sm hover:bg-black/65 hover:text-amber-50">
          Three spells
        </button>
      </div>
    )
  }
  void SPELL_SECONDS
  return null
}
