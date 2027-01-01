// Shared, pure contract for /powerpoint Halliday Studio -> /api/slides/create -> createWorldFromSlides -> PollStage.
// Zero React / Three / Next / Prisma imports so server routes, MCP tools, client pages, and tests share one source of truth.
//
// Preset, transition, and sky IDs match Architect's 40eefe7af (src/lib/powerpoint-presets.ts).
// Alignment IDs match that list, plus carousel.
// Audience plan validation matches Euler's 28dc25f1a (packages/oasis-room-server/src/rooms/PresentationRoom.ts) readPlan byte-for-byte.

export type HallidayPresetId =
  | 'halliday-vault'
  | 'oasis-courtyard'
  | 'gallery-hall'
  | 'cyber-stage'
  | 'vanilla-procedural'

export type StudioAlignmentId =
  | 'places'
  | 'alley-45'
  | 'straight-gallery'
  | 'amphitheater-arc'
  | 'orbital-ring'
  | 'carousel'

export type StudioSkyId =
  | 'auto'
  | 'starlight'
  | 'dawn'
  | 'oasis-day'
  | 'twilight'
  | 'obsidian'

export type StudioTransitionId =
  | 'fly-through'
  | 'crossfade'
  | 'cut'
  | 'orbit-swoop'
  | 'rise-reveal'

export type LegacySlideEffect = 'fly' | 'fade' | 'cut'

/** Exact 6 interactive audience slide kinds from Euler's PresentationRoom.ts (28dc25f1a). */
export type AudienceSlideKind = 'poll' | 'words' | 'rating' | 'quiz' | 'qa' | 'text'

export interface AudiencePollSpec {
  kind: AudienceSlideKind
  question: string
  options: string[]
  correct?: number
}

export interface AudiencePlan {
  boards: number
  inserts: Array<{ after: number; poll: AudiencePollSpec }>
}

export interface AudienceSlideDraft {
  id: string
  kind: AudienceSlideKind
  afterSlide: number
  question: string
  options: string[]
  correct: number
}

export interface NormalizedSlideStudio {
  preset: HallidayPresetId
  alignment: StudioAlignmentId
  sky: StudioSkyId
  transition: StudioTransitionId
  transitionSec: number
  skyBackgroundId: string
  groundPresetId: string
  slideEffect: LegacySlideEffect
  audiencePlan: AudiencePlan | null
}

export interface AppliedSlideStudio {
  preset: HallidayPresetId
  alignment: StudioAlignmentId
  sky: StudioSkyId
  skyBackgroundId: string
  groundPresetId: string
  transition: StudioTransitionId
  slideEffect: LegacySlideEffect
  transitionSec: number
  placeCount: number
  audienceCardCount: number
}

export const STUDIO_PRESET_WORLD_MAP: Record<HallidayPresetId, { skyId: string; groundId: string; apiStyle: 'boards' | 'stars' }> = {
  'halliday-vault': { skyId: 'night007', groundId: 'none', apiStyle: 'stars' },
  'oasis-courtyard': { skyId: 'clear_day', groundId: 'sand', apiStyle: 'boards' },
  'gallery-hall': { skyId: 'oasis_dusk', groundId: 'marble', apiStyle: 'boards' },
  'cyber-stage': { skyId: 'cyber_dusk', groundId: 'metal', apiStyle: 'stars' },
  'vanilla-procedural': { skyId: 'clear_day', groundId: 'grass', apiStyle: 'boards' },
}

export const STUDIO_SKY_WORLD_MAP: Record<StudioSkyId, string> = {
  auto: '',
  starlight: 'night007',
  dawn: 'dawn',
  'oasis-day': 'clear_day',
  twilight: 'oasis_dusk',
  obsidian: 'night_preset',
}

export const STUDIO_ALIGNMENT_LAYOUT_MAP: Record<StudioAlignmentId, 'circle' | 'alley' | 'zigzag'> = {
  places: 'circle',
  'alley-45': 'zigzag',
  'straight-gallery': 'alley',
  'amphitheater-arc': 'circle',
  'orbital-ring': 'circle',
  carousel: 'circle',
}

