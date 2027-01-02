// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// THE FORGE — Type Definitions
// Where thought becomes form, form becomes type, type becomes matter
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

// ═══════════════════════════════════════════════════════════════════════════════
// REALM SYSTEM
// ═══════════════════════════════════════════════════════════════════════════════

export type RealmId = 'forge'

export interface RealmDefinition {
  id: RealmId
  name: string
  icon: string
  description: string
  color: string
}

export const REALMS: RealmDefinition[] = [
  {
    id: 'forge',
    name: 'The Forge',
    icon: '\u{1F525}',
    description: 'Conjuring sandbox — text to 3D, wizard tools',
    color: '#F97316',
  },
]

// ═══════════════════════════════════════════════════════════════════════════════
// CONJURE PROVIDERS
// ═══════════════════════════════════════════════════════════════════════════════

export type ProviderName = 'meshy' | 'tripo'

export interface ProviderTier {
  id: string
  name: string
  description: string
  estimatedSeconds: number
  estimatedCost: string
  creditCost: number           // 1 credit = $1. Deducted before pipeline starts.
}

export interface ProviderDefinition {
  name: ProviderName
  displayName: string
  envKey: string
  tiers: ProviderTier[]
}

export const TRIPO_CHARACTER_TIER = {
  id: 'character-h35',
  name: 'Tripo H3.5 (Preview)',
  generationPrice: '$0.40',
  rigPrice: '$0.25',
  riggedPrice: '$0.65',
  estimatedSeconds: 90,
  creditCost: 1,
}

export const PROVIDERS: ProviderDefinition[] = [
  {
    name: 'meshy',
    displayName: 'Meshy',
    envKey: 'MESHY_API_KEY',
    // Their API docs, 27 Nov 2026: Meshy 7.1 is the newest ("latest"); text: preview 20 credits + texture 10; from a
    // picture, textured: 30. A Meshy API key needs a paid plan (Pro: 1,000 credits for 19 EUR a month, about 0.02 EUR each).
    tiers: [
      { id: 'refine', name: 'Meshy 7.1, textured', description: 'Meshy 7.1 with PBR textures: 30 Meshy credits (about 0.57 EUR on Pro); needs a paid Meshy plan', estimatedSeconds: 150, estimatedCost: '~0.57 EUR', creditCost: 1 },
      { id: 'preview', name: 'Meshy 7.1, grey', description: 'Meshy 7.1 shape without textures: 20 Meshy credits (about 0.38 EUR on Pro); needs a paid Meshy plan', estimatedSeconds: 45, estimatedCost: '~0.38 EUR', creditCost: 1 },
    ],
  },
  {
    name: 'tripo',
    displayName: 'Tripo',
    envKey: 'TRIPO_API_KEY',
    // Object tiers. The Conjure route selects H3.5 separately for characters.
    tiers: [
      { id: 'premium', name: 'Tripo v3.1', description: 'Tripo v3.1, textured: $0.20 from words, $0.30 from a picture', estimatedSeconds: 60, estimatedCost: '$0.20', creditCost: 1 },
      { id: 'draft', name: 'Tripo v3.0', description: 'Tripo v3.0, the previous model, textured: $0.20 from words, $0.30 from a picture', estimatedSeconds: 50, estimatedCost: '$0.20', creditCost: 1 },
    ],
  },
]

// ═══════════════════════════════════════════════════════════════════════════════
// CREDIT COSTS — 1 credit = $1. Post-processing charged per operation.
// ═══════════════════════════════════════════════════════════════════════════════

export const POST_PROCESS_COSTS: Record<string, number> = {
  texture: 1,
  remesh: 1,
  rig: 1,
  animate: 1,
  craft: 0,  // LLM craft — free by default, dynamically overridden via admin dashboard
}

// New users get this many free credits to try the Forge
export const FREE_CREDITS = 9999  // Local-first: unlimited credits

// ═══════════════════════════════════════════════════════════════════════════════
// CONJURED ASSETS
// ═══════════════════════════════════════════════════════════════════════════════

export type ConjureStatus = 'queued' | 'generating' | 'refining' | 'downloading' | 'ready' | 'failed'

