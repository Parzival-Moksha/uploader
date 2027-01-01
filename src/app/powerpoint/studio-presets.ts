// Alive 3D Halliday PowerPoint Studio presets, transitions, and 2way.space live audience plan builder.
// Pure data & validation helpers (zero Three.js / React imports) so unit tests run instantaneously in Node.
// Preset, sky, and transition IDs match Architect's 40eefe7af (src/lib/powerpoint-presets.ts).
// Alignment IDs match that list, plus carousel.
// Interactive slide schema matches Euler's PresentationRoom.ts (28dc25f1a) byte-for-byte.

import {
  STUDIO_ALIGNMENT_LAYOUT_MAP,
  STUDIO_PRESET_WORLD_MAP,
  buildPresentationPlan,
  clampTransitionSec,
  remapAudiencePlanForBoards,
  sanitizeAudiencePlan,
  sanitizeSlideStudio,
  transitionToLegacyEffect,
  validateAudienceSlide,
  type AppliedSlideStudio,
  type AudiencePlan,
  type AudiencePollSpec,
  type AudienceSlideDraft,
  type AudienceSlideKind,
  type HallidayPresetId,
  type LegacySlideEffect,
  type NormalizedSlideStudio,
  type StudioAlignmentId,
  type StudioSkyId,
  type StudioTransitionId,
} from '@/lib/powerpoint-studio-contract'

export {
  STUDIO_ALIGNMENT_LAYOUT_MAP,
  STUDIO_PRESET_WORLD_MAP,
  buildPresentationPlan,
  clampTransitionSec,
  remapAudiencePlanForBoards,
  sanitizeAudiencePlan,
  sanitizeSlideStudio,
  transitionToLegacyEffect,
  validateAudienceSlide,
  type AppliedSlideStudio,
  type AudiencePlan,
  type AudiencePollSpec,
  type AudienceSlideDraft,
  type AudienceSlideKind,
  type HallidayPresetId,
  type LegacySlideEffect,
  type NormalizedSlideStudio,
  type StudioAlignmentId,
  type StudioSkyId,
  type StudioTransitionId,
}

export interface HallidayPresetDef {
  id: HallidayPresetId
  title: string
  subtitle: string
  badge: string
  /** Backwards-compatible style value passed to /api/slides/create today. */
  apiStyle: 'boards' | 'stars'
  defaultSky: Exclude<StudioSkyId, 'auto'>
  /** Live 3D backdrop visual palette for HallidayWelcomeScene. */
  palette: {
    bgTop: string
    bgBottom: string
    fog: string
    ringMetal: string
    ringEmissive: string
    frameFill: string
    frameEdge: string
    dustColor: string
    accentHex: string
    ambientIntensity: number
    floorGrid: string
    floorOpacity: number
  }
}

export const HALLIDAY_PRESETS: readonly HallidayPresetDef[] = [
  {
    id: 'halliday-vault',
    title: 'Halliday Starlight Vault',
    subtitle: 'Orbiting brass rings, holographic frames & golden stardust',
    badge: 'Signature',
    apiStyle: 'stars',
    defaultSky: 'starlight',
    palette: {
      bgTop: '#070a1c',
      bgBottom: '#161130',
      fog: '#0c0d24',
      ringMetal: '#d9a441',
      ringEmissive: '#784e12',
      frameFill: '#121833',
      frameEdge: '#f3c37a',
      dustColor: '#fde68a',
      accentHex: '#f3c37a',
      ambientIntensity: 0.72,
      floorGrid: '#6366f1',
      floorOpacity: 0.22,
    },
  },
  {
    id: 'oasis-courtyard',
    title: 'Oasis Courtyard',
    subtitle: 'Warm sunlit sandstone, golden fireflies & open horizon',
    badge: 'Warm',
    apiStyle: 'boards',
    defaultSky: 'dawn',
    palette: {
      bgTop: '#311a36',
      bgBottom: '#824024',
      fog: '#4d2724',
      ringMetal: '#f5b056',
      ringEmissive: '#b45309',
      frameFill: '#302016',
      frameEdge: '#fcd34d',
      dustColor: '#fef08a',
      accentHex: '#fb923c',
      ambientIntensity: 1.15,
      floorGrid: '#f59e0b',
      floorOpacity: 0.30,
    },
  },
  {
    id: 'gallery-hall',
    title: 'Architectural Gallery',
    subtitle: 'Quiet museum light, marble floor & serene stone spacing',
    badge: 'Clean',
    apiStyle: 'boards',
    defaultSky: 'twilight',
    palette: {
      bgTop: '#1a314c',
      bgBottom: '#3e5e7a',
      fog: '#28425c',
      ringMetal: '#e2e8f0',
      ringEmissive: '#64748b',
      frameFill: '#223448',
      frameEdge: '#f1f5f9',
      dustColor: '#f0f9ff',
      accentHex: '#93c5fd',
      ambientIntensity: 1.22,
      floorGrid: '#bae6fd',
      floorOpacity: 0.24,
    },
  },
  {
    id: 'cyber-stage',
    title: 'Neon Keynote Stage',
    subtitle: 'Cyber dusk theater, cyan-magenta beams & electric metal floor',
    badge: 'Stage',
    apiStyle: 'stars',
    defaultSky: 'obsidian',
    palette: {
      bgTop: '#04050e',
      bgBottom: '#150826',
      fog: '#090616',
      ringMetal: '#22d3ee',
      ringEmissive: '#0891b2',
      frameFill: '#0c1026',
      frameEdge: '#e879f9',
      dustColor: '#67e8f9',
      accentHex: '#22d3ee',
      ambientIntensity: 0.65,
      floorGrid: '#ec4899',
      floorOpacity: 0.32,
    },
  },
  {
    id: 'vanilla-procedural',
    title: 'Vanilla Procedural',
    subtitle: 'Pure procedural horizon, zero ornament — slides take center stage',
    badge: 'Pure',
    apiStyle: 'boards',
    defaultSky: 'twilight',
    palette: {
      bgTop: '#0f172a',
      bgBottom: '#1e293b',
      fog: '#141e33',
      ringMetal: '#64748b',
      ringEmissive: '#1e293b',
      frameFill: '#111827',
      frameEdge: '#38bdf8',
      dustColor: '#bae6fd',
      accentHex: '#38bdf8',
      ambientIntensity: 0.85,
      floorGrid: '#38bdf8',
      floorOpacity: 0.14,
    },
  },
] as const

