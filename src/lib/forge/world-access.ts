import type { OasisMode } from '../oasis-profile'

export type WorldKind =
  | 'core'
  | 'template'
  | 'ffa'
  | 'link-ffa'
  | 'public'
  | 'only-with-link'
  | 'private'

export type StoredWorldVisibility =
  | WorldKind
  | 'public_edit'
  | 'unlisted'
  | 'unlisted_edit'

export type WorldWriteDecision = 'write' | 'fork' | 'deny'

export interface WorldAccessContext {
  userId: string
  mode: OasisMode
  system?: boolean
  admin?: boolean
}

export interface WorldAccessSubject {
  id: string
  userId: string
  visibility?: string | null
}

export class WorldAccessError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status = 403,
  ) {
    super(message)
    this.name = 'WorldAccessError'
  }
}

export const PUBLICLY_READABLE_VISIBILITIES: StoredWorldVisibility[] = [
  'core',
  'template',
  'ffa',
  'public_edit',
  'public',
  'only-with-link',
  'unlisted',
  'unlisted_edit',
]

export const DISCOVERABLE_VISIBILITIES: StoredWorldVisibility[] = [
  'core',
  'template',
  'ffa',
  'public_edit',
  'public',
]

export const FFA_VISIBILITIES: StoredWorldVisibility[] = ['ffa', 'public_edit', 'unlisted_edit']

export function normalizeWorldKind(visibility: string | null | undefined): WorldKind {
  switch ((visibility || 'private').trim()) {
    case 'core':
      return 'core'
    case 'template':
      return 'template'
    case 'ffa':
    case 'public_edit':
      return 'ffa'
    case 'link-ffa':
    case 'unlisted_edit':
      return 'link-ffa'
    case 'public':
      return 'public'
    case 'only-with-link':
    case 'unlisted':
      return 'only-with-link'
    case 'private':
    default:
      return 'private'
  }
}

/**
 * A visibility change that somebody else overtook goes on only with what BOTH settings allow: who may come in (nobody, those
 * with the link, everybody) and whether they may build. Null when the world as it stands allows no more than that: nothing
 * is left to write. So a world never ends more open than either setting. Core and template count as public to look at.
 */
export function visibilityBothAllow(wish: string, now: string | null | undefined): StoredWorldVisibility | null {
  const shape = (visibility: string | null | undefined) => {
    const kind = normalizeWorldKind(visibility)
    const reach = kind === 'private' ? 0 : kind === 'only-with-link' || kind === 'link-ffa' ? 1 : 2
    return { reach, build: kind === 'ffa' || kind === 'link-ffa' }
  }
  const [a, b] = [shape(wish), shape(now)]
  const reach = Math.min(a.reach, b.reach)
  const build = reach > 0 && a.build && b.build
  if (reach === b.reach && build === b.build) return null
  if (reach === a.reach && build === a.build) return toStorageVisibility(wish)
  // Neither of the two: only "everybody looks" against "those with the link build" comes here.
  return reach === 0 ? 'private' : 'unlisted'
}

export function toStorageVisibility(input: string | null | undefined): StoredWorldVisibility | null {
  switch ((input || '').trim()) {
    case 'core':
      return 'core'
    case 'template':
      return 'template'
    case 'ffa':
    case 'public_edit':
      return 'public_edit'
    case 'link-ffa':
    case 'unlisted_edit':
      return 'unlisted_edit'
    case 'public':
      return 'public'
    case 'only-with-link':
    case 'unlisted':
      return 'unlisted'
    case 'private':
      return 'private'
    default:
      return null
  }
}

export function isWorldOwner(ctx: WorldAccessContext, world: WorldAccessSubject): boolean {
  return Boolean(ctx.userId) && ctx.userId === world.userId
}

function hasSystemAccess(ctx: WorldAccessContext): boolean {
  return Boolean(ctx.system || ctx.admin)
}

function hasLocalBypass(ctx: WorldAccessContext): boolean {
  return ctx.mode === 'local'
}

export function canDiscoverWorld(ctx: WorldAccessContext, world: WorldAccessSubject): boolean {
  if (hasSystemAccess(ctx) || hasLocalBypass(ctx) || isWorldOwner(ctx, world)) return true
  const kind = normalizeWorldKind(world.visibility)
  return kind === 'core' || kind === 'template' || kind === 'ffa' || kind === 'public'
}

export function canReadWorld(ctx: WorldAccessContext, world: WorldAccessSubject): boolean {
  if (hasSystemAccess(ctx) || hasLocalBypass(ctx) || isWorldOwner(ctx, world)) return true
  const kind = normalizeWorldKind(world.visibility)
  return (
    kind === 'core' ||
    kind === 'template' ||
    kind === 'ffa' ||
    kind === 'link-ffa' ||
    kind === 'public' ||
    kind === 'only-with-link'
  )
}

export function getWorldWriteDecision(
  ctx: WorldAccessContext,
  world: WorldAccessSubject,
): WorldWriteDecision {
  if (hasSystemAccess(ctx) || hasLocalBypass(ctx)) return 'write'

  const kind = normalizeWorldKind(world.visibility)
  if (kind === 'core') return 'deny'
  if (kind === 'template') return 'deny'
  if (kind === 'ffa' || kind === 'link-ffa') return 'write'
  if (isWorldOwner(ctx, world)) return 'write'
  return 'deny'
}

export function canEditWorldSettings(ctx: WorldAccessContext, world: WorldAccessSubject): boolean {
  if (hasSystemAccess(ctx) || hasLocalBypass(ctx)) return true
  const kind = normalizeWorldKind(world.visibility)
  if (kind === 'core' || kind === 'template') return false
  return isWorldOwner(ctx, world)
}

export function assertCanReadWorld(ctx: WorldAccessContext, world: WorldAccessSubject): void {
  if (!canReadWorld(ctx, world)) {
    throw new WorldAccessError('World not found or not visible to this session', 'world_not_visible', 404)
  }
}

export function assertCanEditWorldSettings(ctx: WorldAccessContext, world: WorldAccessSubject): void {
  if (!canEditWorldSettings(ctx, world)) {
    throw new WorldAccessError('This session cannot change that world', 'world_settings_forbidden')
  }
}