// ═══════════════════════════════════════════════════════════════════════════════
// POST-PROCESSING — Texture, Remesh, and future pipeline steps
// ─═̷─═̷─ Each step produces a new asset linked to its parent ─═̷─═̷─
// ═══════════════════════════════════════════════════════════════════════════════

export type ConjureAction = 'conjure' | 'texture' | 'remesh' | 'rig' | 'animate'
export type PostProcessAction = 'texture' | 'remesh' | 'rig' | 'animate'
export type RemeshQuality = 'low' | 'medium' | 'high' | 'ultra'
export type MeshTopology = 'quad' | 'triangle'

export const REMESH_PRESETS: Record<RemeshQuality, { polycount: number; label: string }> = {
  low:    { polycount: 5_000,   label: 'Low (5K — game-ready)' },
  medium: { polycount: 15_000,  label: 'Medium (15K)' },
  high:   { polycount: 30_000,  label: 'High (30K — default)' },
  ultra:  { polycount: 100_000, label: 'Ultra (100K — sculpture)' },
}

export interface ProcessRequest {
  action: PostProcessAction
  options?: {
    targetPolycount?: number
    topology?: MeshTopology
    texturePrompt?: string
    quality?: RemeshQuality
    // ░▒▓ Character pipeline — rig + animate ▓▒░
    heightMeters?: number               // rigging: character height for skeleton scaling
    animationPresetId?: string          // animate: which of 586 presets to apply
  }
}

export interface ConjuredAsset {
  id: string
  prompt: string
  displayName?: string                 // user-editable name (UI shows this over prompt)
  provider: ProviderName
  tier: string
  providerTaskId: string
  status: ConjureStatus
  progress: number                     // 0-100
  glbPath?: string                     // relative: /conjured/{id}.glb
  thumbnailUrl?: string                // provider thumbnail or local /conjured/{id}_thumb.jpg
  errorMessage?: string
  position: [number, number, number]   // where in The Forge
  scale: number
  rotation: [number, number, number]
  cost?: number
  metadata?: {
    model?: string
    vertexCount?: number
    triangleCount?: number
    fileSizeBytes?: number
    generationTimeMs?: number
  }
  createdAt: string
  completedAt?: string
  // ░▒▓ Post-processing lineage — assets form chains: draft → textured → remeshed ▓▒░
  sourceAssetId?: string               // parent asset this was derived from
  action?: ConjureAction               // what pipeline produced this asset
  // ░▒▓ Character pipeline — A-pose conjurations eligible for rigging ▓▒░
  characterMode?: boolean              // conjured with character intent → enables Rig button
  // ░▒▓ Auto-pipeline flags — chain steps automatically ▓▒░
  autoRig?: boolean                    // auto-rig when generation completes
  autoAnimate?: boolean                // auto-animate when rig completes
  animationPreset?: string             // which animation to apply
}

// ═══════════════════════════════════════════════════════════════════════════════
// CRAFTED SCENES (LLM procedural geometry)
// ═══════════════════════════════════════════════════════════════════════════════

export type PrimitiveType =
  | 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane' | 'capsule' | 'text'
  // Shader primitives — procedural effects rendered with custom GLSL
  | 'flame' | 'flag' | 'crystal' | 'water' | 'particle_emitter' | 'glow_orb' | 'aurora'

// Animation types for crafted primitives — LLM can assign these
export type CraftAnimationType = 'rotate' | 'bob' | 'pulse' | 'swing' | 'orbit'

export interface CraftAnimation {
  type: CraftAnimationType
  speed?: number                 // multiplier, default 1. Higher = faster.
  axis?: 'x' | 'y' | 'z'        // default 'y'. Which axis the animation acts on.
  amplitude?: number             // default 0.5. How far it moves (bob height, swing angle, orbit radius)
}

