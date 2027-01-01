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

import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { SettingsContext } from '@/components/scene-lib'

import {
  CUE_MS,
  GROUND_CHOICE_IDS,
  SPELL_SECONDS,
  THREE_SPELLS_EVENTS,
  armThreeSpells,
  newPlacementToken,
  placementIsTheSpells,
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
import { SKY_BACKGROUNDS, isWorldOnlySky, skyPreviewPath } from '@/lib/sky-backgrounds'
import { ASSET_CATALOG } from '@/components/scene-lib/constants'
import { GROUND_PRESETS } from '@/lib/forge/ground-textures'
import { useOasisStore } from '@/store/oasisStore'
import { useInputManager } from '@/lib/input-manager'
import { hostedNotInBuild } from '@/lib/spellbook'
import { readMediaUploadsOn, useMediaUploadsOn } from '@/lib/media-uploads-client'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { questWorldKindNow, subscribeFirstQuests } from '@/lib/first-quests/state'
import { KitButton, useKitStyle } from '@/components/ui-kit'

/** An untimed spell's longest life (a window left open and forgotten). */
const UNTIMED_CAP_MS = 240_000
/** After an untimed spell's work is done: time to look at it before the next cards (the owner, 3 Dec: '5 to 10 s'). */
const SAVOR_MS = 8000
/** An untimed spell whose window never opened (refused, failed): the next cards after this long. */
const NEVER_BUSY_MS = 10_000
/** The row of skies with none picked: the next cards after this long. */
const SKY_PICK_MS = 45_000
/** The skies offered: the ones with a small picture to show (the generated five). */
const SKY_CHOICES = SKY_BACKGROUNDS.filter(s => !s.id.endsWith('_sky') && !isWorldOnlySky(s.id) && s.path?.startsWith('/skies/'))
/** GROUND_CHOICE_IDS that this Oasis still has (a preset taken out is not offered). */
const GROUND_CHOICES = GROUND_CHOICE_IDS.map(id => GROUND_PRESETS.find(p => p.id === id)).filter((p): p is NonNullable<typeof p> => Boolean(p))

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
  'kick': { title: 'Kick', line: 'Click to kick what is close. 15 seconds.', tile: 'kick' },
  'punch': { title: 'Punch', line: 'Click to throw a jab. 15 seconds.', tile: 'punch' },
  'sky-leap': { title: 'Powerjump', line: 'Space again in the air. 20 seconds.', tile: 'sky-leap' },
  'brush-wand': { title: 'Brush wand', line: 'Paint in the air. 60 seconds.', tile: 'brush-wand' },
  'random-object': { title: 'Something unexpected', line: 'A surprise thing: tap where it goes.', tile: 'catalog-place' },
  'random-sky': { title: 'A new sky', line: 'Pick the sky over everyone.', tile: 'sky-background' },
  'change-ground': { title: 'Change the ground', line: 'Pick the ground under everyone.', tile: 'ground-texture' },
  'portal-create': { title: 'A portal', line: 'Open a door to another world.', tile: 'portal-create' },
  'text-to-3d': { title: 'Say it, see it built', line: 'Type a thing; watch it come together.', tile: 'text-to-3d' },
  'text-3d': { title: 'Words in 3D', line: 'Write something huge.', tile: 'text-3d' },
  'own-media': { title: 'Your own picture', line: 'Put up a picture, a video or a sound.', tile: 'own-image-upload' },
  'browser': { title: 'A browser window', line: 'A real web page, in the world.', tile: 'browser' },
}

const SPELLBOOK_ID: Partial<Record<PoolSpellId, string>> = { 'own-media': 'own-image-upload' }

/** A phone held sideways (Hacker, 11 Dec: the rail lay over the left card, DASH and SELECT over the right one): the cards
 *  share the room between the two, with a low picture so title, line and Free play fit the height. The rail ends at 104 px,
 *  and at 156 px on a screen wider than 700. "Cast a spell" would lie on the left card: it waits until a card is chosen. */
