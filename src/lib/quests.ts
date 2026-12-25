// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// ONBOARDING QUEST SYSTEM — "The Noble Eightfold Build"
// 7 steps from zero to builder. Complete them all for 3x XP bonus.
// Progress tracked in localStorage, bonus XP via server.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { awardXp } from '@/hooks/useXp'

// ═══════════════════════════════════════════════════════════════════════════
// QUEST DEFINITIONS
// ═══════════════════════════════════════════════════════════════════════════

export const QUEST_IDS = [
  'open-wizard',
  'place-object',
  'select-object',
  'add-light',
  'set-sky',
  'set-ground',
  'share-world',
] as const

export type QuestId = typeof QUEST_IDS[number]

export interface QuestDef {
  id: QuestId
  number: number
  title: string
  description: string
  icon: string
  doneIcon: string
}

export const QUESTS: QuestDef[] = [
  {
    id: 'open-wizard',
    number: 1,
    title: 'Open the Wizard Console',
    description: 'Open Spells (B) and press Wizard at the top to open your creation engine. Browse the Gallery for ready-made objects, or Conjure 3D models from text.',
    icon: '✨',
    doneIcon: '✅',
  },
  {
    id: 'place-object',
    number: 2,
    title: 'Place an Object',
    description: 'Pick any item from the Gallery or Conjure a model. Click on the ground to place it. Scroll to adjust height.',
    icon: '📍',
    doneIcon: '✅',
  },
  {
    id: 'select-object',
    number: 3,
    title: 'Select & Inspect',
    description: 'Click a placed object to select it. The Inspector opens on the right — transform, animate, customize.',
    icon: '🔧',
    doneIcon: '✅',
  },
  {
    id: 'add-light',
    number: 4,
    title: 'Light Your World',
    description: 'Open the Lights tab in Wizard Console. Add a directional light for sun, point lights for lamps, or IBL for reflections.',
    icon: '💡',
    doneIcon: '✅',
  },
  {
    id: 'set-sky',
    number: 5,
    title: 'Set the Sky',
    description: 'In Wizard Console Settings tab, choose a sky background. It sets the mood for your entire world.',
    icon: '🌅',
    doneIcon: '✅',
  },
  {
    id: 'set-ground',
    number: 6,
    title: 'Paint the Ground',
    description: 'In Wizard Console Settings tab, choose a ground preset or use the brush tool to paint terrain tiles.',
    icon: '🎨',
    doneIcon: '✅',
  },
  {
    id: 'share-world',
    number: 7,
    title: 'Share Your Creation',
    description: 'In the top bar, change world visibility to Public. Copy the link. Anyone can visit your world in 3D.',
    icon: '🌍',
    doneIcon: '✅',
  },
]

// ═══════════════════════════════════════════════════════════════════════════
// QUEST PROGRESS — localStorage-backed, fire-and-forget XP on completion
// ═══════════════════════════════════════════════════════════════════════════

const STORAGE_KEY = 'oasis-quest-progress'

export function getQuestProgress(): Partial<Record<QuestId, boolean>> {
  if (typeof window === 'undefined') return {}
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return {}
    const parsed: unknown = JSON.parse(saved)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Partial<Record<QuestId, boolean>>
    }
    return {}
  } catch { return {} }
}

export function completedQuestCount(): number {
  const progress = getQuestProgress()
  return QUEST_IDS.filter(id => progress[id]).length
}

export function allQuestsComplete(): boolean {
  return completedQuestCount() === QUEST_IDS.length
}

/**
 * Mark a quest as complete. Returns true if it was newly completed (first time).
 * Awards bonus XP on first completion. Awards mega bonus when all 7 done.
 */
export function completeQuest(id: QuestId): boolean {
  if (typeof window === 'undefined') return false // no browser, no progress, nothing to award
  const progress = getQuestProgress()
  if (progress[id]) return false // already done

  progress[id] = true
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress))
  } catch {
    return false // nothing was saved, so nothing is earned: the next completion pays it
  }
  // The first quest a visit finishes: one count on the deployed Oasis (lib/demo-hits.ts; a no-op anywhere else).
  window.dispatchEvent(new CustomEvent('oasis:demo-hit', { detail: { e: 'quest', once: true } }))

  // Award quest step bonus XP
  awardXp('QUEST_STEP_COMPLETE')

  // Check if all quests are now complete
  if (QUEST_IDS.every(qid => progress[qid])) {
    awardXp('QUEST_ALL_COMPLETE')
  }

  // Dispatch custom event so the Guide tab re-renders
  window.dispatchEvent(new CustomEvent('quest-complete', { detail: { id } }))

  return true
}

// ═══════════════════════════════════════════════════════════════════════════
// WORLD-CHANGE TRACKING GUARD — never pay onboarding XP for world loads,
// world switches, room snapshots, or another visitor's edits
// ═══════════════════════════════════════════════════════════════════════════

export interface QuestWorldTrackSlice {
  _worldReady: boolean
  _isReceivingRemoteUpdate: boolean
  _worldFromRoom: boolean
  _loadedObjectCount: number
  _worldLoadedAt: string | null
  _lastRoomSnapshotRevision: number
  activeWorldId: string
  isViewMode: boolean
  viewingWorldId: string | null
  viewingWorldMeta: unknown
  placedCatalogAssets: readonly unknown[]
  selectedObjectId: string | null
  worldLights: readonly unknown[]
  worldSkyBackground: string
  groundPresetId: string
}

let questTrackingSuppressDepth = 0

/** Runs a store update (room snapshot, load, or remote peer mutation) without awarding local onboarding quest XP. */
export function runWithoutQuestTracking<T>(fn: () => T): T {
  questTrackingSuppressDepth++
  try {
    return fn()
  } finally {
    questTrackingSuppressDepth--
  }
}

export function isQuestTrackingSuppressed(): boolean {
  return questTrackingSuppressDepth > 0
}

/**
 * Which of the seven onboarding steps a store transition actually earned.
 * World loads, switches, previews, and room snapshots fill objects, lights, sky, and ground in bulk
 * without the visitor doing anything — only a real edit on an already-ready steady world earns XP.
 */
export function questsFromWorldChange(
  prev: QuestWorldTrackSlice,
  state: QuestWorldTrackSlice,
): QuestId[] {
  const earned: QuestId[] = []
  if (state.selectedObjectId && !prev.selectedObjectId) {
    earned.push('select-object')
  }
  const steadyWorld =
    prev._worldReady &&
    state._worldReady &&
    !prev._isReceivingRemoteUpdate &&
    !state._isReceivingRemoteUpdate &&
    state.activeWorldId === prev.activeWorldId &&
    state.isViewMode === prev.isViewMode &&
    state.viewingWorldId === prev.viewingWorldId &&
    state.viewingWorldMeta === prev.viewingWorldMeta &&
    state._worldFromRoom === prev._worldFromRoom &&
    state._loadedObjectCount === prev._loadedObjectCount &&
    state._worldLoadedAt === prev._worldLoadedAt &&
    state._lastRoomSnapshotRevision === prev._lastRoomSnapshotRevision
  if (!steadyWorld) return earned

  if (state.placedCatalogAssets.length > prev.placedCatalogAssets.length) {
    earned.push('place-object')
  }
  if (state.worldLights.length > prev.worldLights.length) {
    earned.push('add-light')
  }
  if (state.worldSkyBackground !== prev.worldSkyBackground && prev.worldSkyBackground) {
    earned.push('set-sky')
  }
  if (state.groundPresetId !== prev.groundPresetId && prev.groundPresetId !== undefined) {
    earned.push('set-ground')
  }
  return earned
}