export interface CraftedPrimitive {
  type: PrimitiveType
  position: [number, number, number]
  rotation?: [number, number, number]
  scale: [number, number, number]
  color: string
  metalness?: number
  roughness?: number
  emissive?: string
  emissiveIntensity?: number
  opacity?: number              // 0-1, <1 enables transparency (glass, water, holograms)
  animation?: CraftAnimation    // optional per-primitive animation
  // Text-specific fields (only when type === 'text')
  text?: string                  // the actual text content
  fontSize?: number              // size in world units, default 1
  textDepth?: number             // extrusion as a fraction of fontSize, default 0.2
  textBevel?: boolean            // rounded letter edges (3 bevel rings), default true; off is ~4x fewer triangles
  textCurveSegments?: number     // points per glyph curve, default 8; 3 reads the same at a metre and costs far less
  anchorX?: 'left' | 'center' | 'right'  // horizontal alignment, default 'center'
  anchorY?: 'top' | 'middle' | 'bottom'  // vertical alignment, default 'middle'
  // Shader primitive parameters
  color2?: string                // secondary color (flame tip, flag accent, crystal highlight)
  color3?: string                // tertiary color (flame tip outer)
  intensity?: number             // glow/emission strength, default 1. Range 0.1-5
  speed?: number                 // animation speed override for shader primitives, default 1
  particleCount?: number         // particle_emitter: number of particles (10-500, default 80)
  particleType?: 'spark' | 'ember' | 'snow' | 'bubble' | 'firefly' | 'dust'  // particle style
  particleSize?: number          // particle_emitter: multiplier on the type's size in metres (0.25-8, default 1)
  seed?: number                  // random seed for variation (0-100, auto-assigned if omitted)
  // Texture mapping — preset-based (safe for remote agents)
  texturePresetId?: string       // references CraftTexturePreset.id from craft-textures.ts
  textureRepeat?: number         // explicit tile repeat override. If omitted, auto-tiled from scale + naturalSizeMeters
}

export interface CraftedScene {
  id: string
  name: string
  prompt: string
  objects: CraftedPrimitive[]
  position: [number, number, number]
  createdAt: string
  thumbnailUrl?: string           // /crafted-thumbs/{id}.jpg — auto-generated on creation
  model?: string                  // LLM model that crafted this (e.g. 'anthropic/claude-sonnet')
}

// ═══════════════════════════════════════════════════════════════════════════════
// CATALOG PLACEMENTS — Pre-made assets placed in the world from ASSET_CATALOG
// ═══════════════════════════════════════════════════════════════════════════════

export type SlideCompanion =
  | { kind: 'model'; id: string; name: string; path: string; scale: number }
  | { kind: 'craft'; scene: CraftedScene }

export interface CatalogPlacement {
  /** Optional collision override for script-made GLBs. Existing catalog models keep their default. */
  solid?: boolean
  id: string                              // unique per placement: `catalog-${catalogId}-${timestamp}`
  catalogId: string                       // references AssetDefinition.id from ASSET_CATALOG
  name: string
  glbPath: string                         // path to the .gltf/.glb file
  /** In an Online World: a model of that world on the room server, instead of glbPath (lib/collab/online-world-models.ts). */
  onlineAssetId?: string
  position: [number, number, number]
  rotation?: [number, number, number]     // Euler angles in radians
  scale: number
  /** When set, renders as a textured plane (generated image) instead of loading GLB */
  imageUrl?: string
  /** When set, renders as a video plane instead of loading GLB */
  videoUrl?: string
  /** Display mode for image placements. Defaults from legacy imageFrameStyle === 'building'. */
  imageDisplayMode?: '2d' | '3d'
  /** Frame style ID — if set, renders a decorative frame around the image/video plane */
  imageFrameStyle?: string
  /** Frame thickness multiplier (default 1, range 0.5-5) */
  imageFrameThickness?: number
  /** The board's own width over height (src/lib/slide-gallery.ts, 1/8..8): the board is drawn at exactly this shape and the whole picture is fitted inside it
   *  (letterboxed or pillarboxed), so a slide layout that spaces boards by this number never meets a board wider than it planned for. Unset: the picture's own shape. */
  imageBoardAspect?: number
  /** Stable per-slide identity that survives slide-drawer renumbering and is distinct on Add Slide duplicates. */
  slideKey?: string
  slideCompanion?: SlideCompanion