const PRESET_IDS = Object.keys(STUDIO_PRESET_WORLD_MAP) as HallidayPresetId[]
const ALIGNMENT_IDS = Object.keys(STUDIO_ALIGNMENT_LAYOUT_MAP) as StudioAlignmentId[]
const SKY_IDS = Object.keys(STUDIO_SKY_WORLD_MAP) as StudioSkyId[]
const TRANSITION_IDS: readonly StudioTransitionId[] = ['fly-through', 'crossfade', 'cut', 'orbit-swoop', 'rise-reveal']
const AUDIENCE_KINDS: readonly AudienceSlideKind[] = ['poll', 'words', 'rating', 'quiz', 'qa', 'text']

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
}

export function clampTransitionSec(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return 1.25
  return Math.round(Math.min(4, Math.max(0, n)) * 4) / 4
}

export function transitionToLegacyEffect(transition: StudioTransitionId): LegacySlideEffect {
  if (transition === 'crossfade') return 'fade'
  if (transition === 'cut') return 'cut'
  return 'fly'
}

export function resolveWorldSkyId(preset: HallidayPresetId, sky: StudioSkyId): string {
  const explicit = STUDIO_SKY_WORLD_MAP[sky]
  return explicit || STUDIO_PRESET_WORLD_MAP[preset].skyId
}

/**
 * Validates one audience slide draft against Euler's exact PresentationRoom.ts `readPoll` rules
 * (question 1..80 chars without control chars; poll/quiz 2..4 unique options 1..30 chars; rating 1..5).
 */
export function validateAudienceSlide(draft: {
  kind?: unknown
  question?: unknown
  options?: unknown
  correct?: unknown
}): { ok: true; poll: AudiencePollSpec } | { ok: false; reason: string } {
  const kind: AudienceSlideKind = isOneOf(AUDIENCE_KINDS, draft.kind) ? draft.kind : 'poll'
  const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, '').trim() : '')
  const question = clean(draft.question)
  if (!question) return { ok: false, reason: 'Question cannot be blank.' }
  if (question.length > 80) return { ok: false, reason: 'Question must be 80 characters or fewer.' }

  if (kind === 'rating') {
    return { ok: true, poll: { kind: 'rating', question, options: ['1', '2', '3', '4', '5'] } }
  }
  if (kind === 'words' || kind === 'qa' || kind === 'text') {
    return { ok: true, poll: { kind, question, options: [] } }
  }
  const rawOptions = Array.isArray(draft.options) ? draft.options : []
  const options = rawOptions.map(clean).filter(Boolean).slice(0, 4)
  if (options.length < 2) return { ok: false, reason: 'Add at least 2 choices.' }
  if (options.some(o => o.length > 30)) return { ok: false, reason: 'Each choice must be 30 characters or fewer.' }
  if (new Set(options.map(o => o.toLowerCase())).size !== options.length) {
    return { ok: false, reason: 'Choices must be distinct.' }
  }
  if (kind === 'quiz') {
    const rawCorrect = Number(draft.correct)
    const correct = Number.isInteger(rawCorrect) && rawCorrect >= 0 && rawCorrect < options.length ? rawCorrect : 0
    return { ok: true, poll: { kind: 'quiz', question, options, correct } }
  }
  return { ok: true, poll: { kind: 'poll', question, options } }
}

/**
 * Builds Euler's exact `Plan` (`{ boards, inserts: [{ after, poll }] }`) ready for PresentationRoom.
 * Clamps `after` into `1..boards` and caps inserts at 24 per PresentationRoom.ts `readPlan`.
 */
