// ░▒▓ COMBAT STANCE — how the player's own body and camera change while a weapon is armed ▓▒░
// The owner, 25 Nov: the crosshair sat on (behind) his big avatar's head; "in Fortnite... it's slightly shifted
// to the right"; "there's a machine gun spell, but there's no machine gun in my hand".
// - Height: the avatar's measured height (head bone) scales the third-person camera and the cast origin, so a
//   tall or a small avatar frames the same.
// - Armed (a combat spell or the machine gun): the camera slides over the right shoulder (Fortnite's framing:
//   the crosshair to the right of the head, not on it) and the body turns to where the camera looks. Unarmed it
//   stays centred, as the owner asked on 9 Nov.
// - The machine gun: a rifle (Quaternius Sci-Fi Essentials, CC0) in the right hand. It hangs on the raw hand bone
//   (the one the animations move), turned by the rest-pose difference between the raw bone and the VRM's
//   normalised one, so the grip is written once in the normalised frame (the same on every VRM: fingers along
//   -X, palm down). Its barrel tip is the muzzle the tracers start from.

import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { VRM } from '@pixiv/three-vrm'

import { useOasisStore } from '@/store/oasisStore'

// ── height ──
/** The height the camera constants were tuned for (top of the head, metres). */
export const REFERENCE_AVATAR_HEIGHT = 1.65
let avatarHeight = REFERENCE_AVATAR_HEIGHT

/** Top of the head above the feet, in the rest pose (head bone + a little for the skull). */
export function measureAvatarHeight(vrm: VRM): number {
  const head = vrm.humanoid?.getNormalizedBoneNode('head')
  if (!head) return REFERENCE_AVATAR_HEIGHT
  vrm.scene.updateMatrixWorld(true)
  const headY = head.getWorldPosition(new THREE.Vector3()).y - vrm.scene.getWorldPosition(new THREE.Vector3()).y
  const height = headY + 0.14
  return Number.isFinite(height) && height > 0.4 && height < 6 ? height : REFERENCE_AVATAR_HEIGHT
}

let avatarMeasured = false
export function setPlayerAvatarHeight(height: number): void { avatarHeight = height; avatarMeasured = true }
/** The player's own body has been loaded and measured (three spells waits for it before the cue). */
export function playerAvatarMeasured(): boolean { return avatarMeasured }
export function getPlayerAvatarHeight(): number { return avatarHeight }
/** The player's height over the reference, clamped: camera heights and offsets are multiplied by it. */
export function playerHeightScale(): number { return Math.max(0.6, Math.min(1.8, avatarHeight / REFERENCE_AVATAR_HEIGHT)) }

// ── death animations ──
/** Default knockout/death animation (Death 02 from UAL1 Pro, owner phone playtest 14 Dec 2026). */
export const DEFAULT_DEATH_CLIP = 'ualpro-1-Death02'
/** Alternate death animation (Death 01 from UAL1 Standard, fallback when Pro pack is absent). */
export const ALT_DEATH_CLIP = 'ual-death'
export const DEATH_CLIPS = new Set<string>([DEFAULT_DEATH_CLIP, ALT_DEATH_CLIP])

/** Pick the death clip for a knockout: defaults to Death 02 on first KO and alternates cleanly with Death 01. */
export function pickDeathClip(koIndex = 0): string {
  return Math.abs(Math.floor(koIndex)) % 2 === 0 ? DEFAULT_DEATH_CLIP : ALT_DEATH_CLIP
}

export interface KoClipState {
  activeClip: string | null
  koCount: number
  /** Pinned when DEFAULT_DEATH_CLIP fails to load so subsequent frames of the same KO do not retry it. */
  fallbackPinned: boolean
}

export const INITIAL_KO_CLIP_STATE: KoClipState = {
  activeClip: null,
  koCount: 0,
  fallbackPinned: false,
}

/** Resolve the combat pose clip for this frame, pinning the chosen death clip (or fallback) for the whole KO. */
export function resolveCombatPoseClip(
  state: KoClipState,
  pose: { down: boolean } | null,
  flinchClip: string,
): { state: KoClipState; clip: string | null } {
  if (!pose) {
    return {
      state: state.activeClip === null ? state : { ...state, activeClip: null },
      clip: null,
    }
  }
  if (!pose.down) {
    return {
      state: state.activeClip === flinchClip ? state : { ...state, activeClip: flinchClip },
      clip: flinchClip,
    }
  }
  if (state.activeClip && DEATH_CLIPS.has(state.activeClip)) {
    return { state, clip: state.activeClip }
  }
  const nextClip = state.fallbackPinned ? ALT_DEATH_CLIP : pickDeathClip(state.koCount)
  return {
    state: { activeClip: nextClip, koCount: state.koCount + 1, fallbackPinned: state.fallbackPinned },
    clip: nextClip,
  }
}