const SIDEWAYS_CARDS_CSS = `
@media (max-height: 480px) and (min-width: 561px) {
  [data-three-spells] { padding-left: 112px; padding-right: 144px; gap: 6px; }
  [data-three-spells] [data-three-spells-card],
  [data-three-spells] [data-three-spells-free] { flex: 1 1 0; min-width: 0; max-width: 210px; }
  [data-three-spells] [data-three-spells-card] img,
  [data-three-spells] [data-three-spells-free] [data-free-play-art] { aspect-ratio: auto; height: 27vh; }
  [data-three-spells] [data-three-spells-card] > div,
  [data-three-spells] [data-three-spells-free] > div:last-child { padding: 6px 8px 8px; }
  [data-three-spells] [data-three-spells-card] > div > div:first-child,
  [data-three-spells] [data-three-spells-free] > div:last-child > div:first-child { font-size: 13px; line-height: 16px; }
  [data-three-spells] [data-three-spells-card] > div > div:last-child,
  [data-three-spells] [data-three-spells-free] > div:last-child > div:last-child { font-size: 11px; line-height: 14px; }
  [data-spells-nudge] { visibility: hidden; }
}
@media (max-height: 480px) and (min-width: 701px) { [data-three-spells] { padding-left: 168px; } }`

/** The bars (the chosen spell's title/seconds/Next, the row of skies, the small "Three spells" button): the black glass in the
 *  other looks, the Forged gold plate edge in Forged. Their buttons are kit buttons, kept slim so a bar stays one thumb high. */
const BAR_CSS = `
[data-three-spells-bar][data-kit-style="forged"] { border: 3px solid transparent; border-image: url(/ui/rail/plate-gold.png) 46 / 14px / 2px stretch; border-radius: 0; background: linear-gradient(180deg, rgba(14,15,20,0.96), rgba(8,9,13,0.98)); backdrop-filter: none; box-shadow: 0 8px 26px rgba(0,0,0,0.6); }
@media (pointer: coarse) { [data-three-spells-idle][data-object-selected] { display: none; } }
/* The narrowest phones have no room between Menu and Fullscreen: one row lower, right of the rail and left of the frame counter (Anorakdev, 27 Dec). That is the quest card's place, so it waits while one stands (Merge Goat). */
@media (max-width: 370px) {
  [data-three-spells-idle] { top: 58px !important; padding-right: 72px !important; }
  :root:has([data-first-quests]) [data-three-spells-idle] { display: none; }
}
[data-three-spells-bar] .kit-btn { padding: 6px 14px 5px; font-size: 11px; letter-spacing: 0.1em; white-space: nowrap; }
@media (max-width: 560px) { [data-three-spells-bar] .kit-btn { padding: 5px 9px 4px; font-size: 10px; letter-spacing: 0.06em; } }
/* A short upright phone (481 to 699 px tall): the sky and ground choosers are one swipeable strip on the left, ending 116 px short of the right edge, so they never stand on the stick (the dock steps aside) or on the Jump / Dash column (Merge Kid, a236361: the bottom row covered Dash and Jump at 320x568). */
@media (max-width: 560px) and (min-height: 481px) and (max-height: 699px) {
  [data-three-spells-skies], [data-three-spells-grounds] { display: flex !important; flex-wrap: nowrap !important; justify-content: flex-start !important; align-self: flex-start; margin-left: 8px; width: calc(100vw - 124px); max-width: calc(100vw - 124px) !important; overflow-x: auto; overflow-y: hidden; pointer-events: auto; -webkit-overflow-scrolling: touch; overscroll-behavior-x: contain; }
  [data-three-spells-skies] > button, [data-three-spells-grounds] > button { flex: none; }
}
/* Under 640 px the strip stands on its own just above the stick (bottom 144 px: the stick's top is 136 px up), so it never depends on how tall the rail above it is (Merge Kid, 1380a45: at 320x500 the fixed spot crossed the stick). Under 548 the bar moves to the top right of the rail to make room, and under 533 the strip's first tile starts right of the rail's plates (swiping brings the rest into view). */
@media (max-width: 560px) and (min-height: 481px) and (max-height: 639px) {
  [data-three-spells-skies], [data-three-spells-grounds] { position: fixed; left: 8px; bottom: 144px; margin-left: 0; align-self: auto; }
}
@media (max-width: 560px) and (min-height: 481px) and (max-height: 547px) { [data-three-spells-casting] { top: 60px !important; } }
@media (max-width: 560px) and (min-height: 481px) and (max-height: 532px) { [data-three-spells-skies], [data-three-spells-grounds] { padding-left: 104px !important; } }`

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
  setMediaUploads(await readMediaUploadsOn())
}

/** The placement the random-object spell issued: only that exact pending counts as the cast (a cancel and a fresh placement of the same model does not). */
let issuedToken: string | null = null