export interface StudioAlignmentDef {
  id: StudioAlignmentId
  title: string
  hint: string
  apiLayout: 'circle' | 'alley' | 'zigzag'
}

export const STUDIO_ALIGNMENTS: readonly StudioAlignmentDef[] = [
  { id: 'places', title: 'Slide Places', hint: 'Curated focal spots in space', apiLayout: 'circle' },
  { id: 'alley-45', title: '45° Alley', hint: 'Angled left/right gallery walk', apiLayout: 'zigzag' },
  { id: 'straight-gallery', title: 'Straight Gallery', hint: 'Classic corridor, twin walls', apiLayout: 'alley' },
  { id: 'amphitheater-arc', title: 'Amphitheater Arc', hint: 'Wide curved panorama', apiLayout: 'circle' },
  { id: 'orbital-ring', title: 'Orbital Ring', hint: '360° floating Halliday ring', apiLayout: 'circle' },
  { id: 'carousel', title: 'Carousel', hint: 'Ring, stood off to one side', apiLayout: 'circle' },
] as const

export interface StudioSkyDef {
  id: StudioSkyId
  title: string
  top: string
  bottom: string
}

export const STUDIO_SKIES: readonly StudioSkyDef[] = [
  { id: 'auto', title: 'Auto', top: '#0b1026', bottom: '#1e1638' },
  { id: 'starlight', title: 'Starlight', top: '#040717', bottom: '#141132' },
  { id: 'dawn', title: 'Dawn', top: '#241432', bottom: '#6b3428' },
  { id: 'oasis-day', title: 'Oasis Day', top: '#142942', bottom: '#2e4e68' },
  { id: 'twilight', title: 'Twilight', top: '#121536', bottom: '#3a2448' },
  { id: 'obsidian', title: 'Obsidian', top: '#03040a', bottom: '#0e0a1a' },
] as const

export interface StudioTransitionDef {
  id: StudioTransitionId
  title: string
  hint: string
}

export const STUDIO_TRANSITIONS: readonly StudioTransitionDef[] = [
  { id: 'fly-through', title: 'Fly-Through', hint: 'Smooth glide along the path' },
  { id: 'crossfade', title: 'Crossfade', hint: 'Soft dissolve into the next board' },
  { id: 'cut', title: 'Cut', hint: 'Instant snap for fast decks' },
  { id: 'orbit-swoop', title: 'Orbit Swoop', hint: 'Cinematic arc around the ring' },
  { id: 'rise-reveal', title: 'Rise Reveal', hint: 'Slide lifts into view from below' },
] as const

export interface AudienceKindDef {
  id: AudienceSlideKind
  title: string
  short: string
  defaultQuestion: string
  needsOptions: boolean
  needsCorrect: boolean
}

