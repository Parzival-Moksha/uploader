// ░▒▓ VOICE AUTOPLAY — per-agent "Autoplay voice messages" on arrival (pure, tested) ▓▒░
// Each agent starts with autoplay off until the owner switches it on in its Settings panel (kept per agent in
// village-identity.ts `autoSpeak`, with a localStorage fallback).
//
// When flipped on for an agent:
//   · Global voice mode Off (master mute) still wins: nothing is generated or played.
//   · Global voice mode On click (the default) or Auto: this agent's unheard spoken reply plays automatically
//     once the agent actually reaches the owner (arrival in visit or follow mode), NOT while it is still walking
//     toward him, and also when the owner opens it or is already standing with it as a fresh reply lands.
//   · A Council or a hidden browser tab still stays silent.
// When off (the default): existing behaviour is unchanged (global Auto only; arrival only for `come when done`).

import { FOLLOW, type FollowState, type FollowTarget } from './village-follow'
import { mayMakeLines, speaksByItself, type VoiceMode } from './voice-mode'

export type AutoSpeakPrefs = Record<string, boolean>

export function parseAutoSpeakPrefs(raw: string | null | undefined): AutoSpeakPrefs {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: AutoSpeakPrefs = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'boolean') out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

/** Off by default until explicitly enabled for this agent. */
export function wantsAutoSpeak(prefs: AutoSpeakPrefs, key: string): boolean {
  return prefs[key] === true
}

/**
 * The prefs with this agent's explicit choice set (`true` or `false`). Storing explicit `false` when turned off
 * ensures session-choice adoption (adoptSessionChoices) does not re-enable `autoSpeak: true` from an older session.
 */
export function withAutoSpeakChoice(prefs: AutoSpeakPrefs, key: string, on: boolean): AutoSpeakPrefs {
  return { ...prefs, [key]: on }
}

/** Can this agent play a spoken line by itself right now? Master mute (Off), Council and hidden tabs always win. */
export function mayAutoSpeak(mode: VoiceMode, agentAutoSpeak: boolean, councilOn: boolean, visible: boolean): boolean {
  if (councilOn || !visible) return false
  return agentAutoSpeak ? mayMakeLines(mode) : speaksByItself(mode)
}

/**
 * The agent just reached the owner (visit or follow arrival) or finished its turn while already standing beside him.
 * Never speaks while still working, never during a Council or hidden tab, and never when master voices are Off.
 */
export function shouldAutoSpeakOnArrival(input: {
  mode: VoiceMode
  agentAutoSpeak: boolean
  isComing: boolean
  working: boolean
  councilOn: boolean
  visible: boolean
}): boolean {
  if (input.working) return false
  if (!mayAutoSpeak(input.mode, input.agentAutoSpeak, input.councilOn, input.visible)) return false
  return input.agentAutoSpeak || input.isComing
}

/**
 * A fresh spoken reply just landed in the agent's thread (or its turn just finished while open/arrived).
 * Never speaks while still working (the working-to-idle transition handles it once the turn completes),
 * and plays right away only when the owner has the agent open or the agent has already arrived beside him.
 */
export function shouldAutoSpeakOnReply(input: {
  mode: VoiceMode
  agentAutoSpeak: boolean
  focused: boolean
  arrived: boolean
  isComing: boolean
  working: boolean
  councilOn: boolean
  visible: boolean
}): boolean {
  if (input.working) return false
  if (!mayAutoSpeak(input.mode, input.agentAutoSpeak, input.councilOn, input.visible)) return false
  if (input.focused) return true
  if (!input.arrived) return false
  return input.agentAutoSpeak || input.isComing
}

/**
 * Guarded single-flight speech dispatch: ignores duplicate concurrent events for the same reply while `speak`
 * is in flight, and marks the reply heard ONLY once playback actually starts (`speak` resolves `true`). If
 * playback fails (e.g. audio locked or no listener yet), the reply stays unheard so opening the agent later retries.
 */
export function dispatchUnheardSpeech(input: {
  inFlight: Set<string>
  agentKey: string
  replyAt: number
  isHeard: (agentKey: string, replyAt: number) => boolean
  markHeard: (agentKey: string, replyAt: number) => void
  speak: () => Promise<boolean>
}): Promise<boolean> | null {
  if (input.isHeard(input.agentKey, input.replyAt)) return null
  const flight = `${input.agentKey}:${input.replyAt}`
  if (input.inFlight.has(flight)) return null
  input.inFlight.add(flight)
  return input.speak()
    .then(
      played => {
        if (played) input.markHeard(input.agentKey, input.replyAt)
        return played
      },
      () => false,
    )
    .finally(() => {
      input.inFlight.delete(flight)
    })
}

/** The owner opened the agent (E or F): waits if the agent is still working (the working-to-idle path speaks once done). */
export function shouldAutoSpeakOnOpen(input: {
  mode: VoiceMode
  agentAutoSpeak: boolean
  working: boolean
  councilOn: boolean
  visible: boolean
}): boolean {
  if (input.working) return false
  return mayAutoSpeak(input.mode, input.agentAutoSpeak, input.councilOn, input.visible)
}

/**
 * Has a following agent actually reached the owner? True only while in `follow` mode, standing settled (not
 * walking or stepping aside), beside the owner, and not held back because the owner is talking to another agent.
 * Where it stands planted is not enough: a wall may have stopped it 8 m away. `already`: it had arrived; then it still
 * counts for as long as it stays standing while he moves about in its calm zone.
 */
export function isFollowerArrived(
  state: Pick<FollowState, 'mode' | 'act' | 'x' | 'z' | 'going' | 'leash' | 'walled'>,
  target: Pick<FollowTarget, 'x' | 'z'> | null,
  hold: boolean,
  already = false,
): boolean {
  if (state.mode !== 'follow' || !target || hold) return false
  if (state.act !== 'stand' || state.going) return false
  const distance = Math.hypot(target.x - state.x, target.z - state.z)
  if (!already && state.walled && distance > FOLLOW.stopDistance + 0.5) return false
  return distance <= (already ? Math.max(FOLLOW.startDistance, state.leash) : FOLLOW.startDistance)
}
