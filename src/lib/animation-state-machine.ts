// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// ANIMATION STATE MACHINE — Character animation transitions
// ─═̷─═̷─ॐ─═̷─═̷─ Idle → Walk → Run → any custom animation ─═̷─═̷─ॐ─═̷─═̷─
//
// Used by both PlayerAvatar and VRM catalog characters.
// Each character gets its own AnimationController instance.
// The controller owns the mixer, clips, active action, and transition logic.
//
// States:
//   idle   — breathing/standing still (default)
//   walk   — slow movement
//   run    — fast movement
//   custom — any animation from the library (dance, combat, emote)
//
// Transitions are crossfaded over a configurable duration.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import * as THREE from 'three'
import type { VRM } from '@pixiv/three-vrm'
import { loadAnimationClip, retargetClipForVRM, retargetUALClipForVRM, isUALAnimation, getClipTravel } from './forge/animation-library'
import { buildAuthoredClip, isAuthoredClip } from './forge/authored-clips'
import { locomotionClipId, mixamoGaitsAvailable } from './forge/locomotion-set'
import { measureStrideSpeed, pickGait, strideContacts, strideTimeScale, type Gait } from './forge/stride-speed'
import { MOVE_CLIPS, MOVE_CLIP_IDS, type MoveSide } from './forge/move-side'
import { PlayerStride } from './forge/player-stride'

// ═══════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════

export type AnimState = 'idle' | 'walk' | 'run' | 'sprint' | 'custom'

export interface AnimationControllerConfig {
  gaitSource?: 'local' | 'remote'
  crossfadeDuration?: number  // seconds, default 0.3
  walkSpeedThreshold?: number // velocity magnitude below which we idle
  runSpeedThreshold?: number  // velocity magnitude above which we run
  sprintSpeedThreshold?: number // velocity above which we sprint
  runTimeScale?: number       // animation playback speed for run (default 1)
  sprintTimeScale?: number    // animation playback speed for sprint (default 1)
  playerStride?: boolean      // only the locally controlled body, with an explicit gait
}

const DEFAULT_CONFIG: Required<AnimationControllerConfig> = {
  gaitSource: 'local',
  crossfadeDuration: 0.3,
  walkSpeedThreshold: 0.5,
  runSpeedThreshold: 3.0,
  sprintSpeedThreshold: 7.0,
  runTimeScale: 1,
  sprintTimeScale: 1,
  playerStride: false,
}

// ═══════════════════════════════════════════════════════════════════════════
// ANIMATION CONTROLLER — one per character
// ═══════════════════════════════════════════════════════════════════════════

/** The jog's lean clips (UAL1 Pro), by the side it leans to. */
const LEAN_CLIPS = { left: 'ualpro-1-Jog_Fwd_LeanL_Loop', right: 'ualpro-1-Jog_Fwd_LeanR_Loop' } as const

/** The bones an upper-body hold sets: the upper body and both arms. */
/** An upper-body hold's weight against the body's clip (1): the arms blend 98% to the hold. */
const UPPER_HOLD_WEIGHT = 50
// The spine, chest and neck too: the shot's arms point ahead only with its twist of the upper body (measured 30 Nov:
// the arm tracks alone held the rifle backwards). The hips and legs stay with the walk.
const UPPER_HOLD_BONES = ['spine', 'chest', 'upperChest', 'neck', 'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand'] as const

export class AnimationController {
  private mixer: THREE.AnimationMixer
  private vrm: VRM
  private readonly playerStride: PlayerStride | null
  private config: Required<AnimationControllerConfig>
  private vrmCacheKey: string  // unique per VRM skeleton (prevents cross-avatar cache poisoning)