/** Pin the fallback death clip when DEFAULT_DEATH_CLIP fails to load for a body/build. */
export function markDeathClipFallback(state: KoClipState): KoClipState {
  return {
    ...state,
    activeClip: state.activeClip === DEFAULT_DEATH_CLIP ? ALT_DEATH_CLIP : state.activeClip,
    fallbackPinned: true,
  }
}

// ── armed & combat stances ──
export type ArmedKind = 'bolt' | 'melee' | 'gun' | null
export type StanceFamily = 'single-spell' | 'double-spell' | 'melee'
export type StancePhase = 'none' | 'entering' | 'holding' | 'exiting'

export interface CombatStanceSpec {
  family: StanceFamily
  enter: string
  /** Looping idle while standing armed (null = hold clamped end pose of `enter`). */
  idle: string | null
  exit: string
  cast: string
  castLoop: boolean
}

export interface ArmedStanceState {
  family: StanceFamily | null
  phase: StancePhase
  clip: string | null
  loop: boolean
  /** Jump straight to clip.duration (clamped guard end pose) when returning from an attack so hands never drop & re-raise. */
  startAtEnd: boolean
  startedAtMs: number
}

export const INITIAL_ARMED_STANCE: ArmedStanceState = {
  family: null,
  phase: 'none',
  clip: null,
  loop: false,
  startAtEnd: false,
  startedAtMs: 0,
}

/** Snappy fade-in for fast attack gestures (40 ms) so peak extension hits at 100% weight on every tap. */
export const GESTURE_FADE_IN_SECONDS = 0.04
/** Smooth return blend from an attack back into the clamped guard stance (80 ms). */
export const STANCE_HOLD_FADE_SECONDS = 0.08

/** Compute scaled playback speed and real wall-clock duration for a cast/melee gesture clip. */
export function computeGestureTiming(
  clipSeconds: number,
  requestedMs = 600,
): { timeScale: number; durationMs: number } {
  const safeSeconds = Number.isFinite(clipSeconds) && clipSeconds > 0 ? clipSeconds : 1
  const targetMs = Math.max(150, Number.isFinite(requestedMs) ? requestedMs : 600)
  const timeScale = Math.max(1, (safeSeconds * 1000) / targetMs)
  const durationMs = Math.min(2000, (safeSeconds / timeScale) * 1000)
  return { timeScale, durationMs }
}

const SINGLE_SPELL_STANCE: CombatStanceSpec = {
  family: 'single-spell',
  enter: 'ual-spell-enter',
  idle: 'ual-spell-idle',
  exit: 'ual-spell-exit',
  cast: 'ual-spell-shoot',
  castLoop: false,
}

const DOUBLE_SPELL_STANCE: CombatStanceSpec = {
  family: 'double-spell',
  enter: 'ualpro-1-Spell_Double_Enter',
  idle: 'ualpro-1-Spell_Double_Idle_Loop',
  exit: 'ualpro-1-Spell_Double_Exit',
  cast: 'ualpro-1-Spell_Double_Shoot_Loop',
  castLoop: false,
}

const KICK_STANCE: CombatStanceSpec = {
  family: 'melee',
  enter: 'ualpro-1-PunchKick_Enter',
  idle: null,
  exit: 'ualpro-1-PunchKick_Exit',
  cast: 'ualpro-1-Kick',
  castLoop: false,
}

const PUNCH_STANCE: CombatStanceSpec = {
  family: 'melee',
  enter: 'ualpro-1-PunchKick_Enter',
  idle: null,
  exit: 'ualpro-1-PunchKick_Exit',
  cast: 'ual-punch-jab',
  castLoop: false,
}

export function isMeleeSpell(spell: string | null | undefined): boolean {
  return spell === 'kick' || spell === 'punch' || spell === 'melee-kick' || spell === 'melee-punch'
}

export function armedWeaponForSpell(spell: string | null | undefined): ArmedKind {
  if (spell === 'machine-gun') return 'gun'
  if (spell === 'firebolt' || spell === 'lightning-bolt' || spell === 'ice-bolt') return 'bolt'
  if (isMeleeSpell(spell)) return 'melee'
  return null
}