export function buildPresentationPlan(boards: number, drafts: ReadonlyArray<AudienceSlideDraft>): AudiencePlan | null {
  const safeBoards = Math.max(1, Math.min(500, Math.floor(boards)))
  const inserts: AudiencePlan['inserts'] = []
  for (const draft of drafts) {
    if (inserts.length >= 24) break
    const checked = validateAudienceSlide(draft)
    if (!checked.ok) continue
    const after = Math.max(1, Math.min(safeBoards, Math.floor(draft.afterSlide) || 1))
    inserts.push({ after, poll: checked.poll })
  }
  return inserts.length > 0 ? { boards: safeBoards, inserts } : null
}

/**
 * Validates an untrusted `AudiencePlan` (from POST /api/slides/create or GET /api/worlds/[id])
 * against Euler's exact PresentationRoom.ts `readPlan` bounds.
 */
export function sanitizeAudiencePlan(raw: unknown, maxBoards?: number): AudiencePlan | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const rawInserts = Array.isArray(obj.inserts) ? obj.inserts : []
  if (rawInserts.length === 0) return null
  const rawBoards = Number(obj.boards)
  const fallbackBoards = typeof maxBoards === 'number' && Number.isInteger(maxBoards) && maxBoards >= 1 ? maxBoards : 1
  const boards = Number.isInteger(rawBoards) && rawBoards >= 1 && rawBoards <= 500
    ? (typeof maxBoards === 'number' && maxBoards >= 1 ? Math.min(rawBoards, Math.min(500, Math.floor(maxBoards))) : rawBoards)
    : Math.min(500, Math.max(1, fallbackBoards))
  const inserts: AudiencePlan['inserts'] = []
  for (const entry of rawInserts) {
    if (inserts.length >= 24) break
    if (!entry || typeof entry !== 'object') continue
    const row = entry as Record<string, unknown>
    const rawAfter = Number(row.after)
    if (!Number.isInteger(rawAfter) || rawAfter < 1) continue
    const checked = validateAudienceSlide(row.poll && typeof row.poll === 'object' ? row.poll as Record<string, unknown> : {})
    if (!checked.ok) continue
    inserts.push({ after: Math.min(boards, rawAfter), poll: checked.poll })
  }
  return inserts.length > 0 ? { boards, inserts } : null
}

/** Returns the stable per-slide key that survives renumbering and distinguishes Add Slide duplicates. */
export function slideStableKey(slide: { id: string; slideKey?: string | null }): string {
  return typeof slide.slideKey === 'string' && slide.slideKey.trim() ? slide.slideKey.trim() : slide.id
}

/**
 * Computes the stable slide identity anchor (`slideKey`) for each insert in a validated AudiencePlan.
 * Stored privately beside the plan so reordering, duplicating, or removing slides in the presentation drawer
 * keeps every card attached to its exact original slide even after IDs are renumbered or images are duplicated.
 */
export function extractPlanAnchors(
  plan: AudiencePlan,
  slideKeys: readonly string[],
): Array<string | null> {
  return plan.inserts.map(item => {
    const key = slideKeys[item.after - 1]
    return typeof key === 'string' && key.length > 0 ? key : null
  })
}

/**
 * Remaps a saved deck's AudiencePlan onto the currently selected slice of `deck.boards`.
 * Matches stable slide identities (`anchors` -> `boardKeys`) first so slide-drawer reorders,
 * duplicate-image Add Slide copies, and deletions keep every card attached to its exact original slide;
 * falls back to URL / slide-ID ordinals / suffix-slice offsets when stable keys are absent.
 */
const SLIDE_BOARD_NUM = /(?:^|-)slide-(\d{3,})$/