export const AUDIENCE_SLIDE_KINDS: readonly AudienceKindDef[] = [
  { id: 'poll', title: 'Live Poll', short: '2–4 choices', defaultQuestion: 'Which world style should we walk next?', needsOptions: true, needsCorrect: false },
  { id: 'words', title: 'Word Cloud', short: 'Live words', defaultQuestion: 'One word for what you want to build?', needsOptions: false, needsCorrect: false },
  { id: 'rating', title: 'Rating Scale', short: '1 to 5', defaultQuestion: 'How ready are you for 3D slides?', needsOptions: false, needsCorrect: false },
  { id: 'quiz', title: 'Quiz', short: 'Scored Q', defaultQuestion: 'What key steps to the next slide?', needsOptions: true, needsCorrect: true },
  { id: 'qa', title: 'Q&A', short: 'Audience Qs', defaultQuestion: 'Drop your questions for Q&A', needsOptions: false, needsCorrect: false },
  { id: 'text', title: 'Open Text', short: 'Free reply', defaultQuestion: 'What idea should we test live?', needsOptions: false, needsCorrect: false },
] as const

export function getPresetById(id: HallidayPresetId): HallidayPresetDef {
  return HALLIDAY_PRESETS.find(p => p.id === id) ?? HALLIDAY_PRESETS[0]
}

export function getAlignmentById(id: StudioAlignmentId): StudioAlignmentDef {
  return STUDIO_ALIGNMENTS.find(a => a.id === id) ?? STUDIO_ALIGNMENTS[0]
}

export function resolveSkyColors(preset: HallidayPresetDef, sky: StudioSkyId): { top: string; bottom: string } {
  if (sky === 'auto') return { top: preset.palette.bgTop, bottom: preset.palette.bgBottom }
  const found = STUDIO_SKIES.find(s => s.id === sky)
  return found ? { top: found.top, bottom: found.bottom } : { top: preset.palette.bgTop, bottom: preset.palette.bgBottom }
}

export function createDefaultAudienceSlide(kind: AudienceSlideKind, afterSlide = 2): AudienceSlideDraft {
  const meta = AUDIENCE_SLIDE_KINDS.find(k => k.id === kind) ?? AUDIENCE_SLIDE_KINDS[0]
  const options = kind === 'quiz'
    ? ['PageDown', 'Alt+F4', 'CapsLock']
    : kind === 'poll'
      ? ['Starlight Vault', 'Oasis Courtyard', 'Neon Stage']
      : []
  return {
    id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    kind,
    afterSlide: Math.max(1, Math.round(afterSlide)),
    question: meta.defaultQuestion,
    options,
    correct: 0,
  }
}

export function defaultDemoAudienceSlides(): AudienceSlideDraft[] {
  return [
    {
      id: 'demo-poll-1',
      kind: 'poll',
      afterSlide: 2,
      question: 'Which 3D world style feels best?',
      options: ['Starlight Vault', 'Oasis Courtyard', 'Neon Stage'],
      correct: 0,
    },
    {
      id: 'demo-words-1',
      kind: 'words',
      afterSlide: 4,
      question: 'One word for 3D presentations?',
      options: [],
      correct: 0,
    },
  ]
}

export interface StudioDeckConfig {
  preset: HallidayPresetId
  alignment: StudioAlignmentId
  sky: StudioSkyId
  transition: StudioTransitionId
  transitionSec: number
  audienceEnabled: boolean
  audienceSlides: AudienceSlideDraft[]
}

export function buildStudioCreatePayload(input: {
  deck: string
  count: number
  name: string
  config: StudioDeckConfig
}) {
  const preset = getPresetById(input.config.preset)
  const alignment = getAlignmentById(input.config.alignment)
  const transitionSec = clampTransitionSec(input.config.transitionSec)
  const audiencePlan = input.config.audienceEnabled
    ? buildPresentationPlan(input.count, input.config.audienceSlides)
    : null

  // Every field here is genuinely applied & persisted onto the created 5-world slidePlaces deck
  // (preset, alignment, sky, transition, transitionSec on WorldState; audiencePlan in presenter-only storage).
  return {
    deck: input.deck,
    count: input.count,
    style: preset.apiStyle,
    layout: alignment.apiLayout,
    name: input.name.slice(0, 80),
    studio: {
      preset: preset.id,
      alignment: alignment.id,
      sky: input.config.sky,
      transition: input.config.transition,
      transitionSec,
      audienceEnabled: Boolean(audiencePlan),
      ...(audiencePlan ? { audiencePlan } : {}),
    },
  }
}

const STORAGE_LAST_KEY = 'oasis.powerpoint.studio.form-prefs'

export function saveStudioFormPrefs(config: StudioDeckConfig): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_LAST_KEY, JSON.stringify(config))
  } catch { /* storage blocked */ }
}

