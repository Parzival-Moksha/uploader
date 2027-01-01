'use client'

// ░▒▓ MISSION LINKS CLIENT — lightweight shared Mindcraft index for clickable thread chips & cards ▓▒░
// Combines Carbon missions from village-missions-client (already polled for desk badges) with
// Silicon missions from /api/village/missions. Both fetches are single-flight coalesced with a 60 s
// staleness window, and the catalog only rebuilds/notifies when Carbon or Silicon inputs actually change.
// Zero extra network calls; never exposes Carbon `predict`.

import { useEffect, useSyncExternalStore } from 'react'
import type { CarbonMission } from '../../lib/village/carbon-missions'
import {
  buildMissionCatalog,
  carbonEntryFromMission,
  emptyMissionCatalog,
  siliconEntryFromMission,
  type MissionCatalog,
  type MissionIndexEntry,
} from '../../lib/village/thread-mission-links'
import type { Mission } from '../../lib/village/village-missions'
import { getVillageMissions, refreshVillageMissions, subscribeVillageMissions } from './village-missions-client'

const CATALOG_STALE_MS = 60_000

let siliconEntries: MissionIndexEntry[] = []
let siliconVersion = 0
let builtSiliconVersion = -1
let lastCarbonSource: CarbonMission[] | null = null
let catalog: MissionCatalog = emptyMissionCatalog()
let lastCarbonFetch = 0
let lastSiliconFetch = 0
let carbonInFlight: Promise<void> | null = null
let siliconInFlight: Promise<void> | null = null
let carbonSubscribed = false
const listeners = new Set<() => void>()

function rebuildIfChanged(): boolean {
  const carbonList = getVillageMissions()
  if (carbonList === lastCarbonSource && siliconVersion === builtSiliconVersion) return false
  lastCarbonSource = carbonList
  builtSiliconVersion = siliconVersion
  const carbonEntries: MissionIndexEntry[] = carbonList.map(m => carbonEntryFromMission(m))
  catalog = buildMissionCatalog([...carbonEntries, ...siliconEntries])
  listeners.forEach(fn => fn())
  return true
}

function ensureCarbonSubscribed(): void {
  if (carbonSubscribed) return
  carbonSubscribed = true
  subscribeVillageMissions(() => { rebuildIfChanged() })
}

/**
 * Refresh the shared Mindcraft mission index once per staleness window (60 s).
 * Coalesces concurrent calls for both Carbon (/api/village/questions) and Silicon (/api/village/missions),
 * and skips rebuilding/notifying when cached inputs have not changed.
 */
export async function refreshMissionLinkCatalog(force = false): Promise<void> {
  ensureCarbonSubscribed()
  const now = Date.now()
  const currentCarbon = getVillageMissions()
  if (currentCarbon.length > 0) {
    rebuildIfChanged()
  }

  let carbonPromise = carbonInFlight
  const needCarbon = force || (currentCarbon.length === 0 && (lastCarbonFetch === 0 || now - lastCarbonFetch >= CATALOG_STALE_MS))
  if (needCarbon && !carbonPromise) {
    lastCarbonFetch = now
    carbonPromise = refreshVillageMissions()
      .then(() => { rebuildIfChanged() })
      .catch(() => { /* hosted or offline */ })
      .finally(() => { carbonInFlight = null })
    carbonInFlight = carbonPromise
  }

  let siliconPromise = siliconInFlight
  const needSilicon = force || lastSiliconFetch === 0 || now - lastSiliconFetch >= CATALOG_STALE_MS
  if (needSilicon && !siliconPromise) {
    lastSiliconFetch = now
    siliconPromise = (async () => {
      try {
        const response = await fetch('/api/village/missions', { cache: 'no-store' })
        if (!response.ok) return
        const data = await response.json() as { missions?: Mission[] }
        const list = Array.isArray(data.missions) ? data.missions : []
        siliconEntries = list.map(m => siliconEntryFromMission(m))
        siliconVersion += 1
        rebuildIfChanged()
      } catch {
        // Hosted Oasis or offline: explicit path links still work without a local missions folder.
      } finally {
        siliconInFlight = null
      }
    })()
    siliconInFlight = siliconPromise
  }

  const pending: Promise<void>[] = []
  if (carbonPromise) pending.push(carbonPromise)
  if (siliconPromise) pending.push(siliconPromise)
  if (pending.length) await Promise.all(pending)
}

export function getMissionCatalog(): MissionCatalog {
  return catalog
}

export function subscribeMissionCatalog(listener: () => void): () => void {
  ensureCarbonSubscribed()
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Called once at thread level (AgentSessionView) to kick off the shared coalesced catalog refresh. */
export function useEnsureMissionCatalog(): void {
  useEffect(() => {
    void refreshMissionLinkCatalog()
  }, [])
}

/** Pure subscription to the shared Mindcraft mission catalog (triggers no per-row fetches or rebuilds). */
export function useMissionCatalog(): MissionCatalog {
  return useSyncExternalStore(subscribeMissionCatalog, getMissionCatalog, getMissionCatalog)
}

/** Test helper: replace the cached catalog directly. */
export function setMissionCatalogForTest(entries: readonly MissionIndexEntry[]): void {
  siliconEntries = entries.filter(e => e.lane === 'silicon')
  siliconVersion += 1
  builtSiliconVersion = siliconVersion
  lastCarbonSource = getVillageMissions()
  catalog = buildMissionCatalog(entries)
  const now = Date.now()
  lastCarbonFetch = now
  lastSiliconFetch = now
  listeners.forEach(fn => fn())
}

/** Test helper: clear cached fetch timestamps and catalog state for cold-load tests. */
export function resetMissionLinkCatalogForTest(): void {
  siliconEntries = []
  siliconVersion = 0
  builtSiliconVersion = -1
  lastCarbonSource = null
  catalog = emptyMissionCatalog()
  lastCarbonFetch = 0
  lastSiliconFetch = 0
  carbonInFlight = null
  siliconInFlight = null
}
