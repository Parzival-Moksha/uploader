// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// 04515 — Scene Types
// Type definitions for the 3D visualization
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

// ═══════════════════════════════════════════════════════════════════════════════
// SETTINGS
// ═══════════════════════════════════════════════════════════════════════════════

export interface OasisSettings {
  // Post-processing
  bloomEnabled: boolean
  bloomIntensity: number
  vignetteEnabled: boolean
  chromaticEnabled: boolean
  // Visual
  showOrbitTarget: boolean    // Show orbit pivot point as a sphere
  // Background
  skyBackground: string  // 'stars' | 'night001' | 'night004' | 'night007' | 'night008'
  // UI
  uiOpacity: number  // 0.1 to 1.0
  // Agents
  agentActionMode: 'embodied' | 'instant'
  agentWalkSpeed: number
  agentConjureDurationMs: number
  agentScreenshotSettleMs: number
  /** Village: agents take turns through several idles while they wait or work (src/lib/village/agent-idles.ts). */
  agentIdleVariety: boolean
  /** Village: which agents show the glass screen above their desk (src/lib/village/desk-screens.ts). */
  villageDeskScreens: 'off' | 'nearest' | 'all'
  /** Village: the Academy (the skill tree and stone trainees). */
  villageAcademy: boolean
  /** Village: the Academy's skill tree standing in the world (the skill map overlay is the main way in). */
  villageAcademyTree: boolean
  /** Village: film mode, for recording: no T / E / F keys float over agents (the tree has its own switch). */
  villageFilmMode: boolean
  // ─═̷─═̷─⚡ FPS COUNTER ─═̷─═̷─⚡
  fpsCounterEnabled: boolean
  /** The key list at the top right (CAMERA, BACK, TALK, MAP...). Off by default (the owner, 12 Dec): a clean screen, for recording. Settings > Controls. */
  showKeyHints: boolean
  /** The old onboarding chain on a local Oasis (the quest tracker, the spawn primer, Rookie Merlin, Quest Zero, the Portal Zero button). Off by default since One Oasis (grill 1A, 19 Dec); the deployed Oasis always runs it. Settings > Misc. */
  oldOnboarding: boolean
  fpsCounterFontSize: number  // 10-24px
  /** The loading panel (what loads now, MB done, the slowest files): off unless asked for (Settings > Misc). */
  loadingDebugger: boolean
  // ─═̷─═̷─🪟 WINDOW OPACITY ─═̷─═̷─🪟
  // ─═̷─═̷─🎮 CAMERA MODES ─═̷─═̷─🎮
  /** 'third-person-free': third person with the mouse always free, the right button turns (lib/camera-modes.ts). */
  controlMode: 'orbit' | 'noclip' | 'third-person' | 'third-person-free'
  mouseSensitivity: number
  moveSpeed: number
  // ─═̷─═̷─📐 FIELD OF VIEW ─═̷─═̷─📐
  fov: number                 // Camera FOV in degrees (30-120, default 75)
  // ─═̷─═̷─🔲 VISUAL ─═̷─═̷─🔲
  showGrid: boolean           // Toggle the infinite helper grid
  rp1Mode: boolean            // Ready Player 1 — exploration-only, hide all editing UI
  // ─═̷─═̷─⚔ BOLT LAB ─═̷─═̷─⚔
  // Visual design selectors per combat spell. Letters map to design names in
  // the BoltLayer registry (e.g. firebolt A = "Comet Tail", B = "Solar Flare",
  // C = "Phoenix Feather"; lightning D = "Thunderbolt"). Players can swap at
  // runtime via the Lab section in Settings.
  fireboltDesign: 'A' | 'B' | 'C'
  lightningBoltDesign: 'A' | 'B' | 'C' | 'D'
  iceBoltDesign: 'A' | 'B' | 'C'
  /** Each cast picks one of its spell's designs at random (the owner, 5 Dec: 'it should come at random'). */
  boltDesignRandom: boolean
  /** Firebolts leave a grey-black smoke trail (one draw call; off for weak machines: the owner, 5 Dec). */
  boltSmoke: boolean
  /** Studio stations, the agent windows and the desk windows drawn inside the 3D world (HtmlInScene, Chrome/Brave 157+): hidden
   *  behind what stands in front of them. Off: they float on top as before (Anorak 6 Dec: one press back if text is soft
   *  or a click misses on his card). On by default. */
  panelsInScene: boolean
  /** Holding a combat spell, the body faces the aim while it moves and walks sideways/backwards (off: it moves and turns
   *  as unarmed; Anorak, 5 Dec: one way of moving everywhere, lock-on a named toggle). */
  combatLockOn: boolean
  returnAfterFall: boolean
  // ─═̷─═̷─🔊 SOUND LAB ─═̷─═̷─🔊
  // Volume mixers (0-1). spatialAudioEnabled toggles Three.js PositionalAudio
  // for spell effects — when on, bolts emit 3D sound that falls off with
  // distance from the camera/listener.
  masterVolume: number
  sfxVolume: number
  musicVolume: number
  /** Background music on or off (Settings > Sound > Music). Off unless switched on: the owner, 2026-11-24. */
  musicEnabled?: boolean
  ambientVolume: number
  /** Ambience under everything: 'off' | 'wind' | 'birds' | 'drone' (src/lib/ambience.ts). Off unless chosen. */
  ambience?: string
  spatialAudioEnabled: boolean
  // ─═̷─ Per-spell sound selection. Key = spell ID (from src/lib/spellbook.ts),
  // value = the sound `id` from public/audio/spells/manifest.json. Missing
  // entries are merged with DEFAULT_SPELL_SOUNDS at settings load time.
  // Lets the player customize "what does Firebolt sound like?" etc. ─═̷─
  spellSounds: Partial<Record<string, string>>
  // ─═̷─═̷─🅰 FONTS ─═̷─═̷─🅰
  // Picks the active UI font from src/lib/fonts.ts. Applied via
  // resolveFontFamily(settings.uiFont) on opt-in panels (spellbook is the
  // canary). Empty string means "fall back to DEFAULT_FONT".
  uiFont: string
}