  // Clip cache (loaded + retargeted)
  private clips: Map<string, THREE.AnimationClip> = new Map()
  private loadingClips: Set<string> = new Set()
  /** A clip being loaded: a second caller waits for the same load instead of getting null. */
  private loadingPromises: Map<string, Promise<THREE.AnimationClip | null>> = new Map()
  /** Ground speed of walk / run / sprint on this body (stride-speed.ts), metres a second. */
  private naturalSpeeds: Map<string, number> = new Map()
  /** When the feet come down in walk / run / sprint (fractions of each loop): the footstep sounds play then. */
  private contacts: Map<string, number[]> = new Map()
  private stepClock: { action: THREE.AnimationAction | null; last: number } = { action: null, last: 0 }

  // State
  private currentState: AnimState = 'idle'
  private currentAction: THREE.AnimationAction | null = null
  private customAnimId: string | null = null
  private disposed = false
  // Root motion (see consumeRootMotion): the hips' place when a dance was cut short, handed over
  // to the character's position as that dance fades out.
  /**
   * Root motion is for dances the owner of this controller started on purpose. Off (the default: remote
   * players, and custom clips such as a spell cast or the mana recharge), a clip moves the hips but never
   * the character.
   */
  public rootMotionEnabled = false
  private rootAbsorb: { x: number; z: number; givenX: number; givenZ: number; age: number } | null = null
  private transitionGeneration = 0  // increments on each transition, prevents stale async callbacks

  // Ready flag — true when at least idle clip is loaded
  public ready = false

  /**
   * Jogging into a turn (the owner, 26 Nov: "we have jog forward lean right and lean left... maybe those could be
   * implemented"): while a side is set, the run state plays that side's lean clip (UAL1 Pro, CC0), paced like the run.
   */
  private lean: 'left' | 'right' | null = null
  /** Armed, moving other than forward (setMoveSide): walk, run and sprint play that way's directional clip. */
  private moveSide: MoveSide | null = null
  /** An upper-body hold over whatever plays (setUpperHold): the arms kept in one frame of a clip. */
  private upperHold: { animId: string; action: THREE.AnimationAction | null; weight: number; on: boolean } | null = null
  private playingRunClip: string | null = null

  constructor(vrm: VRM, config?: AnimationControllerConfig) {
    this.vrm = vrm
    this.mixer = new THREE.AnimationMixer(vrm.scene)
    this.config = { ...DEFAULT_CONFIG, ...config }
    this.playerStride = this.config.playerStride ? new PlayerStride(vrm, this.mixer) : null

    // VRM-specific cache key from hips bone — prevents T-pose on avatar switch
    const hipsNode = vrm.humanoid.getNormalizedBoneNode('hips' as any)
    this.vrmCacheKey = hipsNode?.name || `vrm-${Date.now()}`

    // Pre-load locomotion clips
    this.loadClip('idle')
    this.loadClip('walk')
    this.loadClip('run')
    this.loadClip('sprint')
  }

  // ── CLIP LOADING ─────────────────────────────────────────────────────

  private loadClip(animId: string, explicitSource?: string): Promise<THREE.AnimationClip | null> {
    if (this.clips.has(animId)) return Promise.resolve(this.clips.get(animId)!)
    // Already loading: the same load. (It returned null here, so of two asking at once one never got the clip: the
    // gun's gesture and its held pose both ask when it is armed, 30 Nov.)
    const pending = this.loadingPromises.get(animId)
    if (pending) return pending
    const load = this.loadClipOnce(animId, explicitSource).finally(() => this.loadingPromises.delete(animId))
    this.loadingPromises.set(animId, load)
    return load
  }

