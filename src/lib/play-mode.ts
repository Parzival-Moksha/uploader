// ░▒▓ PLAY MODE — derived strictly from the world's edit right ▓▒░
// There is no manual Play/Build button or saved setting: the world itself decides.
// A writable world (own local world, own online world, online world with "anyone can edit" on,
// editable hosted demo/sandbox, own slide deck) is buildable (playOnly = false).
// A read-only world (someone else's online world with "anyone can edit" off, Collab guest,
// read-only hosted world/slide deck) is play-only (playOnly = true): clicks select only what you use
// (agent windows, agents, pictures, videos); decorations, crafted scenes, lights and portals cannot
// be selected or grabbed. Scene.tsx publishes the single derived value; event-bus.ts asks before SELECT_OBJECT.

let playActive = false

export function setPlayModeActive(active: boolean): void {
  playActive = active
}

export function isPlayModeActive(): boolean {
  return playActive
}

export interface WorldPlayAccessInput {
  collabGuest: boolean
  isOnlineWorld?: boolean
  onlineWorldCanEdit?: boolean
  /** Accepted for compatibility; never overrides the displayed visit's write authority. */
  isAdmin?: boolean
  homeMetaCanWrite: boolean
  isViewMode: boolean
  isViewModeEditable: boolean
  hasActiveWorldMeta: boolean
}

export interface DerivedWorldPlayAccess {
  canWrite: boolean
  writeKnown: boolean
  playOnly: boolean
}

/**
 * Single source of truth for whether the current world is read-only (play) or editable (build).
 * Derived purely from the displayed visit's edit right (the same authority as
 * `oasisStore.canWriteCurrentWorld()`) — never stored in settings, switched by hand, or
 * overridden by admin-only capabilities. `writeKnown` stays separate for registry loading.
 */
export function deriveWorldPlayOnly(input: WorldPlayAccessInput): DerivedWorldPlayAccess {
  if (input.collabGuest) {
    return { canWrite: false, writeKnown: true, playOnly: true }
  }
  if (input.isOnlineWorld) {
    const canWrite = Boolean(input.onlineWorldCanEdit)
    return { canWrite, writeKnown: true, playOnly: !canWrite }
  }
  const canWrite = input.isViewMode ? Boolean(input.isViewModeEditable) : Boolean(input.homeMetaCanWrite)
  const writeKnown = input.hasActiveWorldMeta || input.isViewMode
  return { canWrite, writeKnown, playOnly: Boolean(writeKnown && !canWrite) }
}

export interface SelectableWorld {
  placedAgentWindows: Array<{ id: string }>
  placedAgentAvatars: Array<{ id: string }>
  placedCatalogAssets: Array<{ id: string; imageUrl?: string | null; videoUrl?: string | null }>
}

/**
 * Removes any legacy saved `rp1Mode` key from parsed `oasis-settings` storage so an old
 * saved "play" toggle can never persist or leave anyone stuck in their own world.
 */
export function stripLegacyPlayModeSetting<T extends Record<string, unknown>>(saved: T): Omit<T, 'rp1Mode'> {
  const { rp1Mode: _legacyRp1Mode, ...rest } = saved
  void _legacyRp1Mode
  return rest
}

/** May a click select this object right now? Deselecting (null) always may. */
export function selectableNow(id: string | null, world: SelectableWorld, play = playActive): boolean {
  if (!id || !play) return true
  if (world.placedAgentWindows.some(w => w.id === id)) return true
  if (world.placedAgentAvatars.some(a => a.id === id)) return true
  return world.placedCatalogAssets.some(a => a.id === id && Boolean(a.imageUrl || a.videoUrl))
}
