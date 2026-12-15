import { THREAD_TEXT_MAX } from '../../../packages/oasis-agent-engine/src/mission-thread.js'
import type { MissionLane } from '../../lib/village/mission-list'
import { activeIsMission, type WorkActive } from '../../lib/village/work-vow'
import { getWorkVowState, stopMissionWork } from './work-vow-client'
import { refreshVillageMissions } from './village-missions-client'

export interface MissionThreadEntry { at: string; who: string; owner: boolean; text: string }

// Keyed by `${lane}:${file}` across mounts so closing and reopening a mission mid-POST cannot send the same draft twice.
const inFlightSends = new Set<string>()
const sendListeners = new Set<() => void>()
let sendVersion = 0
function notifySendState() { sendVersion++; sendListeners.forEach(listener => listener()) }
export function subscribeSendState(listener: () => void) { sendListeners.add(listener); return () => { sendListeners.delete(listener) } }
export function sendStateVersion() { return sendVersion }
export function isMissionSendInFlight(identity: string): boolean { return inFlightSends.has(identity) }
export function clearMissionSendStateForTest(): void { inFlightSends.clear(); notifySendState() }

export interface MissionSendResult {
  skipped?: boolean
  ok?: boolean
  thread?: MissionThreadEntry[]
  holder?: 'carbon' | 'silicon'
  told?: string
  error?: string
}

export async function postMissionThreadMessage({
  lane,
  file,
  takeDraft,
  deliveryId,
  countedAtSend = getWorkVowState().snapshot?.active,
}: {
  lane: MissionLane
  file: string
  takeDraft: () => { text: string; sent: () => void }
  deliveryId?: string
  countedAtSend?: WorkActive | null
}): Promise<MissionSendResult> {
  const identity = `${lane}:${file}`
  if (inFlightSends.has(identity)) return { skipped: true }
  const take = takeDraft()
  if (!take.text.trim()) return { skipped: true }
  if (take.text.length > THREAD_TEXT_MAX) return { ok: false, error: 'Keep this message within 50,000 characters. Your words are still here.' }
  inFlightSends.add(identity)
  notifySendState()
  try {
    // The timer as it stands at the press: one started while the message is on its way is not this answer's to stop.
    const response = await fetch('/api/village/mission-thread', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lane, file, text: take.text, ...(deliveryId ? { deliveryId } : {}) }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
    take.sent()
    // Answering ends the Start timer (the owner, 10 Dec). His own timed run is ended from its strip, never from here.
    if (countedAtSend && !countedAtSend.run && activeIsMission(countedAtSend, file, lane)) void stopMissionWork(file, lane, countedAtSend.startedAt)
    if (lane === 'carbon') void refreshVillageMissions()
    const holder = data.holder === 'silicon' || data.holder === 'carbon' ? data.holder : undefined
    return { ok: true, thread: data.thread || [], holder, told: data.told || 'Sent' }
  } catch (problem) {
    return { ok: false, error: problem instanceof Error ? problem.message : String(problem) }
  } finally {
    inFlightSends.delete(identity)
    notifySendState()
  }
}