export function armedWeapon(): ArmedKind {
  return armedWeaponForSpell(useOasisStore.getState().selectedSpellId)
}

/** Full stance & cast clip spec for spells with armed stances (null for unarmed or machine-gun). */
export function combatStanceFor(spell: string | null | undefined): CombatStanceSpec | null {
  switch (spell) {
    case 'firebolt':
    case 'ice-bolt':
      return SINGLE_SPELL_STANCE
    case 'lightning-bolt':
      return DOUBLE_SPELL_STANCE
    case 'kick':
    case 'melee-kick':
      return KICK_STANCE
    case 'punch':
    case 'melee-punch':
      return PUNCH_STANCE
    default:
      return null
  }
}

export function exitClipForStanceFamily(family: StanceFamily): string {
  if (family === 'single-spell') return SINGLE_SPELL_STANCE.exit
  if (family === 'double-spell') return DOUBLE_SPELL_STANCE.exit
  return KICK_STANCE.exit
}

/** All clip IDs needed by a spell's stance + cast so PlayerAvatar can preload them immediately on arm. */
export function stancePreloadClips(spell: string | null | undefined): string[] {
  const spec = combatStanceFor(spell)
  if (!spec) {
    const g = castGestureFor(spell ?? null)
    return g.clip ? [g.clip] : []
  }
  const clips = [spec.enter, spec.cast, spec.exit]
  if (spec.idle) clips.push(spec.idle)
  return clips
}

/** The body's gesture for a cast: single-hand fire/ice shoot, two-hand lightning blast, melee kick/jab, or gun recoil. */
export function castGestureFor(spell: string | null): { clip: string; loop: boolean } {
  const spec = combatStanceFor(spell)
  if (spec) return { clip: spec.cast, loop: spec.castLoop }
  if (spell === 'machine-gun') return { clip: 'ual-pistol-shoot', loop: true }
  return { clip: 'ual-spell-shoot', loop: false }
}

/** The old held aim pose (no longer held: kept so a body still in it is brought back to idle). */
export const GUN_AIM_CLIP = 'ual-pistol-aim'

/** Every cast/attack gesture clip: once its time passes with no cast running, hands back to stance or idle. */
export const CAST_GESTURE_CLIPS = new Set<string>([
  'ual-throw',
  'ual-punch-cross',
  'ual-punch-jab',
  'ualpro-1-Kick',
  'ual-spell-shoot',
  'ualpro-1-Spell_Double_Shoot_Loop',
  'ual-pistol-shoot',
  GUN_AIM_CLIP,
])

/** Every stance enter/hold/exit clip managed by stepArmedStance(). */
export const STANCE_CLIPS = new Set<string>([
  SINGLE_SPELL_STANCE.enter,
  SINGLE_SPELL_STANCE.idle!,
  SINGLE_SPELL_STANCE.exit,
  DOUBLE_SPELL_STANCE.enter,
  DOUBLE_SPELL_STANCE.idle!,
  DOUBLE_SPELL_STANCE.exit,
  KICK_STANCE.enter,
  KICK_STANCE.exit,
])

const DEFAULT_ENTER_MS = 550
const DEFAULT_EXIT_MS = 500

/**
 * Pure per-frame stance state machine for Fire/Ice single-hand, Lightning two-hand, and Kick/Punch melee spells.
 * - Standing armed: enter -> hold idle (or clamped enter guard for melee).
 * - Casting while armed: yields clip to cast gesture, remembers stance family so post-cast returns straight to hold.
 * - Moving / jumping / rolling / dancing / hit: resets immediately so normal walk/run/jump animations play cleanly.
 * - Disarming while standing: plays exit clip once -> returns to none (idle).
 */