// ═══════════════════════════════════════════════════════════════════════════════
// ASSETS
// ═══════════════════════════════════════════════════════════════════════════════

export interface AssetDefinition {
  id: string
  name: string
  path: string
  /** Free-form category string. Common values: platforms, enemies, pickups,
   *  character, nature, guns, props, medieval, urban, vehicles, structures,
   *  furniture, scifi, fantasy, village, avatar; new packs add their own
   *  (e.g. highlands-fantasy, scifi-megakit, fantasy-props, stylized-nature). */
  category: string
  defaultScale: number
  /** Short human label for UI / agent picking; populated by the caption pipeline. */
  shortLabel?: string
  /** One-sentence description; populated by vision captioning. */
  description?: string
  /** Bounding box in meters at defaultScale (computed during import). */
  bbox?: [number, number, number]
  /** Thumbnail URL — auto-generated to /thumbs/<id>.jpg. */
  thumbnail?: string
  /** Free-form tags for search (e.g. ['wood','door','round','medieval']). Populated
   *  by the registration script from filename tokens + category + synonyms. */
  tags?: string[]
}

export interface PlacedAsset {
  id: string
  assetId: string
  assetPath: string  // Direct path for dynamic assets
  assetName: string  // Display name
  position: [number, number, number]
  rotation: [number, number, number]
  scale: number
}

export type PlacementMode = 'neutral' | 'place' | 'delete' | 'transform'

// ▓▓▓▓【0̸4̸5̸1̸5̸】▓▓▓▓ॐ▓▓▓▓【T̸Y̸P̸E̸S̸】▓▓▓▓
