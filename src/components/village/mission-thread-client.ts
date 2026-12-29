import { THREAD_TEXT_MAX } from '../../../packages/oasis-agent-engine/src/mission-thread.js'
import type { MissionLane } from '../../lib/village/mission-list'
import { activeIsMission, type WorkActive } from '../../lib/village/work-vow'
import { deliverNotes, pageDelivers } from './mindcraft-deliver'
import { getWorkVowState, prepareMissionDone, stopMissionWork } from './work-vow-client'
import { nowChanged } from '../../lib/village/mission-board-events'
import { refreshVillageMissions } from './village-missions-client'

export interface MissionThreadEntry { at: string; who: string; owner: boolean; text: string }

// Keyed by `${lane}:${file}` across mounts so closing and reopening a mission mid-POST cannot send the same draft twice.
const inFlightSends = new Map<string, 'send' | 'done'>()
const sendListeners = new Set<() => void>()
let sendVersion = 0
function notifySendState() { sendVersion++; sendListeners.forEach(listener => listener()) }
export function subscribeSendState(listener: () => void) { sendListeners.add(listener); return () => { sendListeners.delete(listener) } }
export function sendStateVersion() { return sendVersion }
export function isMissionSendInFlight(identity: string): boolean { return inFlightSends.has(identity) }
export function isFinishingMission(identity: string): boolean { return inFlightSends.get(identity) === 'done' }
export function clearMissionSendStateForTest(): void { inFlightSends.clear(); notifySendState() }

export interface MissionSendResult {
  skipped?: boolean
  ok?: boolean
  thread?: MissionThreadEntry[]
  holder?: 'carbon' | 'silicon'
  /** Done with an empty box would take his last words as the answer. */
  takesWords?: boolean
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
  inFlightSends.set(identity, 'send')
  notifySendState()
  try {
    // The timer as it stands at the press: one started while the message is on its way is not this answer's to stop.
    const response = await fetch('/api/village/mission-thread', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lane, file, text: take.text, ...(deliveryId ? { deliveryId } : {}), ...pageDelivers() }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
    take.sent()
    let told: string = data.told || 'Sent'
    if (Array.isArray(data.deliver) && data.deliver.length) {
      const taken = (await deliverNotes(data.deliver)).every(Boolean)
      told = taken ? `sent to ${data.deliver[0].agentName}` : 'Saved, but the agent was not told'
      if (taken) await fetch('/api/village/mission-thread', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lane, file, delivered: data.sendId }) }).catch(() => {})
    }
    // Answering ends the Start timer (the owner, 10 Dec). His own timed run is ended from its strip, never from here.
    if (countedAtSend && !countedAtSend.run && activeIsMission(countedAtSend, file, lane)) void stopMissionWork(file, lane, countedAtSend.startedAt)
    if (lane === 'carbon') void refreshVillageMissions()
    const holder = data.holder === 'silicon' || data.holder === 'carbon' ? data.holder : undefined
    return { ok: true, thread: data.thread || [], holder, takesWords: data.takesWords === true, told }
  } catch (problem) {
    return { ok: false, error: problem instanceof Error ? problem.message : String(problem) }
  } finally {
    inFlightSends.delete(identity)
    notifySendState()
  }
}

/** Done includes the draft in the one completion request. No Send followed by Stop, or vice versa. */
export async function finishMission({ lane, file, expected, takeDraft }: {
  lane: MissionLane
  file: string
  expected: string | (() => Promise<string>)
  takeDraft: () => { text: string; sent: () => void }
}): Promise<{ ok?: boolean; skipped?: boolean; stale?: boolean; error?: string; warning?: string }> {
  const identity = `${lane}:${file}`
  if (inFlightSends.has(identity)) return { skipped: true }
  inFlightSends.set(identity, 'done')
  notifySendState()
  try {
    const take = takeDraft()
    if (take.text.length > THREAD_TEXT_MAX) return { error: 'Keep this message within 50,000 characters. Your words are still here.' }
    // Snapshot the clock and words on the press, even if a gallery field just blurred.
    const [clock, revision] = await Promise.all([
      prepareMissionDone(file, lane), typeof expected === 'function' ? expected() : expected,
    ])
    const response = await fetch('/api/village/mission-done', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lane, file, expected: revision, text: take.text, ...clock.fields, ...pageDelivers() }),
    })
    const data = await response.json()
    if (!response.ok || data.ok !== true) return { error: data.error || 'Could not finish. Your words are still here.', stale: response.status === 409 }
    take.sent()
    clock.saved(data.snapshot)
    let warning: string | undefined = data.warning
    if (Array.isArray(data.deliver) && data.deliver.length) {
      if ((await deliverNotes(data.deliver)).every(Boolean)) {
        await fetch('/api/village/mission-done', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lane, file, delivered: data.receipt }) }).catch(() => {})
      } else warning = 'Done saved. Agent delivery could not be confirmed.'
    }
    if (lane === 'carbon') void refreshVillageMissions()
    nowChanged()
    return { ok: true, warning }
  } catch (problem) {
    return { error: problem instanceof Error ? problem.message : 'Could not finish. Your words are still here.' }
  } finally {
    inFlightSends.delete(identity)
    notifySendState()
  }
}