export function stepArmedStance(
  prev: ArmedStanceState,
  input: {
    spellId: string | null
    standing: boolean
    inCast: boolean
    nowMs: number
    clipDurationMs?: (clipId: string) => number | null
  },
): ArmedStanceState {
  const spec = combatStanceFor(input.spellId)

  // Moving, airborne, rolling, hit, dancing, or sitting: never hold a standing stance.
  if (!input.standing) {
    if (prev.phase === 'none' && prev.family === null) return prev
    return { family: null, phase: 'none', clip: null, loop: false, startAtEnd: false, startedAtMs: input.nowMs }
  }

  // Actively playing a cast/attack gesture: yield the mixer slot to the cast, remembering our stance family.
  if (input.inCast) {
    const family = spec?.family ?? prev.family
    if (prev.phase === 'none' && prev.family === family && prev.clip === null) return prev
    return { family, phase: 'none', clip: null, loop: false, startAtEnd: false, startedAtMs: input.nowMs }
  }

  // Armed with a stance spell while standing still:
  if (spec) {
    // Switching stance family or freshly entering from unarmed/moving -> play enter clip once from t=0.
    if (prev.family !== spec.family || prev.phase === 'exiting') {
      return {
        family: spec.family,
        phase: 'entering',
        clip: spec.enter,
        loop: false,
        startAtEnd: false,
        startedAtMs: input.nowMs,
      }
    }
    // Just finished a cast/attack while staying armed in the same stance family -> straight back to holding!
    // For melee (idle === null), jump straight to the clamped raised-guard end pose of PunchKick_Enter so
    // hands never drop to idle and pop back up between punches or kicks.
    if (prev.phase === 'none') {
      return {
        family: spec.family,
        phase: 'holding',
        clip: spec.idle ?? spec.enter,
        loop: spec.idle !== null,
        startAtEnd: spec.idle === null,
        startedAtMs: input.nowMs,
      }
    }
    // Entering -> advance to looping hold idle once enter clip finishes.
    if (prev.phase === 'entering') {
      const enterMs = input.clipDurationMs?.(spec.enter) ?? DEFAULT_ENTER_MS
      if (input.nowMs - prev.startedAtMs >= enterMs) {
        return {
          family: spec.family,
          phase: 'holding',
          clip: spec.idle ?? spec.enter,
          loop: spec.idle !== null,
          startAtEnd: false,
          startedAtMs: input.nowMs,
        }
      }
    }
    return prev
  }

  // Disarmed while standing: play exit clip once, then clear back to normal idle.
  if (prev.family !== null && prev.phase !== 'exiting') {
    const exitClip = exitClipForStanceFamily(prev.family)
    return {
      family: prev.family,
      phase: 'exiting',
      clip: exitClip,
      loop: false,
      startAtEnd: false,
      startedAtMs: input.nowMs,
    }
  }
  if (prev.phase === 'exiting' && prev.clip) {
    const exitMs = input.clipDurationMs?.(prev.clip) ?? DEFAULT_EXIT_MS
    if (input.nowMs - prev.startedAtMs >= exitMs) {
      return { family: null, phase: 'none', clip: null, loop: false, startAtEnd: false, startedAtMs: input.nowMs }
    }
  }
  return prev
}

/** Minimum normalized clip progress before a repeat melee tap may restart the active swing.
 *  Punch_Jab peaks at 0.254 and holds full extension through ~0.42; queuing earlier taps preserves full reach under hitches. */
export const MELEE_RETRIGGER_MIN_PROGRESS = 0.45
/** Cap on queued follow-up melee swings so accepted rapid taps under frame hitches never drop without unbounded backlog. */
export const MAX_PENDING_MELEE = 4

export interface PendingMeleeGesture {
  spell: string
  clip: string
  timeScale: number
  durationMs: number
}

export interface GestureStanceController {
  readonly state: string
  readonly customAnimationId: string | null
  getClipDuration(animId: string): number | null
  isCustomOneShot(animId: string): boolean
  isCustomFinished(animId: string): boolean
  getCustomProgress(animId: string): number | null
  preloadClip(animId: string): Promise<boolean>
  transitionTo(
    state: 'idle' | 'custom',
    customAnimId?: string,
    options?: { loop?: boolean; timeScale?: number; restart?: boolean; fadeDuration?: number; startTime?: number },
  ): void
}

export interface GestureStanceRefs {
  gestureWindow: { clip: string; endsAtMs: number } | null
  pendingMelee: PendingMeleeGesture[]
  armedStance: ArmedStanceState
  stanceClipFailed: Set<string>
}

export function createGestureStanceRefs(): GestureStanceRefs {
  return {
    gestureWindow: null,
    pendingMelee: [],
    armedStance: INITIAL_ARMED_STANCE,
    stanceClipFailed: new Set<string>(),
  }
}

/**
 * Apply an incoming `oasis:cast-gesture` onto `controller`.
 * Preserves every accepted melee swing even under frame hitches:
 * - While the active melee clip is still running before peak extension (or already has queued follow-ups),
 *   appends the new swing to the FIFO queue instead of dropping an earlier accepted follow-up or clipping windup.
 * - If the active clip is finished and a follow-up is already queued, plays the oldest queued swing now and appends the new one.
 */
