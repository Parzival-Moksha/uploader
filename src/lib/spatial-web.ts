export const SPATIAL_WEB_DEFAULT_SUBMIT_ENDPOINT = '/api/hackathon/spatial-submit'

export type SpatialWebObjectType =
  | 'button'
  | 'toggle'
  | 'slider'
  | 'select'
  | 'multiselect'
  | 'text'
  | 'output'

export type SpatialWebValue = string | number | boolean | string[] | null
export type SpatialWebEventName = 'press' | 'change' | 'submit'
export type SpatialWebVisualStyle =
  | 'neon-panel'
  | 'arcade-button'
  | 'glass-slider'
  | 'terminal-panel'
  | 'portal-zero-button'
  | 'google-form-altar'
  | 'spellbook-pickup'
  /** A select drawn as a dial: its options on an arc, the chosen one lit, a needle; E or a click turns it (Studio, 1 Dec). */
  | 'dial'
  /** A Studio station's off / on / auto control: a lamp, auto softly pulsing, off dim, on lit with its detail (Studio v2). */
  | 'station'
  /** Forms v2: a choice as a floating orb on a pedestal; lit while its target select holds its value (a set_value button). */
  | 'answer-orb'
  /** Forms v2: a select shown as a slim plate with only its current answer (the orbs set it). */
  | 'answer-readout'
  /** Forms v3: a form field as a Forged panel (badge, big text, grows upward from its base). */
  | 'forged-field'
  | 'form-receipt'
  /** Physical-prop form controls: real shipped GLBs driven by the standard Google Form store (reusable across any form world). */
  | 'answer-prop'
  | 'walk-gate'
  | 'dial-slider'
  | 'form-paper'
  | 'form-stamp'
  | 'form-state'
  /** Legacy aliases kept for any pre-rename world data. */
  | 'visa-suitcase'
  | 'visa-scanner'
  | 'visa-scale'
  | 'visa-paper'
  | 'visa-stamp'
  | 'visa-state'

export const SPATIAL_WEB_INTERACTION_RADIUS = 3
/** An object may ask for a longer reach (the Forms front door's altar); never past this, so one object cannot swallow a world. */
export const SPATIAL_WEB_MAX_INTERACTION_RADIUS = 12
/** The Forms front door's altar posts nowhere itself: this endpoint marks it, and the page opens its own paste dialog. */
export const FORMS_FRONT_DOOR_ENDPOINT = '/api/forms/create'
/** The altar's interaction asks the page to open its paste dialog with this window event. */
export const FORMS_DOOR_OPEN_EVENT = 'oasis:forms-door-open'
export const SPATIAL_WEB_OPTION_WRAP_CHARS = 40

export interface SpatialWebOption {
  value: string
  label: string
  price?: number
}

export interface SpatialWebAction {
  // pick_clip and studio_make_video: the Studio's shrine and Make Video button (lib/studio; local Oasis only).
  // gift: a button that puts a copy of the crafted thing targetObjectId into the presser's hands; the world is not changed.
  type: 'none' | 'submit_form' | 'set_value' | 'spawn_vfx' | 'world_tool' | 'create_world_from_google_form' | 'pick_clip' | 'studio_make_video' | 'gift'
  endpoint?: string
  successMessage?: string
  testMode?: boolean
  destination?: SpatialWebSubmitDestination
  targetObjectId?: string
  value?: SpatialWebValue
  tool?: string
  args?: Record<string, unknown>
  argsByValue?: Record<string, Record<string, unknown>>
}

export interface SpatialWebSubmitDestination {
  type: 'local' | 'google_form' | 'webhook'
  formUrl?: string
  responseUrl?: string
  fieldMap?: Record<string, string>
  webhookUrl?: string
  testMode?: boolean
  answerKey?: Record<string, string | string[]>
  geminiReview?: boolean
}

