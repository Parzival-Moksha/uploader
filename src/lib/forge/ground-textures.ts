// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// GROUND TEXTURES — The skin of the world
// ─═̷─═̷─🌍─═̷─═̷─ Flat plane + PBR textures from open-source libraries ─═̷─═̷─🌍─═̷─═̷─
// CC0 textures from Poly Haven (polyhaven.com) via CDN
// Each ground type: diffuse, normal, roughness maps at 1K resolution
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import groundExtras from '../../../data/ground-presets-extras.json'

export interface GroundPreset {
  id: string
  name: string
  icon: string
  color: string           // fallback color before textures load
  /** Poly Haven asset name — used to build CDN URLs */
  assetName: string
  /** Texture tiling: how many repeats across the ground */
  tileRepeat: number
  /** Direct URL for user-generated textures (bypasses assetName→CDN path) */
  customTextureUrl?: string
  /** Short human label (1-4 words) for agent picking; populated by vision captioning. */
  shortLabel?: string
  /** One-sentence description of the texture. */
  description?: string
}

// ═══════════════════════════════════════════════════════════════════════════════
// LOCAL TEXTURE PATHS — 1K diffuse JPGs in /public/ground/
// Extracted from Poly Haven downloads + compressed. No CDN dependency.
// ═══════════════════════════════════════════════════════════════════════════════

