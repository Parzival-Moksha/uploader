// ░▒▓ FRAME REGISTRY — the one list of picture/video/window frames ▓▒░
// The owner, 29 Nov (via Anorak 17:53): "the frames look so 2025... make the frames look fucking amazing... more frames
// that are animated, that move, that look alive", the Baroque kept. Animator draws the new frames
// (src/components/forge/frames/, FRAME_COMPONENTS); this file is everything that names one: the tools' accepted ids,
// the pickers, the guides. Pure and server-safe (no React, no three).
//
// No saved world is rewritten when a frame is retired: an old id maps to its nearest current one where it is read
// (resolveFrameId), so every placed picture keeps a frame, and the tools write current ids.

/**
 * @typedef {object} FrameDef
 * @property {string} id
 * @property {string} label
 * @property {string} icon
 * @property {string} desc
 * @property {boolean} alive  It moves (animated); on a phone or with reduced motion it is drawn still.
 * @property {boolean} [retired]  Still drawn for saved pictures, but no longer offered in a picker or to the tools.
 */

/** Uploads' and placements' default frame. */
export const DEFAULT_FRAME_ID = 'baroque'

/** @type {FrameDef[]} */
export const FRAME_DEFS = [
  { id: 'gilded',    label: 'Gilded',    icon: '🖼️', desc: 'Classic gold museum frame', alive: false },
  { id: 'neon',      label: 'Neon',      icon: '✨', desc: 'Glowing neon cyberpunk border', alive: true },
  { id: 'thin',      label: 'Minimal',   icon: '▫️', desc: 'Hairline black wire frame', alive: false },
  { id: 'baroque',   label: 'Baroque',   icon: '👑', desc: 'Thick ornate royal frame', alive: false },
  { id: 'hologram',  label: 'Hologram',  icon: '🔮', desc: 'Floating holographic projection', alive: true },
  { id: 'rustic',    label: 'Rustic',    icon: '🪵', desc: 'Weathered dark wood', alive: false },
  { id: 'ice',       label: 'Frozen',    icon: '🧊', desc: 'Translucent ice crystal frame', alive: false },
  { id: 'void',      label: 'Void',      icon: '🕳️', desc: 'Dark portal with swirling edge', alive: false },
  { id: 'spaghetti', label: 'Spaghetti', icon: '🍝', desc: 'Tangled glowing wire chaos', alive: true },
  // Prism: its extruded geometry was broken; still drawn for pictures saved with it.
  { id: 'triangle',  label: 'Prism',     icon: '🔺', desc: 'Triangular prism frame', alive: false, retired: true },
  { id: 'fire',      label: 'Inferno',   icon: '🔥', desc: 'Animated fire-colored pulsing border', alive: true },
  { id: 'matrix',    label: 'Matrix',    icon: '💚', desc: 'Green digital rain scanlines', alive: true },
  { id: 'plasma',    label: 'Plasma',    icon: '🌈', desc: 'Color-cycling plasma glow', alive: true },
  { id: 'brutalist', label: 'Brutalist', icon: '🏗️', desc: 'Thick concrete industrial slab', alive: false },
]

/**
 * A retired frame id -> the current frame nearest to its look. Filled when Animator's new set lands (each old frame
 * gets its nearest new one); a mapped id is no longer drawn by its old component.
 */
/** @type {Readonly<Record<string, string>>} */
export const LEGACY_FRAME_MAP = {}

const BY_ID = new Map(FRAME_DEFS.map(def => [def.id, def]))

/** No frame: nothing, '', or 'none'. 'building' is a display mode (a 3D picture building), not a frame. */
const NO_FRAME = new Set(['', 'none', 'building'])

/**
 * The frame to draw for a saved or asked id: a current id as is, a retired one mapped to its nearest current frame,
 * an unknown one or no frame as null.
 */
/** @param {unknown} id @returns {string | null} */
export function resolveFrameId(id) {
  if (typeof id !== 'string') return null
  const key = id.trim().toLowerCase()
  if (NO_FRAME.has(key)) return null
  const mapped = LEGACY_FRAME_MAP[key]
  if (mapped && BY_ID.has(mapped)) return mapped
  return BY_ID.has(key) ? key : null
}

/** @param {unknown} id @returns {FrameDef | null} */
export function frameDef(id) {
  const resolved = resolveFrameId(id)
  return resolved ? BY_ID.get(resolved) ?? null : null
}

/** The frames a picker or a tool offers: current, not retired, not mapped away. */
/** @returns {FrameDef[]} */
export function offeredFrames() {
  return FRAME_DEFS.filter(def => !def.retired && !LEGACY_FRAME_MAP[def.id])
}

/** @returns {string[]} */
export function offeredFrameIds() {
  return offeredFrames().map(def => def.id)
}

/** Every id a tool may be given (current, retired, mapped), so an agent naming an old frame still gets a frame. */
/** @returns {string[]} */
export function acceptedFrameIds() {
  return [...new Set([...FRAME_DEFS.map(def => def.id), ...Object.keys(LEGACY_FRAME_MAP)])]
}

/** One line for a tool description or guide: "baroque (Thick ornate royal frame), neon (... , moves), ...". */
/** @returns {string} */
export function frameGuideLine() {
  return offeredFrames()
    .map(def => `${def.id} (${def.desc}${def.alive ? ', moves' : ''})`)
    .join(', ')
}