  /** The frame on this slide was picked in Slides & Effects. The deck maker writes a frame on every slide for its gallery look; on a PowerPoint stage only a picked one is drawn. */
  slideFramePicked?: boolean
  /** A video an agent placed for him to review (place_media): framed (gilded unless named), its name above it, three
   *  buttons under it (E back 5 s, F play / pause, G forward 15 s). The owner, 1 Dec. */
  reviewControls?: boolean
  /** Beam color for 3D picture-building edges */
  imageBuildingFrameColor?: string
  /** Beam thickness for 3D picture-building edges, in world units */
  imageBuildingFrameThickness?: number
  /** Opacity for image/video placements. Defaults to 1. */
  mediaOpacity?: number
  /** A picture or board that shines by itself: drawn at its own colours, whatever the light around it (a chart at dusk stays readable).
   *  Absent or false: lit by the world like everything else. Videos always shine. */
  imageSelfLit?: boolean
  /** Audio URL for loudspeaker objects */
  audioUrl?: string
  /** Audio volume (0-1, default 1) */
  audioVolume?: number
  /** Max distance for spatial audio falloff (default 10) */
  audioMaxDistance?: number
  /** Whether audio is muted */
  audioMuted?: boolean
}

export type ObjectInteractionAction =
  | {
      type: 'html_overlay'
      title?: string
      url?: string
      html?: string
      opacity?: number
    }
  | {
      type: 'api_call'
      endpoint: string
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
      body?: Record<string, unknown>
    }
  | {
      type: 'spawn_vfx'
      position?: [number, number, number]
      vfxType?: string
    }
  | {
      type: 'audio_toggle'
      audioUrl?: string
      loop?: boolean
      volume?: number
    }
  | {
      type: 'spell'
      spellId: string
    }
  | {
      type: 'focus_agent_window'
      windowId?: string
    }
  | {
      /** Opens the Character menu's Skills tab on an agent's lane (a skills board's E; the Studio, 1 Dec). Nothing else. */
      type: 'open_skills'
      agent?: string
    }

export interface ObjectInteractionConfig {
  label?: string
  radius?: number
  actions: ObjectInteractionAction[]
}

// ═══════════════════════════════════════════════════════════════════════════════
// MESH STATS — The polygon anatomy of a loaded GLB
// ░▒▓ X-ray vision into the geometry that makes up a conjured or catalog object ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

export interface ModelStats {
  triangles: number
  vertices: number
  meshCount: number
  materialCount: number
  boneCount: number
  dimensions: { w: number; h: number; d: number }  // bounding box in world units (W × H × D)
  clips: { name: string; duration: number }[]       // animation clips: name + duration (seconds)
  fileSize?: number                                  // GLB file size in bytes (set via HEAD request)
}

// ═══════════════════════════════════════════════════════════════════════════════
// WORLD LIGHTS — Placeable light sources, per-world, fully persistent
// ─═̷─═̷─💡─═̷─═̷─ Let there be light, and let the user decide where ─═̷─═̷─💡─═̷─═̷─
// ═══════════════════════════════════════════════════════════════════════════════

export type WorldLightType = 'point' | 'spot' | 'directional' | 'ambient' | 'hemisphere' | 'environment'

/** Single source of truth for intensity slider ranges per light type.
 *  Both WizardConsole and ObjectInspector read from here. */
export const LIGHT_INTENSITY_MAX: Record<WorldLightType, number> = {
  spot: 5000,
  point: 500,
  directional: 500,
  ambient: 20,
  hemisphere: 500,
  environment: 50,
}
export const LIGHT_INTENSITY_STEP: Record<WorldLightType, number> = {
  spot: 1,
  point: 0.5,
  directional: 0.5,
  ambient: 0.5,
  hemisphere: 0.5,
  environment: 0.1,
}

export interface WorldLight {
  id: string                              // unique: `light-${type}-${timestamp}`
  /** A name to find it by (add_light, modify_light). */
  label?: string
  type: WorldLightType
  color: string                           // hex color, e.g. '#FFE4B5'
  intensity: number                       // 0-10 range
  position: [number, number, number]      // world position (ignored for ambient)
  /** Spot/directional: target direction. Default [0, -1, 0] (straight down). */
  target?: [number, number, number]
  /** Spot only: cone angle in degrees. Default 45. */
  angle?: number
  /** Hemisphere only: ground color. Default '#3a5f0b'. */
  groundColor?: string
  castShadow?: boolean
  visible?: boolean
}

