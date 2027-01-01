// ░▒▓ SENDING THIS PAGE'S WORLD CHANGES TO ITS ROOM — one sender per room connection (MultiplayerPresenceLayer wires
// it to worldMutationBus). Pure apart from what it is given, so the tests drive this very code against the room's
// reducer. What it guarantees:
// - A durable change the room refused for its rate goes again (3 times at most), only while it is still the newest
//   one sent; newer ones wait behind it and go out in order (durable-retry.ts; Merge Kid on f650bf8f).
// - Nothing goes through a connection that is gone (Merge Kid on 1a97c7c0).
// - A relief stamp made before a Reset Relief (ours or another player's) is dropped at the retry and at the release
//   of held changes, never landing after the reset (Merge Kid on bd58381f). Fresh stamps and other changes go on.
// - A refused live point or effect changes nothing saved: no world reload for it (16 Dec). ▓▒░

import type { WorldMutation } from '../world-mutation-bus'
import { legacyMutationToWorldCommand } from './legacy-map'
import { commandTouchesDurableWorldState, type WorldCommandEnvelope, type WorldCommandKind, type WorldEventEnvelope } from './types'
import { createDurableRetryGate } from './durable-retry'

/** A durable change the room refused for its rate limit is sent again this many times, this far apart (times the try). */
export const COMMAND_RATE_RETRIES = 3
export const COMMAND_RATE_RETRY_MS = 300

const RETRYING_REJECTED_TTL_MS = 30_000
const retryingRejectedByWorld = new Map<string, Map<string, number>>()

function markRetryingRejected(worldId: string, commandId: string): void {
  let map = retryingRejectedByWorld.get(worldId)
  if (!map) {
    map = new Map()
    retryingRejectedByWorld.set(worldId, map)
  }
  map.set(commandId, Date.now() + RETRYING_REJECTED_TTL_MS)
}

function clearRetryingRejected(worldId: string, commandId: string): void {
  const map = retryingRejectedByWorld.get(worldId)
  if (!map) return
  map.delete(commandId)
  if (map.size === 0) retryingRejectedByWorld.delete(worldId)
}

/** Clears all retrying-rejected markers for a world once a clean server snapshot reconciles it. */
export function clearRetryingRejectedForWorld(worldId: string): void {
  retryingRejectedByWorld.delete(worldId)
}

/** True while a durable room command on this world was refused (rate-limited) and is still waiting to retry. */
export function hasRetryingRejectedWorldCommand(worldId: string): boolean {
  const map = retryingRejectedByWorld.get(worldId)
  if (!map || map.size === 0) return false
  const now = Date.now()
  for (const [id, expiresAt] of map.entries()) {
    if (expiresAt <= now) map.delete(id)
  }
  if (map.size === 0) {
    retryingRejectedByWorld.delete(worldId)
    return false
  }
  return true
}

let legacyFallbackSaveWorldId: string | null = null
/** Non-null only during a legacyFallback() saveWorldState() call, naming the world that command belonged to. */
export function getLegacyFallbackSaveWorldId(): string | null {
  return legacyFallbackSaveWorldId
}

export function isRateLimitedRejection(error: string | undefined): boolean {
  return !!error && /rate limited/i.test(error)
}

export function shouldFallbackToLegacyMutation(error: string | undefined): boolean {
  if (!error) return true
  return /unsupported command kind/i.test(error)
}

export function shouldFallbackAfterCommandSendError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  if (/command ack timeout/i.test(message)) return false
  if (/room left|room disposed|room error/i.test(message)) return false
  return true
}

export type CommandSettleOutcome = 'accepted' | 'rejected' | 'superseded' | 'legacy'

export interface RoomCommandSenderDeps {
  worldId: string
  actorId: string
  actorDisplayName: () => string | undefined
  clientId: string
  sendCommand: (command: WorldCommandEnvelope) => Promise<WorldEventEnvelope>
  sendMutation: (mutation: WorldMutation) => void
  /** This connection is still the live one. */
  isLive: () => boolean
  markSubmitted: (commandId: string, kind?: WorldCommandKind) => void
  markSettled: (commandId: string, outcome: CommandSettleOutcome, kind?: WorldCommandKind) => void
  saveWorldState: () => void
  requestRecovery: () => void
  /** The count of relief resets seen on the page (lib/forge/terrain-reset-epoch.ts). */
  terrainResetEpoch: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  warn?: (...args: unknown[]) => void
}

