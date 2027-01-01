import type { CraftedScene } from '../conjure/types'
import type { AgentWindowType, BrowserSurfaceMode } from '../agent-window-types'
import type { AgentWindowRenderMode } from '../agent-window-renderers'
import type { PortalAction, PortalGateVariant } from '../portal-gates'
import type { SpatialWebObject } from '../spatial-web'

export type PlacementVfxType =
  | 'realitydetonation'
  | 'dimensionalmaw'
  | 'hexstorm'
  | 'singularitydrop'
  | 'groundslam'
  | 'stonespikes'
  | 'tidalnova'
  | 'tornado'
  | 'waterimpact'
  | 'skypillar'
  | 'prismshatter'
  | 'inkbloom'
  | 'fireflies'
  | 'confettipop'
  | 'random'

export const PLACEMENT_VFX_LIST: Exclude<PlacementVfxType, 'random'>[] = [
  'realitydetonation',
  'dimensionalmaw',
  'hexstorm',
  'singularitydrop',
  'groundslam',
  'stonespikes',
  'tidalnova',
  'tornado',
  'waterimpact',
  'skypillar',
  'prismshatter',
  'inkbloom',
  'fireflies',
  'confettipop',
]

/**
 * The placement effects the owner deleted (4 Dec: he judged each in Settings) and what plays instead when one is still
 * somebody's saved choice (his setting, a world's object action, a seed): Reality Detonation for the blasts, Ground
 * Slam for the rest. Never nothing, never an error.
 */
export const RETIRED_PLACEMENT_VFX: Record<string, Exclude<PlacementVfxType, 'random'>> = {
  sparkburst: 'realitydetonation',
  meteorimpact: 'realitydetonation',
  quantumcollapse: 'realitydetonation',
  phoenixascension: 'realitydetonation',
  stellarforge: 'realitydetonation',
  runeflash: 'groundslam',
  portalring: 'groundslam',
  sigilpulse: 'groundslam',
  dimensionalrift: 'groundslam',
  crystalgenesis: 'groundslam',
  arcanebloom: 'groundslam',
  voidanchor: 'groundslam',
}

/** A stored or requested effect name as one that exists: itself, its stand-in, or undefined (unknown). */
export function normalizePlacementVfx(raw: unknown): PlacementVfxType | undefined {
  if (typeof raw !== 'string') return undefined
  if (raw === 'random' || (PLACEMENT_VFX_LIST as string[]).includes(raw)) return raw as PlacementVfxType
  return RETIRED_PLACEMENT_VFX[raw]
}

export interface PlacementPending {
  type: 'catalog' | 'conjured' | 'crafted' | 'library' | 'image' | 'video' | 'agent' | 'light' | 'portal' | 'spatialWeb'
  catalogId?: string
  /** Which spell's placement this is (three spells' random object): only that exact pending counts as its cast. */
  spellToken?: string
  name: string
  path?: string
  defaultScale?: number
  sceneId?: string
  craftedScene?: CraftedScene
  imageUrl?: string
  imagePlacement?: { scale: number; lift: number }
  /** A picture or video whose shape is still being read: its size is not final, so a click does not place it yet (media-area.ts). */
  sizing?: boolean
  videoUrl?: string
  audioUrl?: string
  mediaOpacity?: number
  imageFrameStyle?: string
  imageFrameThickness?: number
  /** A copied picture that shines by itself keeps doing so (CatalogPlacement.imageSelfLit). */
  imageSelfLit?: boolean
  agentType?: AgentWindowType
  npcId?: string
  agentSessionId?: string
  agentRenderMode?: AgentWindowRenderMode
  agentSurfaceUrl?: string
  agentBrowserSurfaceMode?: BrowserSurfaceMode
  agentFrameStyle?: string
  agentFrameThickness?: number
  lightType?: 'point' | 'spot'
  portalVariant?: PortalGateVariant
  portalTargetWorldId?: string
  portalTargetWorldName?: string
  portalAction?: PortalAction
  portalDirection?: 'one-way' | 'two-way'
  /** Portal Craft's "New world": the world is made when the portal is put down (src/lib/forge/portal-new-world.ts). */
  portalNewWorld?: import('./portal-new-world').PortalNewWorld
  spatialWebObject?: SpatialWebObject
}