/** Fresh world = soft IBL + ambient. New worlds should be readable immediately. */
export const DEFAULT_WORLD_LIGHTS: Omit<WorldLight, 'id'>[] = [
  { type: 'environment', color: '#ffffff', intensity: 1.0, position: [0, 0, 0] },
  { type: 'ambient', color: '#ffffff', intensity: 1.0, position: [0, 0, 0] },
]

// ═══════════════════════════════════════════════════════════════════════════════
// MOVEMENT PRESETS — Procedural animation for placed objects
// ─═̷─═̷─ Patrol deferred to v2 (needs visual waypoint editor) ─═̷─═̷─
// ═══════════════════════════════════════════════════════════════════════════════

export type MovementPreset =
  | { type: 'static' }
  | { type: 'spin'; axis: 'x' | 'y' | 'z'; speed: number }
  | { type: 'hover'; amplitude: number; speed: number; offset: number }
  | { type: 'orbit'; radius: number; speed: number; axis: 'xz' | 'xy' | 'yz' }
  | { type: 'bounce'; height: number; speed: number }
  | { type: 'pendulum'; axis: 'x' | 'y' | 'z'; angle: number; speed: number }
  | { type: 'patrol'; radius: number; speed: number; startAngle?: number }

export interface AnimationConfig {
  clipName: string
  loop: 'once' | 'repeat' | 'pingpong'
  speed: number       // 0.25 - 2.0x
}

/** VRM facial expression overrides — values 0-1 for each expression */
export interface VRMExpressionConfig {
  happy?: number
  angry?: number
  sad?: number
  surprised?: number
  relaxed?: number
  // Visemes (mouth shapes for speech/expression)
  aa?: number  // "ah"
  ih?: number  // "ee"
  ou?: number  // "oo"
  ee?: number  // "eh"
  oh?: number  // "oh"
}

export interface ObjectBehavior {
  label?: string      // custom name override
  movement: MovementPreset
  animation?: AnimationConfig
  visible: boolean
  /** Generic F/mobile interaction hook shared by catalog, text, windows, avatars, etc. */
  interaction?: ObjectInteractionConfig
  /** VRM facial expression overrides — set from Joystick panel */
  expressions?: VRMExpressionConfig
  /** RTS-style move-to target. Set by right-clicking ground while object is selected. */
  moveTarget?: [number, number, number]
  /** Movement speed for moveTarget (units/sec). Default 3. */
  moveSpeed?: number
  /** ░▒▓ SPATIAL AUDIO — turns any object into a loudspeaker ▓▒░ */
  audioUrl?: string
  audioVolume?: number       // 0-1, default 1
  audioMaxDistance?: number   // world units, default 15
  audioMuted?: boolean
  audioState?: 'playing' | 'paused' | 'stopped'  // real playback state
  audioLoop?: boolean  // default true
  audioPlaybackScope?: 'shared' | 'local'  // local is client-only, shared writes world behavior
  audioPlaybackId?: string
  audioStartedAt?: string
  audioUpdatedAt?: string
  /** ░▒▓ LIP SYNC — auto-ON when audioUrl set on VRM, toggle for edge cases ▓▒░ */
  lipSyncEnabled?: boolean  // default true when audioUrl is set
}

// ═══════════════════════════════════════════════════════════════════════════════
// API REQUEST/RESPONSE TYPES
// ═══════════════════════════════════════════════════════════════════════════════

export interface ConjureRequest {
  prompt: string
  provider: ProviderName
  tier: string
  // ░▒▓ Character pipeline — A-pose generation for rigging ▓▒░
  characterMode?: boolean
  characterOptions?: CharacterGenerationOptions
  // ░▒▓ Image-to-3D — paste a URL, get geometry ▓▒░
  imageUrl?: string
  // ░▒▓ Auto-pipeline — chain conjure → rig → animate in one shot ▓▒░
  autoRig?: boolean
  autoAnimate?: boolean
  animationPreset?: string              // which animation to auto-apply (e.g. 'walk', 'idle')
}

// ═══════════════════════════════════════════════════════════════════════════════
// CURATED ANIMATION PRESETS — v0.1 ships with a tight set, not the full 586
// ░▒▓ Meshy rig includes FREE walk + run. Everything else costs credits. ▓▒░
// ░▒▓ Tripo presets are built-in per rig type. ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