export interface SpatialWebObject {
  id: string
  type: SpatialWebObjectType
  label: string
  formId?: string
  description?: string
  position: [number, number, number]
  rotation?: [number, number, number]
  scale?: [number, number, number] | number
  width?: number
  height?: number
  accentColor?: string
  visualStyle?: SpatialWebVisualStyle
  /** Optional real 3D GLB model path for physical-prop form controls (e.g. suitcases, scanners, scales). */
  modelUrl?: string
  /** Metres: how far away E, a tap on the action button or the hint reaches this object (never less than the world's). */
  interactionRadius?: number
  value?: SpatialWebValue
  placeholder?: string
  /** Forms v3: a Google Form field that must be answered (the panel wears a REQUIRED badge; Send waits for it). */
  required?: boolean
  /** Forms v3: how a text field is typed (a paragraph is long, a date or time has a fixed shape). */
  inputKind?: 'short' | 'paragraph' | 'date' | 'time'
  /** A form receipt: the question/answer rows it shows, and the line Google's reply gave. */
  receiptRows?: Array<{ question: string; answer: string }>
  receiptStatus?: string
  /** Forms v4 (Observatory sculpted architecture): absent on pre-existing saved forms so legacy saves draw identically as before. */
  formStyle?: 'observatory'
  /** Forms hall/zigzag: fade distant gates' text (and in Hall, orbs) behind the active gate so nothing bleeds through. */
  gateFade?: {
    anchor: [number, number, number]
    index: number
    /** Hall corridor handoff: active after crossing enterZ (behind previous gate's stands) and before leaveZ (behind this gate's stands). */
    enterZ?: number
    leaveZ?: number
    crossfadeHalfM?: number
    fadeOrbs?: boolean
    /** When true, hide the sign frame along with its text once faded out (used on open-air roads with no arches). */
    hideFrame?: boolean
  }
  min?: number
  max?: number
  step?: number
  options?: SpatialWebOption[]
  action?: SpatialWebAction
  lastInteractionAt?: string
  interactionCount?: number
  lastEvent?: SpatialWebEventName
  submittedAt?: string
  generatedWorldId?: string
  generatedWorldName?: string
  generatedWorldUrl?: string
  generatedQrUrl?: string
  statusMessage?: string
  errorMessage?: string
}

export interface SpatialWebSubmissionField {
  id: string
  label: string
  type: SpatialWebObjectType
  value: SpatialWebValue
  /** A date or time answer goes to Google in parts (see google-form-params.ts). */
  inputKind?: NonNullable<SpatialWebObject['inputKind']>
}

export interface SpatialWebSubmissionPayload {
  formId: string
  submittedAt: string
  fields: SpatialWebSubmissionField[]
  destination?: SpatialWebSubmitDestination
}