export function createRoomCommandSender(deps: RoomCommandSenderDeps): (mutation: WorldMutation) => void {
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const warn = deps.warn ?? ((...args: unknown[]) => console.warn(...args))
  const gate = createDurableRetryGate(deps.isLive)
  let abandoned = 0
  const releaseGate = (): boolean => {
    const prior = abandoned
    gate.release()
    return abandoned !== prior
  }

  return mutation => {
    const command = legacyMutationToWorldCommand(mutation, {
      worldId: deps.worldId,
      actorId: deps.actorId,
      actorDisplayName: deps.actorDisplayName(),
      clientId: deps.clientId,
    })
    if (!command) {
      deps.sendMutation(mutation)
      return
    }
    const commandIsDurable = commandTouchesDurableWorldState(command.kind)
    const allowLegacyFallback = command.kind !== 'spawn.set'
    if (commandIsDurable) deps.markSubmitted(command.id, command.kind)
    // A relief stamp belongs to the relief between two resets: after a newer reset it is dropped, not sent.
    const stampEpoch = command.kind === 'terrain.brush' ? deps.terrainResetEpoch() : null
    const overtakenByReset = () => stampEpoch !== null && stampEpoch !== deps.terrainResetEpoch()
    const dropSuperseded = () => deps.markSettled(command.id, 'superseded', command.kind)
    const dropAbandoned = () => deps.markSettled(command.id, 'rejected', command.kind)
    const dropFromGate = () => {
      if (overtakenByReset()) dropSuperseded()
      else {
        abandoned += 1
        dropAbandoned()
      }
    }

    const legacyFallback = () => {
      try {
        if (commandIsDurable) {
          deps.markSettled(command.id, 'legacy', command.kind)
          clearRetryingRejected(deps.worldId, command.id)
        }
        deps.sendMutation(mutation)
        setTimer(() => {
          legacyFallbackSaveWorldId = deps.worldId
          try { deps.saveWorldState() } finally { legacyFallbackSaveWorldId = null }
        }, 0)
      } catch (fallbackError) {
        warn('[oasis-room] legacy mutation fallback failed:', mutation.kind, fallbackError)
        deps.requestRecovery()
      }
    }

    const startSend = (seq: number): void => {
      const attemptSend = (attempt: number): void => {
        void deps.sendCommand(command).then(event => {
          // Over the room's rate for a moment: the same change again shortly (if still the newest one this page
          // sent; newer ones wait behind it), not the world loaded again over it.
          if (event.kind === 'command.rejected' && commandIsDurable && attempt < COMMAND_RATE_RETRIES
            && isRateLimitedRejection(event.error) && !overtakenByReset() && gate.mayRetry(seq)) {
            markRetryingRejected(deps.worldId, command.id)
            setTimer(() => {
              if (overtakenByReset()) {
                // A Reset Relief came during the wait: this stamp's relief is gone here, so it is gone there too.
                // If releasing the queue abandoned any held command on a dead connection, request recovery once.
                dropSuperseded()
                clearRetryingRejected(deps.worldId, command.id)
                if (releaseGate()) deps.requestRecovery()
                return
              }
              if (!gate.live()) {
                // The connection went away while a refused command waited to retry: keep it rejected and request recovery
                // so a later local edit cannot flush the refused change before a clean snapshot reconciles the world.
                dropAbandoned()
                clearRetryingRejected(deps.worldId, command.id)
                gate.release()
                deps.requestRecovery()
                return
              }
              if (gate.stillNewest(seq)) { attemptSend(attempt + 1); return }
              warn('[oasis-room] refused change overtaken by a newer one; loading the world again:', command.kind)
              deps.markSettled(command.id, 'rejected', command.kind)
              clearRetryingRejected(deps.worldId, command.id)
              gate.release()
              deps.requestRecovery()
            }, COMMAND_RATE_RETRY_MS * (attempt + 1))
            return
          }
          const releasedAbandoned = commandIsDurable && attempt > 0 ? releaseGate() : false
          if (event.kind === 'command.rejected' && commandIsDurable && overtakenByReset()) {
            // Refused, and its relief was reset meanwhile: nothing to recover unless releasing abandoned held commands.
            dropSuperseded()
            clearRetryingRejected(deps.worldId, command.id)
            if (releasedAbandoned) deps.requestRecovery()
            return
          }
          if (commandIsDurable) {
            deps.markSettled(command.id, event.kind === 'command.accepted' ? 'accepted' : 'rejected', command.kind)
            clearRetryingRejected(deps.worldId, command.id)
          }
          if (event.kind === 'command.accepted' && releasedAbandoned) {
            deps.requestRecovery()
          }
          if (event.kind === 'command.rejected') {
            warn('[oasis-room] command rejected:', command.kind, event.error || command.id)
            // A refused live point or effect changed nothing saved: no reload (16 Dec, each refused stroke point
            // loaded the world again and took the stroke being drawn with it).
            if (!commandIsDurable && !shouldFallbackToLegacyMutation(event.error)) return
            if (allowLegacyFallback && shouldFallbackToLegacyMutation(event.error)) legacyFallback()
            else deps.requestRecovery()
          }
        }).catch(error => {
          warn('[oasis-room] command send failed:', command.kind, error)
          if (commandIsDurable && attempt > 0) gate.release()
          if (allowLegacyFallback && shouldFallbackAfterCommandSendError(error)) {
            legacyFallback()
          } else {
            if (!commandIsDurable) return
            deps.markSettled(command.id, 'rejected', command.kind)
            clearRetryingRejected(deps.worldId, command.id)
            deps.requestRecovery()
          }
        })
      }
      attemptSend(0)
    }

    if (commandIsDurable) {
      // Held behind a retry, a stamp is checked again when its turn comes.
      gate.submit(startSend, dropFromGate, overtakenByReset)
    } else {
      startSend(0)
    }
  }
}