export interface CuratedAnimation {
  id: string                             // for Tripo: preset name. For Meshy: 'free:walk', 'free:run', or animation_id
  label: string
  provider: ProviderName | 'both'
  free?: boolean                         // true = included with rig, no extra cost
}

export const CURATED_ANIMATIONS: CuratedAnimation[] = [
  // ░▒▓ FREE — bundled with Meshy rig result ▓▒░
  { id: 'free:walk', label: 'Walk (free)', provider: 'meshy', free: true },
  { id: 'free:run', label: 'Run (free)', provider: 'meshy', free: true },
  // ░▒▓ Tripo built-in presets (cost credits but guaranteed to work) ▓▒░
  { id: 'idle', label: 'Idle', provider: 'tripo' },
  { id: 'walk', label: 'Walk', provider: 'tripo' },
  { id: 'run', label: 'Run', provider: 'tripo' },
  { id: 'jump', label: 'Jump', provider: 'tripo' },
  { id: 'slash', label: 'Slash', provider: 'tripo' },
  { id: 'shoot', label: 'Shoot', provider: 'tripo' },
  { id: 'dive', label: 'Dive', provider: 'tripo' },
  { id: 'hurt', label: 'Hurt', provider: 'tripo' },
]

// ═══════════════════════════════════════════════════════════════════════════════
// CHARACTER PIPELINE — From text/image to rigged, animated character
// ─═̷─═̷─ The full alchemy: conjure → texture → remesh → rig → animate ─═̷─═̷─
// ═══════════════════════════════════════════════════════════════════════════════

export interface CharacterGenerationOptions {
  poseMode?: 'a-pose' | 't-pose'     // A-pose = better shoulder deformation (industry standard)
  symmetry?: boolean                   // symmetric mesh = cleaner rig
  topology?: MeshTopology              // quad = animation-ready
}

export interface RigResult {
  riggedGlbUrl?: string
  riggedFbxUrl?: string
  walkAnimUrl?: string                 // FREE walk animation (included with rig, 0 credits)
  runAnimUrl?: string                  // FREE run animation (included with rig, 0 credits)
}

export interface AnimationPreset {
  animation_id: string
  name: string
  category: AnimationCategory
  thumbnail_url?: string
}

export type AnimationCategory =
  | 'DailyActions'
  | 'Fighting'
  | 'Dancing'
  | 'Sports'
  | 'Acrobatics'
  | 'Emotes'
  | 'Others'

export const ANIMATION_CATEGORIES: AnimationCategory[] = [
  'DailyActions', 'Fighting', 'Dancing', 'Sports', 'Acrobatics', 'Emotes', 'Others',
]

// ═══════════════════════════════════════════════════════════════════════════════
// GENERATED IMAGES — Text-to-image via Gemini, per-user
// ═══════════════════════════════════════════════════════════════════════════════

export interface GeneratedImage {
  id: string
  prompt: string
  url: string                    // full-res: /generated-images/{id}.png
  tileUrl: string                // tile-res: /generated-images/{id}_tile.jpg (256×256)
  createdAt: string
  /** Truncated 50-char identifier derived from prompt; lets agents/users find an image without scanning the full prompt. */
  title?: string
}

export interface ConjureResponse {
  id: string
  status: ConjureStatus
  estimatedSeconds?: number
}

export interface ConjureStatusResponse {
  asset: ConjuredAsset
}

export interface CraftRequest {
  prompt: string
}

export interface CraftResponse {
  scene: CraftedScene
}

// ═══════════════════════════════════════════════════════════════════════════════
// PROVIDER INTERFACE (implemented by each provider client)
// ═══════════════════════════════════════════════════════════════════════════════

export interface ConjureProviderClient {
  name: ProviderName
  startGeneration(prompt: string, tier: string, options?: CharacterGenerationOptions & { imageUrl?: string }): Promise<{ taskId: string }>
  checkStatus(taskId: string): Promise<{ status: ConjureStatus; progress: number; resultUrl?: string; thumbnailUrl?: string }>
  downloadResult(resultUrl: string, destPath: string): Promise<void>
}

// ▓▓▓▓【F̸O̸R̸G̸E̸】▓▓▓▓ॐ▓▓▓▓【C̸O̸N̸J̸U̸R̸E̸】▓▓▓▓