export function triggerCastGesture(
  controller: GestureStanceController,
  refs: GestureStanceRefs,
  detail: { spell: string; ms?: number },
  animNowMs: number,
): 'played' | 'queued' {
  const { clip } = castGestureFor(detail.spell)
  const seconds = controller.getClipDuration(clip) ?? 1
  const { timeScale, durationMs } = computeGestureTiming(seconds, detail.ms ?? 600)
  if (isMeleeSpell(detail.spell)) {
    // Discard pending swings from a previous melee spell if the player switched (e.g. Punch -> Kick) before the next frame.
    if (refs.pendingMelee.length > 0 && (refs.pendingMelee[0].spell !== detail.spell || refs.pendingMelee[0].clip !== clip)) {
      refs.pendingMelee.length = 0
    }
    const incoming: PendingMeleeGesture = { spell: detail.spell, clip, timeScale, durationMs }
    const progress = controller.getCustomProgress(clip)
    const unfinished = progress !== null && !controller.isCustomFinished(clip)
    if (unfinished && (progress < MELEE_RETRIGGER_MIN_PROGRESS || refs.pendingMelee.length > 0)) {
      if (refs.pendingMelee.length < MAX_PENDING_MELEE) refs.pendingMelee.push(incoming)
      return 'queued'
    }
    if (refs.pendingMelee.length > 0) {
      const next = refs.pendingMelee.shift()!
      if (refs.pendingMelee.length < MAX_PENDING_MELEE) refs.pendingMelee.push(incoming)
      refs.gestureWindow = { clip: next.clip, endsAtMs: animNowMs + next.durationMs }
      controller.transitionTo('custom', next.clip, {
        loop: false,
        timeScale: next.timeScale,
        restart: true,
        fadeDuration: GESTURE_FADE_IN_SECONDS,
      })
      return 'played'
    }
  } else {
    refs.pendingMelee.length = 0
  }
  refs.gestureWindow = { clip, endsAtMs: animNowMs + durationMs }
  controller.transitionTo('custom', clip, {
    loop: false,
    timeScale,
    restart: true,
    fadeDuration: GESTURE_FADE_IN_SECONDS,
  })
  return 'played'
}

/**
 * Per-frame reconciliation of active cast/melee gestures, queued follow-up melee swings, and standing armed stances.
 * - One-shot gestures expire solely on `controller.isCustomFinished` (mixer clock), never wall time.
 * - Queued melee swings launch immediately once the active swing completes on the mixer clock.
 * - `spellCastJustEnded` never transitions to `'idle'` while an unfinished one-shot gesture keeps `stanceInCast` true.
 */