export function getTextureUrls(assetName: string) {
  return {
    diffuse: `/ground/${assetName}_diff_1k.jpg`,
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// GROUND PRESETS — base entries below + override layer in
// data/ground-presets-extras.json. Delete via /api/library/delete-ground.
// ═══════════════════════════════════════════════════════════════════════════════

const _BASE_GROUND_PRESETS: GroundPreset[] = [
  {
    id: 'none',
    name: 'None',
    icon: '⬛',
    color: '#111111',
    assetName: '',
    tileRepeat: 1,
  },
  {
    id: 'grass',
    name: 'Yellow Moss and Rock',
    icon: '🌿',
    color: '#2d5a1e',
    assetName: 'aerial_grass_rock',
    tileRepeat: 8,
  },
  {
    id: 'dirt',
    name: 'Muddy Dirt with Weeds',
    icon: '🟤',
    color: '#6b4e31',
    assetName: 'brown_mud_leaves_01',
    tileRepeat: 6,
  },
  {
    id: 'sand',
    name: 'Sand',
    icon: '🏖️',
    color: '#c2b280',
    assetName: 'coast_sand_rocks_02',
    tileRepeat: 6,
  },
  {
    id: 'stone',
    name: 'Cracked Sandstone',
    icon: '🪨',
    color: '#666666',
    assetName: 'rock_pitted_mossy',
    tileRepeat: 4,
  },
  {
    id: 'snow',
    name: 'Patchy Snow',
    icon: '❄️',
    color: '#e8e8f0',
    assetName: 'snow_field_aerial',
    tileRepeat: 6,
  },
  {
    id: 'cobble',
    name: 'Pale Cobblestone',
    icon: '🧱',
    color: '#888888',
    assetName: 'cobblestone_floor_13',
    tileRepeat: 4,
  },
  {
    id: 'forest',
    name: 'Forest Floor',
    icon: '🌲',
    color: '#3a2f1e',
    assetName: 'forest_ground_04',
    tileRepeat: 6,
  },
  {
    id: 'lava',
    name: 'Red-Brown Rock',
    icon: '🌋',
    color: '#4a4a4a',
    assetName: 'rock_face',
    tileRepeat: 4,
  },
  {
    id: 'concrete',
    name: 'Stained Concrete',
    icon: '🏗️',
    color: '#aaaaaa',
    assetName: 'concrete_floor_02',
    tileRepeat: 4,
  },
  {
    id: 'marble',
    name: 'Sandstone Slabs',
    icon: '🏛️',
    color: '#e0d8cc',
    assetName: 'marble_01',
    tileRepeat: 3,
  },
  {
    id: 'metal',
    name: 'Brown Rusty Diamond Plate',
    icon: '⚙️',
    color: '#555555',
    assetName: 'metal_plate',
    tileRepeat: 8,
  },
  // ─═̷─═̷─ New batch — Feb 2026 ─═̷─═̷─
  {
    id: 'beach',
    name: 'Smooth Grey Sand',
    icon: '🏝️',
    color: '#d4c5a0',
    assetName: 'aerial_beach_01',
    tileRepeat: 6,
  },
  {
    id: 'rocks',
    name: 'Mossy Rocks',
    icon: '🪨',
    color: '#7a7a6a',
    assetName: 'aerial_rocks_04',
    tileRepeat: 4,
  },
  {
    id: 'leaves',
    name: 'Dry Meadow',
    icon: '🍂',
    color: '#5a4a2e',
    assetName: 'forest_leaves_02',
    tileRepeat: 6,
  },
  {
    id: 'leaves2',
    name: 'Dark Leaf Litter',
    icon: '🍁',
    color: '#6b4f28',
    assetName: 'forest_leaves_03',
    tileRepeat: 6,
  },
  {
    id: 'pebbles',
    name: 'River Pebbles',
    icon: '🫧',
    color: '#8a7d6b',
    assetName: 'ganges_river_pebbles',
    tileRepeat: 5,
  },
  {
    id: 'gravel',
    name: 'Orange Sand',
    icon: '🏜️',
    color: '#b8a882',
    assetName: 'gravelly_sand',
    tileRepeat: 6,
  },
  {
    id: 'rocky',
    name: 'Rocky Terrain',
    icon: '⛰️',
    color: '#6b6b5b',
    assetName: 'rocky_terrain_02',
    tileRepeat: 4,
  },
  {
    id: 'snow2',
    name: 'Speckled Snow',
    icon: '☃️',
    color: '#f0f0f8',
    assetName: 'snow_03',
    tileRepeat: 6,
  },
]

const _GROUND_DELETED_IDS = new Set<string>(((groundExtras as { deletedIds?: string[] }).deletedIds) || [])
export const GROUND_PRESETS: GroundPreset[] = [
  ..._BASE_GROUND_PRESETS.filter(p => !_GROUND_DELETED_IDS.has(p.id)),
  ...(((groundExtras as { additions?: GroundPreset[] }).additions) || []),
]

const BUILTIN_RENDERED_PRESET_IDS: ReadonlySet<string> = new Set(
  GROUND_PRESETS.filter(p => p.id !== 'none' && Boolean(p.assetName || p.customTextureUrl)).map(p => p.id),
)
const customRenderedPresetCache = new WeakMap<readonly GroundPreset[], ReadonlySet<string>>()

/** Preset IDs that GroundPlane actually renders (built-in + loaded custom presets with a texture). */
export function renderedGroundPresetIds(customGroundPresets?: readonly GroundPreset[] | null): ReadonlySet<string> {
  if (!customGroundPresets || customGroundPresets.length === 0) return BUILTIN_RENDERED_PRESET_IDS
  const cached = customRenderedPresetCache.get(customGroundPresets)
  if (cached) return cached
  let ids: Set<string> | null = null
  for (const preset of customGroundPresets) {
    if (!preset || preset.id === 'none' || (!preset.assetName && !preset.customTextureUrl)) continue
    if (BUILTIN_RENDERED_PRESET_IDS.has(preset.id)) continue
    if (!ids) ids = new Set(BUILTIN_RENDERED_PRESET_IDS)
    ids.add(preset.id)
  }
  const result: ReadonlySet<string> = ids ?? BUILTIN_RENDERED_PRESET_IDS
  customRenderedPresetCache.set(customGroundPresets, result)
  return result
}

// ▓▓▓▓【G̸R̸O̸U̸N̸D̸】▓▓▓▓ॐ▓▓▓▓【T̸E̸X̸T̸U̸R̸E̸】▓▓▓▓