export function makeSpatialWebId(prefix = 'spatial-web'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function buildSpatialWebSubmission(
  objects: SpatialWebObject[],
  formId: string,
): SpatialWebSubmissionPayload {
  const fields = objects
    .filter(object => object.formId === formId)
    .filter(object => !['button', 'output'].includes(object.type))
    .map(object => ({
      id: object.id,
      label: object.label,
      type: object.type,
      value: object.value ?? null,
      ...(object.inputKind ? { inputKind: object.inputKind } : {}),
    }))

  return {
    formId,
    submittedAt: new Date().toISOString(),
    fields,
  }
}

export function spatialTextFieldHasAnswer(
  object: Pick<SpatialWebObject, 'type' | 'value'>,
): boolean {
  if (object.type !== 'text') return false
  if (Array.isArray(object.value)) return object.value.length > 0
  return object.value !== null
    && object.value !== undefined
    && String(object.value).trim().length > 0
}

export function spatialObjectBelongsToGoogleFormSubmit(
  object: Pick<SpatialWebObject, 'formId'> | null | undefined,
  objects: Array<Pick<SpatialWebObject, 'formId' | 'action'>>,
): boolean {
  if (!object?.formId) return false
  return objects.some(entry =>
    entry.formId === object.formId &&
    entry.action?.type === 'submit_form' &&
    entry.action.destination?.type === 'google_form'
  )
}

/**
 * True when a world is a Google Form world: any control submits to a Google Form. Such a world is "static form mode":
 * a clean HUD (no spells, vitals, quests) and nothing in it can be selected as an editable object, so every click
 * answers the form. One definition, shared by the HUD, the presence layer and the store.
 */
/** The altar of the Forms front door (forms.04515.xyz's lobby): a form-world look with no form in it. */
export function isFormsFrontDoorAltar(object: Pick<SpatialWebObject, 'action'> | null | undefined): boolean {
  return object?.action?.type === 'create_world_from_google_form' && object.action.endpoint === FORMS_FRONT_DOOR_ENDPOINT
}

export function isGoogleFormWorldObjects(
  objects: ReadonlyArray<Pick<SpatialWebObject, 'action'>> | null | undefined,
): boolean {
  if (!objects) return false
  return objects.some(entry =>
    (entry.action?.type === 'submit_form' && entry.action.destination?.type === 'google_form') ||
    isFormsFrontDoorAltar(entry),
  )
}

export function isAnsweredGoogleFormsTextField(
  object: Pick<SpatialWebObject, 'type' | 'value' | 'formId'> | null | undefined,
  objects: Array<Pick<SpatialWebObject, 'formId' | 'action'>>,
): boolean {
  if (!object) return false
  return spatialTextFieldHasAnswer(object)
    && spatialObjectBelongsToGoogleFormSubmit(object, objects)
}

export function summarizeSpatialWebSubmission(payload: SpatialWebSubmissionPayload): string {
  const summary = payload.fields
    .map(field => {
      const value = Array.isArray(field.value) ? field.value.join(', ') : field.value
      return `${field.label}: ${value ?? 'blank'}`
    })
    .join('\n')
  return summary || 'Submitted.'
}

export function getNextSpatialWebValue(object: Pick<SpatialWebObject, 'type' | 'value' | 'min' | 'max' | 'step' | 'options'>): SpatialWebValue | undefined {
  switch (object.type) {
    case 'toggle':
      return !(object.value === true)
    case 'slider': {
      const min = object.min ?? 0
      const max = object.max ?? 100
      const step = object.step ?? 1
      const current = typeof object.value === 'number' ? object.value : min
      const next = current + step
      return next > max ? min : next
    }
    case 'select': {
      const options = object.options || []
      if (options.length === 0) return undefined
      const current = typeof object.value === 'string' ? object.value : ''
      const currentIndex = options.findIndex(option => option.value === current)
      return options[(currentIndex + 1) % options.length]?.value || options[0].value
    }
    case 'multiselect': {
      const options = object.options || []
      if (options.length === 0) return undefined
      const selected = Array.isArray(object.value)
        ? object.value.filter((value): value is string => typeof value === 'string')
        : []
      if (selected.length >= options.length) return []
      const next = options.find(option => !selected.includes(option.value))
      return next ? [...selected, next.value] : selected
    }
    default:
      return undefined
  }
}

export function getSpatialWebOptionLetter(index: number): string {
  let cursor = Math.max(0, Math.floor(index))
  let label = ''
  do {
    label = String.fromCharCode(65 + (cursor % 26)) + label
    cursor = Math.floor(cursor / 26) - 1
  } while (cursor >= 0)
  return label
}

export function estimateSpatialWebOptionLineCount(
  value: string,
  maxChars = SPATIAL_WEB_OPTION_WRAP_CHARS,
): number {
  const limit = Math.max(1, Math.floor(maxChars))
  const words = value.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  if (words.length === 0) return 1

  let lines = 1
  let lineLength = 0

  for (const word of words) {
    const chunks: string[] = []
    for (let index = 0; index < word.length; index += limit) {
      chunks.push(word.slice(index, index + limit))
    }

    for (const chunk of chunks.length ? chunks : [word]) {
      const candidateLength = lineLength === 0 ? chunk.length : lineLength + 1 + chunk.length
      if (candidateLength <= limit) {
        lineLength = candidateLength
        continue
      }
      lines += 1
      lineLength = chunk.length
    }
  }

  return lines
}

export function resolveSpatialWebObjectPosition(
  object: Pick<SpatialWebObject, 'position'>,
  transform?: { position?: [number, number, number] } | null,
): [number, number, number] {
  return transform?.position || object.position
}

export const GATE_TEXT_FADE_FULL_M = 8.2
export const GATE_TEXT_FADE_GONE_M = 11.4
export const GATE_HALL_CROSSFADE_HALF_M = 0.45
export const GATE_ORB_INTERACTIVE_MIN_ALPHA = 0.51

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

/**
 * Compute opacity (0..1) for a Hall/Zigzag gate so distant gates' text (and in Hall, orbs)
 * never shine through behind the active gate.
 * - Hall uses strict pass-the-gate handoff lines (`enterZ` / `leaveZ` behind each gate's stands)
 *   with a short crossfade strip strictly behind the line, so while answering gate k (up to and
 *   between its stands) gate k+1 is 0, and walking back restores gate k cleanly.
 * - Zigzag uses XZ distance fade; Circle and legacy saves (no `gateFade`) stay 1.
 */
export function computeGateFadeOpacity(
  playerPos: readonly [number, number, number] | null | undefined,
  gateFade: SpatialWebObject['gateFade'],
): number {
  if (!gateFade || !playerPos) return 1
  const [px, , pz] = playerPos
  if (gateFade.leaveZ !== undefined) {
    const half = gateFade.crossfadeHalfM ?? GATE_HALL_CROSSFADE_HALF_M
    const span = Math.max(0.01, 2 * half)
    const enterFactor = gateFade.enterZ === undefined
      ? 1
      : smoothstep01((gateFade.enterZ + half - pz) / span)
    const leaveFactor = smoothstep01((pz - (gateFade.leaveZ - half)) / span)
    return enterFactor * leaveFactor
  }
  const [ax, , az] = gateFade.anchor
  if (gateFade.index === 0 && pz > az) return 1
  const dist = Math.hypot(px - ax, pz - az)
  if (dist <= GATE_TEXT_FADE_FULL_M) return 1
  if (dist >= GATE_TEXT_FADE_GONE_M) return 0
  return smoothstep01((GATE_TEXT_FADE_GONE_M - dist) / (GATE_TEXT_FADE_GONE_M - GATE_TEXT_FADE_FULL_M))
}

let activeSpatialTypingId: string | null = null

/** ID of the spatial text field whose typing dialog is currently open (kept visible & active even if the player drifts over a Hall handoff line). */
export function getActiveSpatialTypingId(): string | null {
  return activeSpatialTypingId
}

export function setActiveSpatialTypingId(id: string | null): void {
  activeSpatialTypingId = id
}

/** True unless this Hall control (orb or forged-field panel) belongs to a faded gate and is not currently being typed in. */
export function isSpatialGateOrbInteractive(
  playerPos: readonly [number, number, number] | null | undefined,
  gateFade: SpatialWebObject['gateFade'],
  objectId?: string,
): boolean {
  if (objectId && activeSpatialTypingId === objectId) return true
  if (!gateFade?.fadeOrbs) return true
  return computeGateFadeOpacity(playerPos, gateFade) >= GATE_ORB_INTERACTIVE_MIN_ALPHA
}

export function findNearestSpatialWebObject(
  objects: SpatialWebObject[],
  actorPosition: [number, number, number] | null | undefined,
  transforms: Record<string, { position?: [number, number, number] } | undefined> = {},
  radius = SPATIAL_WEB_INTERACTION_RADIUS,
): SpatialWebObject | null {
  if (!actorPosition || objects.length === 0) return null
  let nearest: SpatialWebObject | null = null
  let nearestDistanceSq = Infinity

  for (const object of objects) {
    if (object.visualStyle === 'form-state' || object.visualStyle === 'visa-state') continue
    if (object.gateFade?.fadeOrbs && !isSpatialGateOrbInteractive(actorPosition, object.gateFade, object.id)) continue
    const position = resolveSpatialWebObjectPosition(object, transforms[object.id])
    const dx = position[0] - actorPosition[0]
    const dy = position[1] - actorPosition[1]
    const dz = position[2] - actorPosition[2]
    const distanceSq = dx * dx + dy * dy + dz * dz
    const reach = Math.min(SPATIAL_WEB_MAX_INTERACTION_RADIUS, Math.max(radius, Number.isFinite(object.interactionRadius) ? object.interactionRadius! : 0))
    if (distanceSq <= reach * reach && distanceSq <= nearestDistanceSq) {
      nearest = object
      nearestDistanceSq = distanceSq
    }
  }

  return nearest
}

/**
 * Where a form may post: this Oasis's default endpoint or a path under /api/spatial-web/, judged after ./, ../ and
 * escapes are worked out (Merge Goat, 28 Nov: "/api/spatial-web/../worlds" passed a plain prefix check and posted
 * to /api/worlds). Anything else posts to the default endpoint.
 */
export function safeSpatialSubmitEndpoint(endpoint: string | undefined, origin = typeof window !== 'undefined' ? window.location.origin : 'http://oasis.invalid'): string {
  const raw = (endpoint || '').trim()
  if (!raw) return SPATIAL_WEB_DEFAULT_SUBMIT_ENDPOINT
  try {
    const url = new URL(raw, `${origin}/`)
    if (url.origin !== origin) return SPATIAL_WEB_DEFAULT_SUBMIT_ENDPOINT
    const pathname = decodeURIComponent(url.pathname)
    if (pathname !== url.pathname && /(^|\/)\.\.?(\/|$)/.test(pathname)) return SPATIAL_WEB_DEFAULT_SUBMIT_ENDPOINT
    if (pathname === SPATIAL_WEB_DEFAULT_SUBMIT_ENDPOINT || pathname.startsWith('/api/spatial-web/')) return `${url.pathname}${url.search}`
  } catch { /* malformed: the default */ }
  return SPATIAL_WEB_DEFAULT_SUBMIT_ENDPOINT
}

/**
 * Only shipped library GLB/GLTF paths under `/models/` are allowed on physical-prop form controls.
 * Rejects external hosts, schemes (`https:`, `data:`, `javascript:`), backslashes, control chars, and `..` traversal.
 */
export function sanitizeFormModelUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const raw = value.trim()
  if (!raw || raw.length > 240) return undefined
  if (/[\u0000-\u001f\u007f\s\\]/.test(raw)) return undefined
  if (!raw.startsWith('/models/')) return undefined
  if (raw.includes('://') || raw.includes('..') || raw.includes('?') || raw.includes('#')) return undefined
  if (!/^\/models\/[a-zA-Z0-9._/-]+\.(?:glb|gltf)$/i.test(raw)) return undefined
  return raw
}