export function stepCombatGestureAndStance(
  controller: GestureStanceController,
  refs: GestureStanceRefs,
  input: {
    selectedSpell: string | null
    playerSpellCasting: boolean
    spellCastJustEnded: boolean
    canStandBase: boolean
    animNowMs: number
    isControllerCurrent?: () => boolean
  },
): void {
  const stancePlaying = controller.state === 'custom' ? controller.customAnimationId : null
  const playingCastGesture = Boolean(stancePlaying && CAST_GESTURE_CLIPS.has(stancePlaying))

  if (refs.pendingMelee.length > 0 && (!input.canStandBase || input.selectedSpell !== refs.pendingMelee[0].spell)) {
    refs.pendingMelee.length = 0
  }

  let gestureExpired = false
  if (!input.playerSpellCasting && playingCastGesture && stancePlaying) {
    if (controller.isCustomOneShot(stancePlaying)) {
      gestureExpired = controller.isCustomFinished(stancePlaying)
    } else {
      if (refs.gestureWindow?.clip !== stancePlaying) {
        const fallbackMs = Math.min(2000, ((controller.getClipDuration(stancePlaying) ?? 1.2) * 1000) + 150)
        refs.gestureWindow = { clip: stancePlaying, endsAtMs: input.animNowMs + fallbackMs }
      }
      if (input.animNowMs >= refs.gestureWindow.endsAtMs) {
        gestureExpired = true
      }
    }
  } else if (!playingCastGesture) {
    refs.gestureWindow = null
  }

  if (gestureExpired && refs.pendingMelee.length > 0 && stancePlaying === refs.pendingMelee[0].clip) {
    const queued = refs.pendingMelee.shift()!
    refs.gestureWindow = { clip: queued.clip, endsAtMs: input.animNowMs + queued.durationMs }
    controller.transitionTo('custom', queued.clip, {
      loop: false,
      timeScale: queued.timeScale,
      restart: true,
      fadeDuration: GESTURE_FADE_IN_SECONDS,
    })
    gestureExpired = false
  }

  const stanceInCast = Boolean(input.playerSpellCasting) || (playingCastGesture && !gestureExpired)
  const stanceOtherCustom = Boolean(
    stancePlaying &&
    !STANCE_CLIPS.has(stancePlaying) &&
    !CAST_GESTURE_CLIPS.has(stancePlaying),
  )
  const stanceStanding = input.canStandBase && !stanceOtherCustom
  const nextStance = stepArmedStance(refs.armedStance, {
    spellId: input.selectedSpell,
    standing: stanceStanding,
    inCast: stanceInCast,
    nowMs: input.animNowMs,
    clipDurationMs: (clipId) => {
      const s = controller.getClipDuration(clipId)
      return s !== null ? s * 1000 : null
    },
  })
  refs.armedStance = nextStance

  if (nextStance.clip && !stanceInCast) {
    if (controller.state !== 'custom' || controller.customAnimationId !== nextStance.clip) {
      const clipDur = controller.getClipDuration(nextStance.clip)
      if (clipDur !== null) {
        refs.gestureWindow = null
        controller.transitionTo('custom', nextStance.clip, {
          loop: nextStance.loop,
          ...(nextStance.startAtEnd ? { startTime: clipDur, fadeDuration: STANCE_HOLD_FADE_SECONDS } : {}),
        })
      } else if (refs.stanceClipFailed.has(nextStance.clip)) {
        if ((gestureExpired && playingCastGesture) || (input.spellCastJustEnded && controller.state === 'custom')) {
          refs.gestureWindow = null
          controller.transitionTo('idle')
        }
      } else {
        const clipToLoad = nextStance.clip
        void controller.preloadClip(clipToLoad).then(ok => {
          if (!ok && (!input.isControllerCurrent || input.isControllerCurrent())) {
            refs.stanceClipFailed.add(clipToLoad)
          }
        })
      }
    }
  } else if (
    !stanceInCast && (
      (nextStance.phase === 'none' && stancePlaying && STANCE_CLIPS.has(stancePlaying)) ||
      (gestureExpired && playingCastGesture) ||
      (input.spellCastJustEnded && controller.state === 'custom')
    )
  ) {
    refs.gestureWindow = null
    controller.transitionTo('idle')
  }
}

// ── the gun ──
const RIFLE_URL = '/models/scifi-essentials/Gun_Rifle.gltf'
/** The rifle's barrel tip in its own space (its barrel runs along -X; the grip is at the origin). */
const RIFLE_MUZZLE: [number, number, number] = [-0.75, 0.13, 0]
/** In the normalised right hand: the hand's rest axes are the world's, fingers along -X, palm down. */
const GRIP_POSITION: [number, number, number] = [-0.06, -0.035, 0.01]
const GRIP_ROTATION: [number, number, number] = [0, 0, 0]
/**
 * The owner, 28 Nov, holding it: "rotated 180 degrees around the vertical axis... and 90 degrees wrong to the left
 * around the front-to-back axis". So the model turns half a turn about its own up axis (the barrel now points the
 * other way along its length), then a quarter turn to the right about that barrel axis. Applied to the model and
 * its muzzle together. Measured on a body (28 Nov, firing pose, the hand's world axes): the half turn was right
 * (the barrel along the body's forward), the quarter turn went the wrong way (the rifle's top pointed at the
 * ground, upside down): it is -90 degrees about the barrel.
 */
// 30 Nov, measured again in the shot's pose (now also the pose held while armed, standing and walking: the
// animation controller's upper-body hold) and seen in close-ups from the side: barrel back past the body, top down,
// a half turn about the rifle's side axis (its +Z). That half turn and the one above about its up axis make a half
// turn about the barrel, which cancels the barrel quarter turn: what is left is a quarter turn about the barrel.
const MODEL_FIX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
const RIFLE_SCALE = 0.85

let rifle: Promise<THREE.Object3D | null> | null = null
function loadRifle(): Promise<THREE.Object3D | null> {
  rifle ??= new Promise(resolve => {
    new GLTFLoader().load(RIFLE_URL, gltf => resolve(gltf.scene), undefined, () => { rifle = null; resolve(null) })
  })
  return rifle
}

let castingHand: THREE.Object3D | null = null