  private async loadClipOnce(animId: string, explicitSource?: string): Promise<THREE.AnimationClip | null> {
    if (this.clips.has(animId)) return this.clips.get(animId)!

    this.loadingClips.add(animId)

    try {
      if (isAuthoredClip(animId)) {
        const built = buildAuthoredClip(animId, this.vrm)
        this.loadingClips.delete(animId)
        if (!built) return null
        this.clips.set(animId, built)
        return built
      }
      const sourceId = explicitSource ?? locomotionClipId(animId, this.config.gaitSource)
      const rawClip = await loadAnimationClip(sourceId)
      if (!rawClip) {
        console.warn(`[AnimController] Failed to load clip: ${animId}`)
        this.loadingClips.delete(animId)
        return null
      }

      // UAL clips use UE skeleton → need UE→VRM retargeting. Mixamo clips use Mixamo→VRM.
      const retargeted = isUALAnimation(sourceId)
        ? retargetUALClipForVRM(rawClip, this.vrm, `${this.vrmCacheKey}__${sourceId}`)
        : retargetClipForVRM(rawClip, this.vrm, `${this.vrmCacheKey}__${sourceId}`)
      if (!retargeted || retargeted.tracks.length === 0) {
        console.warn(`[AnimController] Retarget produced empty clip: ${animId}`)
        this.loadingClips.delete(animId)
        return null
      }

      this.clips.set(animId, retargeted)
      this.loadingClips.delete(animId)
      if (animId === 'walk' || animId === 'run' || animId === 'sprint' || MOVE_CLIP_IDS.has(animId)) {
        const natural = measureStrideSpeed(this.vrm, retargeted)
        if (natural) this.naturalSpeeds.set(animId, natural)
        else this.naturalSpeeds.delete(animId)
        this.contacts.set(animId, strideContacts(this.vrm, retargeted))
        console.debug(`[AnimController] ${animId} (${sourceId}) steps cover ${natural ? natural.toFixed(2) + ' m/s' : 'an unreadable distance'}; feet down at ${JSON.stringify(strideContacts(this.vrm, retargeted).map(c => +c.toFixed(2)))} of the loop; root travel ${JSON.stringify(getClipTravel(retargeted))}`)
      }

      // Mark ready when idle is loaded
      if (animId === 'idle') {
        this.ready = true
        // Auto-play idle if nothing is playing
        if (!this.currentAction) {
          this.transitionTo('idle')
        }
      }

      return retargeted
    } catch (err) {
      console.error(`[AnimController] Error loading ${animId}:`, err)
      this.loadingClips.delete(animId)
      return null
    }
  }

  /** Load these clips again (the walk set changed): the next transition uses the new ones. */
  reloadClips(ids: string[]): void {
    this.playerStride?.dispose()
    for (const id of ids) {
      this.clips.delete(id)
      this.naturalSpeeds.delete(id)
      this.contacts.delete(id)
      void this.loadClip(id).then(() => {
        // The state that is playing now picks the new clip up at once.
        if (this.currentState === id) { const state = this.currentState; this.currentState = 'idle'; this.transitionTo(state) }
      })
    }
  }

  // The animation panel can send custom:walk (an exact Mixamo clip). Its load and its
  // action must stay separate from walk (the room's ordinary gait), in either order.
  private customClipKey(id: string): string {
    if (this.config.gaitSource === 'remote' && (id === 'walk' || id === 'run' || id === 'sprint') && mixamoGaitsAvailable()) {
      return `custom:${id}`
    }
    return id
  }

  /** Pre-load a custom animation clip (dance, combat, emote) */
  async preloadClip(animId: string): Promise<boolean> {
    const key = this.customClipKey(animId)
    if (key === animId) return (await this.loadClip(animId)) !== null
    if (await this.loadClip(key, animId)) return true
    // A local installation can be missing an individual FBX. The shipped loop still plays.
    const fallback = await this.loadClip(animId)
    if (!fallback || this.disposed) return false
    this.clips.set(key, fallback)
    return true
  }

  // ── STATE TRANSITIONS ────────────────────────────────────────────────