function castPoolSpell(id: PoolSpellId): void {
  const store = useOasisStore.getState()
  if (id === 'random-object') {
    const choices = ASSET_CATALOG.filter(a => a.path && a.defaultScale)
    const pick = choices[Math.floor(Math.random() * choices.length)]
    issuedToken = pick ? newPlacementToken() : null
    if (pick) store.enterPlacementMode({ spellToken: issuedToken ?? undefined, type: 'catalog', catalogId: pick.id, name: pick.name, path: pick.path, defaultScale: pick.defaultScale })
    return
  }
  if (id === 'random-sky' || id === 'change-ground') return // the row of skies (or grounds) does it
  window.dispatchEvent(new CustomEvent('oasis:cast-spell', { detail: { spellId: SPELLBOOK_ID[id] ?? id } }))
}

/** The spell's time is over: take it away (the hand empties, a placement or a brush panel closes). */
function endPoolSpell(id: PoolSpellId | null): void {
  const store = useOasisStore.getState()
  store.cancelPlacement()
  if (id === 'brush-wand') store.setPaintBrushPanelOpen(false)
  // Every card that opens a spell window, not only the craft one (Merge Kid, 11 Dec: Next from a portal left its window
  // and its input layer open behind the new cards). One still waiting to open is dropped too (open-spelltab-soon).
  if (id && WINDOW_LAYER[id]) window.dispatchEvent(new Event('oasis:close-spelltabs'))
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
  const worldGround = useOasisStore(s => s.groundPresetId)
  // The selected object's tool plates hang in the top-right corner: a phone's small Three spells plate gives way while they are up (Hipster, 14 Dec).
  const { worldReadOnly } = useContext(SettingsContext)
  const objectSelected = useOasisStore(s => Boolean(s.selectedObjectId)) && !worldReadOnly
  const kitLook = useKitStyle()
  // Only in an open world (first-quests questWorldKindNow): while a world is still arriving (a portal's held load shows
  // the old world's things; Merge Kid on cb56c2c1) and in a Google Form or slide-deck world (Anorakdev, 14 Dec) there is
  // no cue, no shake, no cards, no bar and no Three spells button; a round in cue or choosing waits and shows again once
  // an ordinary world has arrived.
  const worldKind = useSyncExternalStore(subscribeFirstQuests, questWorldKindNow, () => 'loading' as const)
  const worldOpen = worldKind === 'open'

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
    if (state.phase !== 'cue' || !worldOpen) return
    const canvas = document.getElementById('uploader-canvas')
    const shake = canvas?.animate([
      { transform: 'translate(0, 0)' }, { transform: 'translate(-10px, 6px)' }, { transform: 'translate(9px, -7px)' },
      { transform: 'translate(-6px, -4px)' }, { transform: 'translate(4px, 5px)' }, { transform: 'translate(0, 0)' },
    ], { duration: CUE_MS, easing: 'ease-out' })
    const timer = window.setTimeout(() => { void newRound() }, CUE_MS)
    // Left the open world mid-cue (a portal): the shake stops at once and the cue waits for the next open world.
    return () => { window.clearTimeout(timer); shake?.cancel() }
  }, [state.phase, newRound, worldOpen])

  // Arrived in a Google Form or slide-deck world while a spell was on: it ends there (its tool is not left armed out of
  // sight); the next cards wait unseen for the next ordinary world.
  useEffect(() => {
    if (worldKind !== 'quiet' || state.phase !== 'casting' || roundPending.current) return
    endPoolSpell(getThreeSpells().chosen)
    void newRound()
  }, [worldKind, state.phase, newRound])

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
      if (chosen === 'random-sky' || chosen === 'change-ground') {
        // Time to look at the picked sky or ground (another pick starts it again) before the next cards.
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
    const onOwnPlaced = (event: Event) => {
      const token = (event as CustomEvent<{ spellToken?: string | null }>).detail?.spellToken
      if (chosen === 'random-object' && !castSent.current && placementIsTheSpells(issuedToken, token)) { castSent.current = true; track(THREE_SPELLS_EVENTS.cast, { spellId: chosen }) }
    }
    window.addEventListener('oasis:own-placed', onOwnPlaced)
    const onOwnStroke = () => { if (chosen === 'brush-wand' && !castSent.current) { castSent.current = true; track(THREE_SPELLS_EVENTS.cast, { spellId: chosen }) } }
    window.addEventListener('oasis:own-stroke', onOwnStroke)
    const onBolt = () => { if (!castSent.current) { castSent.current = true; track(THREE_SPELLS_EVENTS.cast, { spellId: chosen }) } }
    window.addEventListener('oasis:spell-cast', onBolt)
    return () => { window.clearInterval(tick); offCasting(); window.removeEventListener('oasis:spell-cast', onBolt); window.removeEventListener('oasis:own-stroke', onOwnStroke); window.removeEventListener('oasis:own-placed', onOwnPlaced) }
  }, [state.phase, state.chosen, newRound])

  // Cards up: the mouse is free to click them (the owner, 3 Dec: he had to press Esc first).
  useEffect(() => {
    if (state.phase === 'choosing' && worldOpen && document.pointerLockElement) document.exitPointerLock()
  }, [state.phase, state.rounds, worldOpen])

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
  const pickGround = (presetId: string) => {
    useOasisStore.getState().setGroundPreset(presetId)
    skyPickedAt.current = Date.now()
    if (!castSent.current) { castSent.current = true; track(THREE_SPELLS_EVENTS.cast, { spellId: 'change-ground' }) }
  }
  /** Enough of this one (the owner, 9 Dec: "so I don't have to wait until that one times out"): what its end does, now. */
  const nextSpell = () => {
    if (roundPending.current) return
    endPoolSpell(getThreeSpells().chosen)
    void newRound()
  }
  const freePlayNow = () => {
    endPoolSpell(getThreeSpells().chosen)
    freePlay()
    track(THREE_SPELLS_EVENTS.free)
  }

  if (!enabled || !worldOpen) return null
  if (state.phase === 'cue') {
    return <div data-three-spells-cue="" className="pointer-events-none fixed inset-0 z-[calc(var(--z-hud)_+_20)] bg-white" style={{ animation: `oasisThreeSpellsFlash ${CUE_MS}ms ease-out forwards` }}>
      <style>{`@keyframes oasisThreeSpellsFlash { 0% { opacity: 0.85; } 100% { opacity: 0; } }`}</style>
    </div>
  }
  if (state.phase === 'choosing') {
    const cardCls = 'pointer-events-auto flex w-[210px] flex-1 max-w-[210px] flex-col overflow-hidden rounded-xl border-2 border-amber-200/60 bg-black/75 text-left shadow-[0_0_34px_rgba(251,191,36,0.35)] backdrop-blur-md transition hover:scale-[1.04] active:scale-95 max-[560px]:w-[min(320px,92vw)] max-[560px]:max-w-none max-[560px]:min-h-[80px] max-[560px]:flex-none max-[560px]:flex-row max-[560px]:items-center'
    return (
      <div data-three-spells="" className="pointer-events-none fixed inset-0 z-[calc(var(--z-hud)_+_20)] flex flex-col items-center justify-center gap-3 px-3 max-[560px]:gap-2 max-[560px]:py-14">
        <style>{`@keyframes oasisThreeSpellsIn { 0% { opacity: 0; transform: translateY(18px) scale(0.92); } 100% { opacity: 1; transform: none; } }${SIDEWAYS_CARDS_CSS}`}</style>
        <div className="text-center text-[15px] font-black uppercase tracking-[0.22em] text-amber-100 [text-shadow:0_0_14px_rgba(0,0,0,0.9)]">Choose a spell</div>
        <div className="flex w-full max-w-[920px] items-stretch justify-center gap-3 max-[560px]:flex-col max-[560px]:items-center max-[560px]:gap-2">
          {state.offer.map((id, i) => (
            <button
              key={`${state.rounds}-${id}`}
              type="button"
              data-three-spells-card={id}
              onClick={() => choose(id)}
              className={cardCls}
              style={{ animation: `oasisThreeSpellsIn 320ms ${i * 90}ms ease-out both` }}
            >
              <img src={`/ui/spellbook/tiles/${CARDS[id].tile}.gpt2.webp`} alt="" draggable={false} className="aspect-square w-full object-cover max-[560px]:h-16 max-[560px]:w-16 max-[560px]:shrink-0" />
              <div className="p-3 max-[560px]:px-3 max-[560px]:py-1.5">
                <div className="text-[16px] font-black text-amber-50">{CARDS[id].title}</div>
                <div className="mt-1 text-[12px] font-semibold text-white/75">{CARDS[id].line}</div>
              </div>
            </button>
          ))}
          <button
            type="button"
            data-three-spells-free=""
            onClick={freePlayNow}
            className={cardCls}
            style={{ animation: 'oasisThreeSpellsIn 320ms 270ms ease-out both' }}
          >
            <img
              data-free-play-art=""
              src="/ui/spellbook/tiles/free-play.webp"
              alt=""
              draggable={false}
              className="aspect-square w-full object-cover max-[560px]:h-16 max-[560px]:w-16 max-[560px]:shrink-0"
            />
            <div className="p-3 max-[560px]:px-3 max-[560px]:py-1.5">
              <div className="text-[16px] font-black text-amber-50">Free Play</div>
              <div className="mt-1 text-[12px] font-semibold text-white/75">Explore freely. Open all spells anytime.</div>
            </div>
          </button>
        </div>
      </div>
    )
  }
  if (state.phase === 'casting' && state.chosen) {
    // Above the phone's look surface (hud+10), which covers the whole screen and took every tap meant for this bar (Hacker,
    // 11 Dec). Only its buttons take taps, so a look drag can start on the title, the countdown or a gap. The same for the
    // small 'Three spells' button below. On a phone held sideways it starts right of the rail.
    const left = state.endsAt === null ? null : Math.max(0, Math.ceil((state.endsAt - now) / 1000))
    return (
      <div data-three-spells-casting={state.chosen} className="pointer-events-none fixed inset-x-0 top-14 z-[calc(var(--z-hud)_+_12)] flex flex-col items-center gap-2 max-[560px]:top-[256px] max-[560px]:[@media(min-height:640px)]:top-[312px] [@media(max-height:480px)]:top-2 [@media(max-height:480px)]:pl-[112px] [@media(max-height:480px)_and_(pointer:coarse)]:pr-[360px]">
        <style>{BAR_CSS}</style>
        <div data-three-spells-bar="" data-kit-style={kitLook} className="flex max-w-[calc(100vw-16px)] flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-[22px] bg-black/60 px-4 py-1.5 backdrop-blur-sm max-[560px]:gap-x-2 max-[560px]:px-2.5 data-[kit-style=forged]:py-1 max-[560px]:[@media(min-height:481px)_and_(max-height:639px)]:ml-[104px] max-[560px]:[@media(min-height:481px)_and_(max-height:639px)]:max-w-[calc(100vw-112px)]">
          <span className="whitespace-nowrap text-[13px] font-black text-amber-100 max-[560px]:text-[12px]">{CARDS[state.chosen].title}</span>
          {left !== null ? <span className="font-mono text-[13px] font-bold text-white">{left}s</span> : null}
          <KitButton variant="primary" data-three-spells-next="" onClick={nextSpell} title="Three new spells to choose from, now" className="pointer-events-auto">Next spell</KitButton>
          <KitButton onClick={freePlayNow} className="pointer-events-auto">Free play</KitButton>
        </div>
        {state.chosen === 'random-sky' ? (
          <div data-three-spells-skies="" data-three-spells-bar="" data-kit-style={kitLook} className="flex max-w-[94vw] flex-wrap justify-center gap-2 rounded-xl bg-black/60 p-2 backdrop-blur-sm">
            {SKY_CHOICES.map(sky => (
              <button key={sky.id} type="button" data-three-spells-sky={sky.id} onClick={() => pickSky(sky.id)}
                className={`pointer-events-auto overflow-hidden rounded-lg border-2 transition hover:scale-[1.06] active:scale-95 ${worldSky === sky.id ? 'border-amber-300' : 'border-white/20'}`}>
                <img src={skyPreviewPath(sky.id) ?? ''} alt="" draggable={false} className="h-14 w-28 object-cover max-[560px]:h-12 max-[560px]:w-[88px] max-[360px]:h-10 max-[360px]:w-[72px] [@media(max-height:480px)]:h-12 [@media(max-height:480px)]:w-[88px]" />
                <div className="px-1 py-0.5 text-[10px] font-bold text-amber-50">{sky.name}</div>
              </button>
            ))}
          </div>
        ) : null}
        {state.chosen === 'change-ground' ? (
          <div data-three-spells-grounds="" data-three-spells-bar="" data-kit-style={kitLook} className="flex max-w-[94vw] flex-wrap justify-center gap-2 rounded-xl bg-black/60 p-2 backdrop-blur-sm [@media(max-height:480px)]:pointer-events-auto [@media(max-height:480px)]:grid [@media(max-height:480px)]:max-h-[calc(100dvh-96px)] [@media(max-height:480px)]:grid-cols-3 [@media(max-height:480px)]:gap-1 [@media(max-height:480px)]:overflow-y-auto [@media(max-height:480px)]:p-1 max-[560px]:grid max-[560px]:grid-cols-4 max-[560px]:gap-1 max-[560px]:p-1 [@media(max-height:480px)_and_(pointer:coarse)]:fixed [@media(max-height:480px)_and_(pointer:coarse)_and_(orientation:landscape)]:bottom-2 [@media(max-height:480px)_and_(pointer:coarse)_and_(orientation:landscape)]:left-[136px] [@media(max-height:480px)_and_(pointer:coarse)_and_(orientation:landscape)]:max-w-[calc(100vw-328px)] [@media(max-height:480px)_and_(pointer:coarse)_and_(orientation:landscape)]:!grid-cols-[repeat(4,minmax(0,64px))] [@media(max-height:480px)_and_(pointer:coarse)_and_(orientation:portrait)]:bottom-[144px] [@media(max-height:480px)_and_(pointer:coarse)_and_(orientation:portrait)]:left-1 [@media(max-height:480px)_and_(pointer:coarse)_and_(orientation:portrait)]:max-w-none [@media(max-height:480px)_and_(pointer:coarse)_and_(orientation:portrait)]:!grid-cols-[repeat(4,44px)]">
            {/* A phone held sideways has a 195 px lane between the rail and the thumb zone (Merge Kid on 882e5172: eight labelled
                tiles stacked one per row, the last ones off the screen): there the eight grounds are a 3 by 3 grid of
                pictures, their names on the buttons, and the grid scrolls if a screen is shorter still. An upright phone up to
                560 px wide (Merge Kid on d3064ff1: at 320x568 two labelled columns ran past the bottom) has them as two rows
                of four pictures. On a touch phone held sideways (Merge Kid on 73f78730: at 540x320 the lane between the
                rail and the right-hand buttons left about 15 px per picture) the grounds leave that lane: they are a band of
                two rows of four along the bottom, between the joystick (to 132 px) and the Jump and Dash row (from 188 px
                off the right), each picture at least 44 px. A short touch phone held upright (Merge Kid on 2cab6913: 320x480, where
                that band had no width) has them as two rows of four 44 px pictures above the joystick, left of the
                right-hand buttons and below the rail. */}
            {GROUND_CHOICES.map(ground => (
              <button key={ground.id} type="button" data-three-spells-ground={ground.id} aria-label={ground.name} title={ground.name} onClick={() => pickGround(ground.id)}
                className={`pointer-events-auto overflow-hidden rounded-lg border-2 transition hover:scale-[1.06] active:scale-95 ${worldGround === ground.id ? 'border-amber-300' : 'border-white/20'}`}>
                <img src={`/ground/thumbs/${ground.id}.webp`} alt="" draggable={false} className="h-14 w-28 object-cover max-[560px]:h-[52px] max-[560px]:w-[64px] [@media(max-height:480px)]:h-[50px] [@media(max-height:480px)]:w-[50px] [@media(max-height:480px)_and_(pointer:coarse)_and_(orientation:landscape)]:!h-[44px] [@media(max-height:480px)_and_(pointer:coarse)_and_(orientation:portrait)]:!h-[40px] [@media(max-height:480px)_and_(pointer:coarse)]:!w-full" />
                <div className="px-1 py-0.5 text-[10px] font-bold text-amber-50 max-[560px]:hidden [@media(max-height:480px)]:hidden">{ground.name}</div>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    )
  }
  if (state.phase === 'free') {
    // A phone's top row is the Menu row: the plate stands just left of the Fullscreen plate (8 px from the top like Menu), never in the middle of the
    // screen where it covered the selection plates. On a touch screen it gives way while an object is selected (BAR_CSS); a desktop keeps it.
    return (
      <div data-three-spells-idle="" data-phone-hud-chrome="" data-object-selected={objectSelected ? '' : undefined} className="pointer-events-none fixed inset-x-0 top-14 z-[calc(var(--z-hud)_+_12)] flex justify-center max-[700px]:top-2 max-[700px]:justify-end max-[700px]:pr-[136px] [@media(max-height:480px)_and_(pointer:coarse)]:top-2 [@media(max-height:480px)_and_(pointer:coarse)]:justify-end [@media(max-height:480px)_and_(pointer:coarse)]:pr-[136px]">
        <style>{BAR_CSS}</style>
        <div data-three-spells-bar="" data-kit-style={kitLook} className="rounded-full bg-black/45 px-1.5 py-0.5 backdrop-blur-sm data-[kit-style=forged]:p-1">
          <KitButton data-three-spells-again="" onClick={() => restartThreeSpells()} title="Three spells to choose from again" className="pointer-events-auto">Three spells</KitButton>
        </div>
      </div>
    )
  }
  void SPELL_SECONDS
  return null
}