export function loadSavedStudioFormPrefs(): Partial<StudioDeckConfig> | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STORAGE_LAST_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StudioDeckConfig>
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/** 5 crisp, local canvas-rendered demo slides describing the exact 3D gallery that opens. */
export const DEMO_DECK_SLIDES: ReadonlyArray<{ eyebrow: string; title: string; body: string; accent: string; bgA: string; bgB: string }> = [
  {
    eyebrow: 'THE OASIS · 3D PRESENTATIONS',
    title: 'Walk Inside Your Slides',
    body: 'Drop any PDF or photo deck and step straight into a 3D gallery — on desktop, phone, or Quest VR.',
    accent: '#f3c37a',
    bgA: '#0b1026',
    bgB: '#1f163c',
  },
  {
    eyebrow: '5 LIVE WORLDS · 6 ALIGNMENTS',
    title: 'One Deck, Five Living Worlds',
    body: 'Switch live between Halliday Vault, Oasis Courtyard, Architectural Gallery, Neon Stage, and Vanilla Procedural right inside the presentation drawer.',
    accent: '#38bdf8',
    bgA: '#0a192f',
    bgB: '#1a2a4a',
  },
  {
    eyebrow: '5 TUNABLE TRANSITIONS · 0 TO 4 S',
    title: 'Fly, Swoop, Rise, Fade, or Cut',
    body: 'Press PageDown or PageUp to fly through slides, orbit-swoop, rise-reveal, crossfade, or snap-cut at your chosen speed.',
    accent: '#fb923c',
    bgA: '#231420',
    bgB: '#4a251c',
  },
  {
    eyebrow: '2WAY.SPACE PRESENTER CARDS',
    title: 'Private Cards Ready for Live Poll',
    body: 'Polls, Word Clouds, Ratings, Quizzes, Q&A, and Open Text save privately for the presenter and pre-load in Live Poll when the local poll room is running.',
    accent: '#e879f9',
    bgA: '#160926',
    bgB: '#2e1048',
  },
  {
    eyebrow: 'ZERO INSTALL · ONE LINK',
    title: 'Share or Present Anytime',
    body: 'Send the gallery link or QR code, press Start Presentation, and step through every slide in 3D.',
    accent: '#34d399',
    bgA: '#071f1d',
    bgB: '#123b35',
  },
]

export async function generateDemoDeckFiles(): Promise<File[]> {
  const files: File[] = []
  for (let i = 0; i < DEMO_DECK_SLIDES.length; i += 1) {
    const slide = DEMO_DECK_SLIDES[i]
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 900
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unavailable')

    const grad = ctx.createLinearGradient(0, 0, 1600, 900)
    grad.addColorStop(0, slide.bgA)
    grad.addColorStop(1, slide.bgB)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 1600, 900)

    // Subtle Halliday golden ring accent
    ctx.strokeStyle = `${slide.accent}44`
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(1320, 220, 240, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(1320, 220, 175, 0, Math.PI * 2)
    ctx.stroke()

    // Architectural border
    ctx.strokeStyle = `${slide.accent}88`
    ctx.lineWidth = 6
    ctx.strokeRect(46, 46, 1508, 808)

    // Eyebrow
    ctx.fillStyle = slide.accent
    ctx.font = '700 28px "Segoe UI", system-ui, sans-serif'
    ctx.fillText(slide.eyebrow, 110, 200)

    // Title
    ctx.fillStyle = '#f8fafc'
    ctx.font = '800 84px "Segoe UI", system-ui, sans-serif'
    ctx.fillText(slide.title, 110, 330, 1380)

    // Accent bar
    ctx.fillStyle = slide.accent
    ctx.fillRect(110, 380, 160, 8)

    // Body (word-wrapped cleanly)
    ctx.fillStyle = '#cbd5e1'
    ctx.font = '500 40px "Segoe UI", system-ui, sans-serif'
    const words = slide.body.split(' ')
    let line = ''
    let y = 475
    for (const w of words) {
      const test = line ? `${line} ${w}` : w
      if (ctx.measureText(test).width > 1340 && line) {
        ctx.fillText(line, 110, y)
        line = w
        y += 58
      } else {
        line = test
      }
    }
    if (line) ctx.fillText(line, 110, y)

    // Footer slide badge
    ctx.fillStyle = 'rgba(248,250,252,0.5)'
    ctx.font = '600 24px "Segoe UI", system-ui, sans-serif'
    ctx.fillText(`04515 · Interactive 3D Demo Deck`, 110, 795)
    ctx.fillText(`${i + 1} / ${DEMO_DECK_SLIDES.length}`, 1410, 795)

    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88))
    if (!blob) throw new Error('Failed to encode demo slide')
    files.push(new File([blob], `oasis-demo-slide-${i + 1}.jpg`, { type: 'image/jpeg', lastModified: Date.now() + i }))
  }
  return files
}