  /** Transition to a new animation state with crossfade */
  /**
   * options.timeScale: a custom clip's speed (a cast's throw squeezed into its cast time);
   * options.restart: the same custom clip playing already starts again from its beginning (one throw per bolt), instead of being left as it is;
   * options.fadeDuration: override crossfade seconds (e.g. snappy 0.04 s for fast punches so peak extension hits at full weight);
   * options.startTime: start playback at a specific clip timestamp (e.g. clip.duration to clamp straight into a raised guard end pose).
   */
  transitionTo(
    state: AnimState,
    customAnimId?: string,
    options?: { loop?: boolean; timeScale?: number; restart?: boolean; fadeDuration?: number; startTime?: number },
  ): void {
    if (this.disposed) return

    // Determine the clip ID
    let clipId: string
    if (state === 'custom' && customAnimId) {
      clipId = this.customClipKey(customAnimId)
    } else if ((state === 'walk' || state === 'run' || state === 'sprint') && this.moveSide && this.clips.has(MOVE_CLIPS[this.moveSide])) {
      clipId = MOVE_CLIPS[this.moveSide]
    } else if (state === 'run' && this.lean && this.clips.has(LEAN_CLIPS[this.lean])) {
      clipId = LEAN_CLIPS[this.lean]
    } else {
      clipId = state
    }

    // Get the clip
    const clip = this.clips.get(clipId)
    if (!clip) {
      // Clip not loaded — async load with generation guard (prevents stale callback)
      const gen = ++this.transitionGeneration
      if (state === 'custom' && customAnimId) {
        this.preloadClip(customAnimId).then(loaded => {
          if (loaded && !this.disposed && this.transitionGeneration === gen) {
            // Its options too: a once-only gesture that loaded late used to loop (no 'loop: false' passed on).
            this.transitionTo(state, customAnimId, options)
          }
        })
      }
      // Fallback chain: walk→idle, run→walk→idle, custom→idle
      if (state === 'walk') {
        if (this.clips.has('idle')) { this.transitionTo('idle'); return }
      } else if (state === 'run') {
        if (this.clips.has('walk')) { this.transitionTo('walk'); return }
        if (this.clips.has('idle')) { this.transitionTo('idle'); return }
      }
      return
    }

    // Already playing this state? Skip. (A run that changes its lean is not the same clip.)
    // The same custom clip asked to start again (a new throw or punch): from its beginning at full weight and new speed.
    if (options?.restart && state === 'custom' && this.currentAction && this.currentState === 'custom' && this.customAnimId === customAnimId) {
      this.currentAction.stopFading()
      this.currentAction.setEffectiveWeight(1)
      this.currentAction.reset()
      if (options.startTime !== undefined) {
        this.currentAction.time = Math.max(0, Math.min(options.startTime, clip.duration))
      }
      this.currentAction.timeScale = options.timeScale ?? 1
      this.currentAction.play()
      return
    }
    if (this.currentAction && this.currentState === state && (state !== 'custom' || this.customAnimId === customAnimId) && (!(state === 'walk' || state === 'run' || state === 'sprint') || this.playingRunClip === clipId)) {
      return
    }

    // Update state BEFORE crossfade
    this.customAnimId = state === 'custom' ? (customAnimId || null) : null
    this.transitionGeneration++

    this.beginRootAbsorb()
    // A turn, a strafe or an emote must not keep the previous step underneath it.
    if (state === 'idle' || state === 'custom' || clipId !== state) this.playerStride?.stop()

    // Crossfade
    const newAction = this.mixer.clipAction(clip)
    // The same clip for the new state (moving backwards, walk, run and sprint all play the backward jog): it keeps
    // playing; only the state changes. Fading the one action in and out at once left it at weight 0, the body in its
    // T-pose (the owner's iPhone, 3 Dec: Dash with the stick pulled back and Firebolt in hand; hand spread 1.12).
    const loopOnceNext = state === 'custom' && options?.loop === false
    if (newAction === this.currentAction && !loopOnceNext && newAction.isRunning()) {
      newAction.stopFading()
      newAction.setEffectiveWeight(1)
      this.currentState = state
      this.playingRunClip = state === 'walk' || state === 'run' || state === 'sprint' ? clipId : null
      return
    }
    newAction.reset()
    if (options?.startTime !== undefined) {
      newAction.time = Math.max(0, Math.min(options.startTime, clip.duration))
    }
    const loopOnce = state === 'custom' && options?.loop === false
    newAction.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, loopOnce ? 1 : Infinity)
    newAction.clampWhenFinished = loopOnce
    // Adjust animation playback speed per state for foot sync
    newAction.timeScale = state === 'run' ? this.config.runTimeScale
      : state === 'sprint' ? this.config.sprintTimeScale
      : state === 'custom' && options?.timeScale ? options.timeScale : 1
    const fade = options?.fadeDuration !== undefined ? Math.max(0, options.fadeDuration) : this.config.crossfadeDuration
    if (!this.currentAction || fade === 0) {
      if (this.currentAction && this.currentAction !== newAction) this.currentAction.stop()
      newAction.stopFading()
      newAction.setEffectiveWeight(1)
      newAction.play()
      this.mixer.update(0)
    } else {
      newAction.fadeIn(fade)
      newAction.play()
      if (this.currentAction !== newAction) this.currentAction.fadeOut(fade)
    }