export function remapAudiencePlanForBoards(
  rawPlan: unknown,
  boards: readonly string[],
  opts?: {
    anchors?: ReadonlyArray<string | null> | null
    boardKeys?: ReadonlyArray<string> | null
    boardUrls?: ReadonlyArray<string> | null
  },
): AudiencePlan | null {
  if (!boards.length) return null
  const plan = sanitizeAudiencePlan(rawPlan)
  if (!plan) return null

  const anchors = opts?.anchors
  const boardKeys = opts?.boardKeys
  const boardUrls = opts?.boardUrls
  const hasStableKeys = Boolean(
    anchors &&
    boardKeys &&
    boardKeys.length === boards.length &&
    boardKeys.some(k => typeof k === 'string' && k.length > 0),
  )
  const hasStableUrls = Boolean(
    !hasStableKeys &&
    anchors &&
    boardUrls &&
    boardUrls.length === boards.length &&
    boardUrls.some(u => typeof u === 'string' && u.length > 0),
  )

  const numbered = boards.map(id => {
    const m = SLIDE_BOARD_NUM.exec(id)
    return m ? Number(m[1]) : null
  })
  const allNumbered = numbered.every((n): n is number => n !== null && Number.isInteger(n) && n >= 1)
  const indexByOriginal = new Map<number, number>()
  if (allNumbered) {
    numbered.forEach((origNum, idx) => {
      if (!indexByOriginal.has(origNum!)) indexByOriginal.set(origNum!, idx + 1)
    })
  }
  const suffixOffset = Math.max(0, plan.boards - boards.length)

  const inserts: AudiencePlan['inserts'] = []
  plan.inserts.forEach((item, idx) => {
    const anchor = anchors?.[idx]
    if (hasStableKeys && anchor) {
      const pos = boardKeys!.indexOf(anchor)
      if (pos >= 0) inserts.push({ after: pos + 1, poll: item.poll })
      return
    }
    if (hasStableUrls && anchor) {
      const pos = boardUrls!.indexOf(anchor)
      if (pos >= 0) inserts.push({ after: pos + 1, poll: item.poll })
      return
    }
    if (allNumbered) {
      const mapped = indexByOriginal.get(item.after)
      if (mapped != null) inserts.push({ after: mapped, poll: item.poll })
      return
    }
    const mapped = item.after - suffixOffset
    if (mapped >= 1 && mapped <= boards.length) inserts.push({ after: mapped, poll: item.poll })
  })

  return inserts.length > 0 ? { boards: boards.length, inserts } : null
}

/**
 * Validates optional `studio` metadata sent by /powerpoint to /api/slides/create and create_world_from_slides.
 * Returns null when `raw` is absent or not an object so legacy callers remain 100% untouched.
 */
export function sanitizeSlideStudio(raw: unknown, slideCount: number): NormalizedSlideStudio | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  const preset: HallidayPresetId = isOneOf(PRESET_IDS, obj.preset) ? obj.preset : 'vanilla-procedural'
  const alignment: StudioAlignmentId = isOneOf(ALIGNMENT_IDS, obj.alignment) ? obj.alignment : 'places'
  const sky: StudioSkyId = isOneOf(SKY_IDS, obj.sky) ? obj.sky : 'auto'
  const transition: StudioTransitionId = isOneOf(TRANSITION_IDS, obj.transition) ? obj.transition : 'fly-through'
  const transitionSec = clampTransitionSec(obj.transitionSec)
  const audienceEnabled = obj.audienceEnabled !== false
  const audiencePlan = audienceEnabled ? sanitizeAudiencePlan(obj.audiencePlan, slideCount) : null

  return {
    preset,
    alignment,
    sky,
    transition,
    transitionSec,
    skyBackgroundId: resolveWorldSkyId(preset, sky),
    groundPresetId: STUDIO_PRESET_WORLD_MAP[preset].groundId,
    slideEffect: transitionToLegacyEffect(transition),
    audiencePlan,
  }
}

export function summarizeAppliedStudio(studio: NormalizedSlideStudio, placeCount = 0): AppliedSlideStudio {
  return {
    preset: studio.preset,
    alignment: studio.alignment,
    sky: studio.sky,
    skyBackgroundId: studio.skyBackgroundId,
    groundPresetId: studio.groundPresetId,
    transition: studio.transition,
    slideEffect: studio.slideEffect,
    transitionSec: studio.transitionSec,
    placeCount,
    audienceCardCount: studio.audiencePlan?.inserts.length ?? 0,
  }
}