/** The animated palm is a visual anchor only. Aiming still uses castOrigin. */
export function getCastingHandWorld(out: THREE.Vector3) {
  return castingHand?.getWorldPosition(out) ?? null
}

let muzzle: THREE.Object3D | null = null
const _muzzle = new THREE.Vector3()

/** Where the held gun's barrel ends, in the world; null when no gun is in hand. */
export function getPlayerMuzzleWorld(out = _muzzle): THREE.Vector3 | null {
  if (!muzzle || !muzzle.parent) return null
  let visible = true
  for (let o: THREE.Object3D | null = muzzle; o; o = o.parent) if (!o.visible) { visible = false; break }
  if (!visible) return null
  muzzle.updateWorldMatrix(true, false)
  return muzzle.getWorldPosition(out)
}

// ── where the rifle points ──
// The owner, 5 Dec, on his own body (Vibedev, a VRM0): the rifle pointed back at him, across his body. The fix
// above was measured on a VRM1 body; a VRM0's hand bone has other axes, so a rifle turned with the hand points
// somewhere else on each body. Now it only sits in the hand: each frame its barrel is laid along where the shots
// go (the last round's landing point while firing, else the crosshair's line), its top up, on any body.
const SHOT_AIM_MS = 250
/** Beyond this angle from the body's forward (on the ground) the barrel is not swung through the body: it points ahead. */
const MAX_OFF_BODY_RAD = (75 * Math.PI) / 180
let lastShotPoint: THREE.Vector3 | null = null
let lastShotAt = 0
/** The machine gun's round landed here (MachineGunLayer): the rifle points at it for a moment. */
export function noteGunShot(point: THREE.Vector3): void {
  lastShotPoint = (lastShotPoint ?? new THREE.Vector3()).copy(point)
  lastShotAt = performance.now()
}
/** Where the rifle should point: the last round's landing point while firing, else `fallback` (the crosshair's line). */
export function gunAimPoint(fallback: THREE.Vector3): THREE.Vector3 {
  return lastShotPoint && performance.now() - lastShotAt < SHOT_AIM_MS ? lastShotPoint : fallback
}

/** A round's kick (the owner, 5 Dec: "only the shot part" per round, not the pistol clip's whole raise and settle). */
const RECOIL_PITCH_RAD = (5 * Math.PI) / 180
const RECOIL_BACK_M = 0.035
const RECOIL_MS = 70
/** How much of a round's kick is left at `now`: 1 at the shot, 0 after RECOIL_MS. */
export function gunKick(now: number): number {
  if (!lastShotPoint) return 0
  const t = (now - lastShotAt) / RECOIL_MS
  return t < 0 || t >= 1 ? 0 : (1 - t) * (1 - t)
}
/** When the last round was fired (performance.now()), 0 before any: for page checks. */
export function lastGunShotAt(): number { return lastShotAt }
const _kickQ = new THREE.Quaternion()
const _sideAxis = new THREE.Vector3(0, 0, 1)
const _grip = new THREE.Vector3()
const _aim = new THREE.Vector3()
const _bx = new THREE.Vector3()
const _by = new THREE.Vector3()
const _bz = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _basis = new THREE.Matrix4()
const _worldQ = new THREE.Quaternion()
const _parentQ = new THREE.Quaternion()
const _parentP = new THREE.Vector3()
const _parentS = new THREE.Vector3()

/**
 * The rifle's orientation in the world: its barrel (its own -X) along `aim`, its top (its own +Y) as near the world's
 * up as the barrel allows. A pure function of the two directions, for tests.
 */
export function rifleWorldQuaternion(aim: THREE.Vector3, out = new THREE.Quaternion()): THREE.Quaternion {
  _bx.copy(aim).normalize().negate()
  _bz.crossVectors(_bx, _up)
  if (_bz.lengthSq() < 1e-6) _bz.set(0, 0, 1) // straight up or down: any side will do
  _bz.normalize()
  _by.crossVectors(_bz, _bx).normalize()
  _basis.makeBasis(_bx, _by, _bz)
  return out.setFromRotationMatrix(_basis)
}

/** The barrel's direction from the grip to `target`, kept within MAX_OFF_BODY_RAD of the body's forward. */
export function rifleAimDirection(grip: THREE.Vector3, target: THREE.Vector3, bodyForward: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
  out.subVectors(target, grip)
  const flat = Math.hypot(out.x, out.z)
  const fwd = Math.hypot(bodyForward.x, bodyForward.z)
  if (out.lengthSq() < 1e-6 || flat < 1e-6 || fwd < 1e-6) return out.set(bodyForward.x, 0, bodyForward.z).normalize()
  const cos = (out.x * bodyForward.x + out.z * bodyForward.z) / (flat * fwd)
  if (cos < Math.cos(MAX_OFF_BODY_RAD)) return out.set(bodyForward.x, 0, bodyForward.z).normalize()
  return out.normalize()
}