    this.currentAction = newAction
    this.currentState = state
    this.playingRunClip = state === 'walk' || state === 'run' || state === 'sprint' ? clipId : null
  }

  /** Lean into a turn while running (null: straight). Loads the lean clip the first time; a run playing now follows. */
  /**
   * Armed, the body faces the aim and its legs go the way it moves (move-side.ts): set that way, or null for forward.
   * Walk, run and sprint then play the directional clip (paced to the real speed like the walk).
   */
  setMoveSide(side: MoveSide | null): void {
    if (side === this.moveSide || this.disposed) return
    this.moveSide = side
    if (side && !this.clips.has(MOVE_CLIPS[side])) {
      void this.loadClip(MOVE_CLIPS[side]).then(() => { if (this.moveSide === side && this.isMoving()) this.transitionTo(this.currentState) })
    }
    if (this.isMoving()) this.transitionTo(this.currentState)
  }

  /** Load the directional clips (on arming), so the first step backwards already has its clip. */
  preloadMoveClips(): void {
    // Once per body: a copy without the Pro pack fails each load, and the caller asks every frame while armed.
    if (this.moveClipsAsked) return
    this.moveClipsAsked = true
    for (const id of MOVE_CLIP_IDS) if (!this.clips.has(id)) void this.loadClip(id)
  }
  private moveClipsAsked = false

  /** Every directional clip is loaded: armed, the body can face the aim while moving any way. */
  moveClipsReady(): boolean {
    for (const id of MOVE_CLIP_IDS) if (!this.clips.has(id)) return false
    return true
  }

  private isMoving(): boolean {
    return this.currentState === 'walk' || this.currentState === 'run' || this.currentState === 'sprint'
  }

  setLean(side: 'left' | 'right' | null): void {
    if (side === this.lean || this.disposed) return
    this.lean = side
    if (side && !this.clips.has(LEAN_CLIPS[side])) {
      void this.loadClip(LEAN_CLIPS[side]).then(() => { if (this.lean === side && this.currentState === 'run') this.transitionTo('run') })
    }
    if (this.currentState === 'run') this.transitionTo('run')
  }

  // ── ROOT MOTION ──────────────────────────────────────────────────────

  /** Where the animation holds the hips right now, relative to the character, in its own axes (x right, z forward). */
  private hipsOffset(): { x: number; z: number } {
    const node = this.vrm.humanoid.getNormalizedBoneNode('hips' as any)
    const rest = (this.vrm.humanoid as unknown as { normalizedRestPose?: { hips?: { position?: number[] } } }).normalizedRestPose?.hips?.position
    if (!node || !rest || rest.length < 3) return { x: 0, z: 0 }
    // VRM 0.x scenes are turned half round, so the rig's x and z run the other way.
    const sign = (this.vrm.meta as any)?.metaVersion === '0' ? -1 : 1
    return { x: sign * (node.position.x - rest[0]), z: sign * (node.position.z - rest[2]) }
  }

  /** A custom clip (a dance) is being left: its hips' place is to become the character's place. */
  private beginRootAbsorb(): void {
    if (this.rootAbsorb) {
      // Already handing over (walk turning into run a moment later): the same hand-over goes on.
      this.rootAbsorb.age = 0
      return
    }
    if (!this.rootMotionEnabled || this.currentState !== 'custom' || !this.currentAction) return
    const now = this.hipsOffset()
    if (Math.hypot(now.x, now.z) < 0.01) return
    this.rootAbsorb = { x: now.x, z: now.z, givenX: 0, givenZ: 0, age: 0 }
  }

  /**
   * How far the animation moved the character since the last call, in the character's own axes
   * (x to its right, z forward), metres. Add it to the character's position.
   *   - A dance with steady travel in it carries the character along.
   *   - When a dance is cut short, the place its hips had reached becomes the character's place:
   *     every frame the character takes exactly what the fading dance has let go of, so the body
   *     neither snaps back nor slides, whatever the blend does. That part is also returned as
   *     `shift`, for a camera that wants to follow it softly.
   */
  consumeRootMotion(delta: number): { x: number; z: number; shiftX: number; shiftZ: number } {
    let x = 0
    let z = 0
    if (this.rootMotionEnabled && this.currentState === 'custom' && this.currentAction) {
      const travel = getClipTravel(this.currentAction.getClip())
      if (travel.x !== 0 || travel.z !== 0) {
        const amount = delta * this.currentAction.getEffectiveWeight() * this.currentAction.getEffectiveTimeScale()
        x += travel.x * amount
        z += travel.z * amount
      }
    }
    let shiftX = 0
    let shiftZ = 0
    const absorb = this.rootAbsorb
    if (absorb) {
      const now = this.hipsOffset()
      shiftX = absorb.x - now.x - absorb.givenX
      shiftZ = absorb.z - now.z - absorb.givenZ
      absorb.givenX += shiftX
      absorb.givenZ += shiftZ
      absorb.age += delta
      // The fade is over a moment after the crossfade time; what the new clip does with the hips is its own.
      if (absorb.age > this.config.crossfadeDuration * 1.5) this.rootAbsorb = null
    }
    return { x: x + shiftX, z: z + shiftZ, shiftX, shiftZ }
  }

  /**
   * Where the hips are held away from the character while a dance plays or is being handed over.
   * While this is not zero, turning the character would swing the body around its origin; the
   * owner of the position turns it about the hips instead.
   */
  getRootResidual(): { x: number; z: number } {
    if (this.currentState !== 'custom' && !this.rootAbsorb) return { x: 0, z: 0 }
    return this.hipsOffset()
  }

  /** The clip as it is played on this body, or null while it is not loaded. */
  getClip(animId: string): THREE.AnimationClip | null {
    return this.clips.get(animId) ?? null
  }

  getClipDuration(animId: string): number | null {
    return this.clips.get(animId)?.duration ?? null
  }

  /** True when the active custom clip is a one-shot (`LoopOnce`) whose end is governed by mixer time. */
  isCustomOneShot(animId: string): boolean {
    return this.currentState === 'custom' && this.customAnimId === animId && this.currentAction?.loop === THREE.LoopOnce
  }

  /** Normalized progress `[0, 1]` of the active `LoopOnce` custom clip on the mixer's own clock (null if not playing). */
  getCustomProgress(animId: string): number | null {
    if (!this.isCustomOneShot(animId) || !this.currentAction) return null
    const duration = this.currentAction.getClip().duration
    if (duration <= 0) return 1
    return Math.max(0, Math.min(1, this.currentAction.time / duration))
  }

  /** True when a one-shot (`LoopOnce`) custom clip has reached its end on the animation mixer's own clock. */
  isCustomFinished(animId: string): boolean {
    if (!this.isCustomOneShot(animId) || !this.currentAction) return false
    const duration = this.currentAction.getClip().duration
    return duration <= 0 || this.currentAction.time >= duration - 1e-4
  }

  // ── VELOCITY-BASED AUTO-TRANSITION ───────────────────────────────────

  /** Speed controls stops and step timing. Only infer the gait when no player input or room gait is available. */
  updateFromVelocity(speed: number, requested?: Gait): void {
    // Movement cancels custom animations (e.g., dance interrupted by WASD)
    if (this.currentState === 'custom' && speed < this.config.walkSpeedThreshold) return

    let targetState: AnimState
    if (speed < this.config.walkSpeedThreshold) {
      targetState = 'idle'
    } else if (requested) {
      targetState = requested
    } else {
      // From the clips' measured stride speeds when known (stride-speed.ts), else the configured thresholds.
      const current = this.currentState === 'walk' || this.currentState === 'run' || this.currentState === 'sprint' ? this.currentState : null
      targetState = pickGait(speed, current, { walk: this.naturalSpeeds.get('walk'), run: this.naturalSpeeds.get('run') })
        ?? (speed < this.config.runSpeedThreshold ? 'walk' : speed < this.config.sprintSpeedThreshold ? 'run' : 'sprint')
    }

    // Fallback chain: sprint→run→walk→idle
    if (targetState === 'sprint' && !this.clips.has('sprint')) {
      targetState = this.clips.has('run') ? 'run' : this.clips.has('walk') ? 'walk' : 'idle'
    }
    if (targetState === 'walk' && !this.clips.has('walk')) {
      // A late walk clip must not flash a jog on a levelled-up player.
      targetState = !requested && speed > 1.5 && this.clips.has('run') ? 'run' : 'idle'
    }
    if (targetState === 'run' && !this.clips.has('run')) {
      targetState = this.clips.has('walk') ? 'walk' : 'idle'
    }

    if (targetState !== this.currentState) {
      this.transitionTo(targetState)
    }
    // Steps matched to the real speed: the feet move as fast as the body travels (no skating, no treadmill).
    const state = this.currentState
    if (this.currentAction && (state === 'walk' || state === 'run' || state === 'sprint')) {
      const natural = this.naturalSpeeds.get(this.playingRunClip && MOVE_CLIP_IDS.has(this.playingRunClip) ? this.playingRunClip : state)
      if (natural) this.currentAction.timeScale = strideTimeScale(speed, natural)
      if (requested === state && this.playingRunClip === state) this.playerStride?.fit(this.currentAction, state, speed, this.clips)
      else this.playerStride?.stop()
    }
  }

  /**
   * Footsteps since the last call: how many times a foot came down in the walk, run or sprint playing now (from
   * the clip's own clock, so at any speed). Null when that clip's contacts are unknown (the caller keeps a timer).
   */
  consumeFootsteps(): number | null {
    const state = this.currentState
    const action = this.currentAction
    if (!action || (state !== 'walk' && state !== 'run' && state !== 'sprint')) {
      this.stepClock.action = null
      return 0
    }
    const contacts = this.playerStride?.contactsFor(action) ?? this.contacts.get(state)
    if (!contacts || contacts.length === 0) return null
    const duration = action.getClip().duration
    if (!(duration > 0)) return null
    const now = (((action.time % duration) + duration) % duration) / duration
    if (this.stepClock.action !== action) {
      // A new clip (walk turned into run): its clock starts here; the next contact it reaches is the next step.
      this.stepClock = { action, last: now }
      return 0
    }
    const last = this.stepClock.last
    this.stepClock.last = now
    if (now === last) return 0
    let steps = 0
    for (const at of contacts) {
      const passed = now > last ? at > last && at <= now : at > last || at <= now
      if (passed) steps++
    }
    if (steps > 0 && typeof window !== 'undefined' && (window as unknown as { __footstepDebug?: boolean }).__footstepDebug) {
      console.debug(`[footsteps] ${state} ${steps} at ${now.toFixed(2)} (from ${last.toFixed(2)})`)
    }
    return steps
  }

  /** The measured ground speed of a locomotion clip on this body (null until loaded or when unreadable). */
  naturalSpeed(state: 'walk' | 'run' | 'sprint'): number | null {
    return this.naturalSpeeds.get(state) ?? null
  }

  // ── UPDATE (call every frame) ────────────────────────────────────────

  /** Update the mixer. Call every frame with delta time. */
  update(delta: number): void {
    this.applyUpperHold(delta)
    this.playerStride?.beforeMix(delta)
    this.mixer.update(delta)
  }

  // ── UPPER-BODY HOLD ──────────────────────────────────────────────────

  /**
   * Keep the arms in one frame of a clip on top of whatever the body plays (the owner, 30 Nov: "if the avatar is
   * walking, then they don't hold the gun. They only hold the gun if they stand"). The walk, run and idle still
   * move the legs, hips and spine; the arms play a second action of the clip's arm tracks only, frozen at the held
   * frame and weighted far above the body's clip (blended in and out over ~0.2 s). (Setting the bones by hand after
   * the mixer held the rifle backwards: the mixer's own bindings are the ones the full clip uses.) Not while a custom clip plays: a gesture (the shot's recoil, a dance) has its own arms.
   * null lets go. Opt-in: nothing calls it but the player's gun.
   */
  setUpperHold(animId: string | null, time = 0.4, bones: readonly string[] = UPPER_HOLD_BONES): void {
    if (!animId) { if (this.upperHold) this.upperHold.on = false; return }
    if (this.upperHold?.animId === animId) { this.upperHold.on = true; return }
    // Another clip held before: stop it and free its sub-clip (Merge Goat, 30 Nov).
    const previous = this.upperHold?.action
    if (previous) { previous.stop(); this.mixer.uncacheAction(previous.getClip()) }
    const hold: NonNullable<AnimationController['upperHold']> = { animId, action: null, weight: 0, on: true }
    this.upperHold = hold
    void this.loadClip(animId).then(clip => {
      if (this.upperHold !== hold || this.disposed) return
      clip ??= this.clips.get(animId) ?? null
      if (!clip) return
      // The clip's arm tracks only, played by the mixer itself (the same bindings as the full clip), frozen at `time`.
      const names = new Set<string>()
      for (const bone of bones) {
        const node = this.vrm.humanoid?.getNormalizedBoneNode(bone as any)
        if (node) { names.add(node.name); names.add(node.uuid) }
      }
      const tracks = clip.tracks.filter(track => names.has(THREE.PropertyBinding.parseTrackName(track.name).nodeName))
      if (!tracks.length) return
      const action = this.mixer.clipAction(new THREE.AnimationClip(`${animId}__upper-hold`, clip.duration, tracks))
      action.setLoop(THREE.LoopRepeat, Infinity)
      action.time = Math.min(time, clip.duration)
      action.timeScale = 0
      action.setEffectiveWeight(0)
      action.play()
      hold.action = action
    })
  }

  /** The hold's weight: far above the body's clip on the arm bones, so the mixer's blend is (nearly) all hold. */
  private applyUpperHold(delta: number): void {
    const hold = this.upperHold
    if (!hold) return
    const want = hold.on && this.currentState !== 'custom' ? 1 : 0
    hold.weight += (want - hold.weight) * Math.min(1, delta * 10)
    if (!hold.on && hold.weight < 0.01) {
      if (hold.action) { hold.action.stop(); this.mixer.uncacheAction(hold.action.getClip()) }
      this.upperHold = null
      return
    }
    hold.action?.setEffectiveWeight(hold.weight * UPPER_HOLD_WEIGHT)
  }


  // ── CLEANUP ──────────────────────────────────────────────────────────

  /** Stop all animations and clean up. Call on unmount. */
  dispose(): void {
    this.disposed = true
    this.playerStride?.dispose()
    this.mixer.stopAllAction()
    // Uncache from Three.js internal arrays to allow GC
    for (const clip of this.clips.values()) {
      this.mixer.uncacheClip(clip)
    }
    this.mixer.uncacheRoot(this.vrm.scene)
    this.clips.clear()
    this.currentAction = null
    this.currentState = 'idle'
    this.ready = false
  }

  // ── GETTERS ──────────────────────────────────────────────────────────

  get state(): AnimState { return this.currentState }
  get customAnimationId(): string | null { return this.customAnimId }
  get isReady(): boolean { return this.ready }
  get loadedClips(): string[] { return Array.from(this.clips.keys()) }
  get getMixer(): THREE.AnimationMixer { return this.mixer }
}