/** A gun on the avatar's right hand; `set(true|false)` shows or hides it (the model loads once, on first show). */
/** Call while the VRM is still in its rest pose (before the first animation frame). */
export function createHeldGun(vrm: VRM): {
  set: (held: boolean) => void
  /** Each frame after the body's pose: lay the barrel towards `target` (world), never back through the body. */
  aim: (target: THREE.Vector3, bodyForward: THREE.Vector3) => void
  dispose: () => void
} {
  const holder = new THREE.Group()
  holder.name = 'held-gun'
  holder.visible = false
  // The model and its muzzle sit in one group carrying the orientation fix.
  const model = new THREE.Group()
  model.quaternion.copy(MODEL_FIX)
  holder.add(model)
  const tip = new THREE.Object3D()
  tip.position.set(...RIFLE_MUZZLE)
  model.add(tip)
  const hand = vrm.humanoid?.getRawBoneNode('rightHand') ?? null
  // This rig lives as long as the local avatar, even with no rifle equipped.
  // Spell_Simple_Shoot extends the left palm. Some rigs have no finger bones.
  const palm = vrm.humanoid?.getRawBoneNode('leftMiddleProximal') ?? vrm.humanoid?.getRawBoneNode('leftHand') ?? hand
  castingHand = palm
  const normHand = vrm.humanoid?.getNormalizedBoneNode('rightHand') ?? null
  if (hand) {
    // In the rest pose the normalised hand's frame is the one the grip is written in; the raw bone's differs per
    // model (axes, and a scale on some). Express the grip in the raw bone's frame once.
    vrm.scene.updateMatrixWorld(true)
    const rawQ = hand.getWorldQuaternion(new THREE.Quaternion())
    const normQ = normHand ? normHand.getWorldQuaternion(new THREE.Quaternion()) : vrm.scene.getWorldQuaternion(new THREE.Quaternion())
    const rawScale = hand.getWorldScale(new THREE.Vector3())
    const toRaw = rawQ.clone().invert().multiply(normQ)
    holder.quaternion.copy(toRaw).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...GRIP_ROTATION)))
    holder.position.set(...GRIP_POSITION).applyQuaternion(toRaw).divide(rawScale)
    holder.scale.set(RIFLE_SCALE / rawScale.x, RIFLE_SCALE / rawScale.y, RIFLE_SCALE / rawScale.z)
    hand.add(holder)
  }
  let loading = false
  return {
    set(held) {
      holder.visible = held
      muzzle = held ? tip : (muzzle === tip ? null : muzzle)
      if (!held || loading || model.children.length > 1) return
      loading = true
      // (The loaded scene is `loaded`: named `model` it hid the group above, and the copy went into the cached
      // glTF instead of the hand, so no rifle showed after 854d1ea5.)
      void loadRifle().then(loaded => {
        if (!loaded) { loading = false; return }
        const copy = loaded.clone(true)
        copy.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
        model.add(copy)
      })
    },
    aim(target, bodyForward) {
      if (!holder.visible || !holder.parent) return
      holder.updateWorldMatrix(true, false)
      holder.matrixWorld.decompose(_parentP, _parentQ, _parentS)
      _grip.copy(_parentP)
      rifleAimDirection(_grip, target, bodyForward, _aim)
      rifleWorldQuaternion(_aim, _worldQ)
      // Each round's kick: the muzzle jumps up and the rifle back into the hands, gone in about a round's time.
      const kick = gunKick(performance.now())
      if (kick > 0) _worldQ.multiply(_kickQ.setFromAxisAngle(_sideAxis, -RECOIL_PITCH_RAD * kick))
      _parentQ.invert()
      model.quaternion.copy(_parentQ).multiply(_worldQ)
      if (kick > 0) model.position.copy(_aim).multiplyScalar(-RECOIL_BACK_M * kick).applyQuaternion(_parentQ).divide(_parentS)
      else model.position.set(0, 0, 0)
    },
    dispose() {
      hand?.remove(holder)
      if (muzzle === tip) muzzle = null
      if (castingHand === palm) castingHand = null
    },
  }
}
