'use client'

// Runs one tool call from any realtime provider against the Oasis tool route, with the same argument repairs
// and screenshot defaults the OpenAI realtime panel has used since May. Provider-neutral: the adapters hand it
// a name + JSON string and get back an object to send as the tool result (and an image, for screenshots).

import { fetchOasisToolFromBrowser, readOasisToolJson } from '@/lib/browser-oasis-tool-client'

export const REALTIME_CALL_AGENT_TYPE = 'realtime'

function recordFrom(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? value as Record<string, unknown> : null
}

const ACTOR_TOOLS = new Set([
  'place_object', 'modify_object', 'remove_object', 'set_sky', 'set_ground_preset', 'paint_ground_tiles', 'add_light',
  'modify_light', 'set_behavior', 'create_spatial_web_object', 'create_portal_gate', 'place_browser_window',
  'place_agent_window', 'craft_scene', 'self_craft_scene', 'set_avatar', 'play_avatar_animation',
])

const AVATAR_TOOLS = new Set(['set_avatar', 'walk_avatar_to', 'play_avatar_animation'])

/** The small repairs models need (id vs objectId, nested movement, a tile brush given as a centre). */
export function normalizeRealtimeToolArgs(toolName: string, args: Record<string, unknown>, worldId: string): Record<string, unknown> {
  const next: Record<string, unknown> = { ...args, ...(worldId ? { worldId } : {}) }
  if ((toolName === 'modify_object' || toolName === 'remove_object' || toolName === 'set_behavior') && typeof next.objectId !== 'string' && typeof next.id === 'string') {
    next.objectId = next.id
  }
  if (toolName === 'modify_light' && typeof next.lightId !== 'string' && typeof next.id === 'string') next.lightId = next.id
  if (toolName === 'set_sky' && typeof next.presetId !== 'string' && typeof next.skyBackgroundId === 'string') next.presetId = next.skyBackgroundId
  if ((toolName === 'set_ground_preset' || toolName === 'paint_ground_tiles') && typeof next.presetId !== 'string' && typeof next.groundPresetId === 'string') {
    next.presetId = next.groundPresetId
  }
  if (toolName === 'set_behavior') {
    const movement = recordFrom(next.movement)
    if (movement && typeof movement.type === 'string') {
      next.movement = movement.type
      for (const key of ['speed', 'amplitude', 'radius', 'height']) {
        if (next[key] === undefined && typeof movement[key] === 'number') next[key] = movement[key]
      }
    }
  }
  if (toolName === 'paint_ground_tiles' && !Array.isArray(next.tiles)) {
    const cx = Math.floor(Number(next.cx))
    const cz = Math.floor(Number(next.cz))
    const presetId = typeof next.presetId === 'string' ? next.presetId : ''
    if (Number.isFinite(cx) && Number.isFinite(cz) && presetId) {
      const radius = Math.max(0, Math.min(4, Math.floor((Number(next.size) || 1) / 2)))
      const tiles: Array<{ x: number; z: number; presetId: string }> = []
      for (let dx = -radius; dx <= radius; dx += 1) {
        for (let dz = -radius; dz <= radius; dz += 1) tiles.push({ x: cx + dx, z: cz + dz, presetId })
      }
      next.tiles = tiles
    }
  }
  return next
}

/** Defaults that make the agent act as itself (its avatar, its camera) unless the model said otherwise. */
export function applyRealtimeAgentDefaults(toolName: string, args: Record<string, unknown>, agentType: string): Record<string, unknown> {
  const next = { ...args }
  if (toolName === 'screenshot_viewport') {
    next.width ??= 768
    next.height ??= 432
    next.format ??= 'jpeg'
    next.quality ??= 0.68
    if (next.mode === undefined && next.views === undefined) next.mode = 'third-person-follow'
    if (next.agentType === undefined && next.agent === undefined && next.defaultAgentType === undefined) next.agentType = agentType
    next.defaultAgentType ??= agentType
    next.fov ??= 120
    next.distance ??= agentType === 'player' ? 4.2 : 3.8
    next.heightOffset ??= 2
    next.lookAhead ??= 3.4
  }
  if (AVATAR_TOOLS.has(toolName) && !next.agentType && !next.agent && !next.avatarId) next.agentType = agentType
  if (ACTOR_TOOLS.has(toolName) && !next.actorAgentType) next.actorAgentType = agentType
  return next
}

function isUsableImageUrl(url: string): boolean {
  const trimmed = url.trim()
  if (!trimmed) return false
  return /^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(trimmed)
    || /^https?:\/\/\S+/i.test(trimmed)
    || /^\/(?:generated-images|media|api\/media|screenshots)\//i.test(trimmed)
    || /^blob:/i.test(trimmed)
}

export interface RealtimeToolImage {
  imageUrl: string
  /** Bare base64 + mime when the image is a data URL (Gemini takes inline bytes, not URLs). */
  base64: string
  mimeType: string
  label: string
}

export function extractScreenshotImage(result: unknown): RealtimeToolImage | null {
  const data = recordFrom(recordFrom(result)?.data)
  const captures = Array.isArray(data?.captures) ? data.captures : []
  const first = captures.map(recordFrom).find(Boolean) || null
  const label = typeof first?.viewId === 'string' ? first.viewId : 'Oasis viewport'
  const formatRaw = typeof first?.format === 'string' ? first.format : typeof data?.format === 'string' ? data.format : 'jpeg'
  const format = formatRaw === 'png' || formatRaw === 'webp' ? formatRaw : 'jpeg'
  const base64Raw = typeof first?.base64 === 'string' && first.base64.trim()
    ? first.base64.trim()
    : typeof data?.base64 === 'string' && data.base64.trim() ? data.base64.trim() : ''
  if (base64Raw) {
    const match = base64Raw.match(/^data:(image\/[a-z]+);base64,(.*)$/i)
    const mimeType = match ? match[1] : `image/${format}`
    const base64 = (match ? match[2] : base64Raw).replace(/\s+/g, '')
    return { imageUrl: `data:${mimeType};base64,${base64}`, base64, mimeType, label }
  }
  const url = [
    typeof first?.url === 'string' ? first.url.trim() : '',
    typeof data?.primaryCaptureUrl === 'string' ? data.primaryCaptureUrl.trim() : '',
  ].find(candidate => candidate && isUsableImageUrl(candidate)) || ''
  return url ? { imageUrl: url, base64: '', mimeType: '', label } : null
}

function stripScreenshotPayload(result: Record<string, unknown>): Record<string, unknown> {
  const data = recordFrom(result.data)
  if (!data) return result
  const nextData: Record<string, unknown> = { ...data }
  if (typeof nextData.base64 === 'string') nextData.base64 = '[sent as vision input]'
  if (Array.isArray(nextData.captures)) {
    nextData.captures = nextData.captures.map(capture => {
      const record = recordFrom(capture)
      return record && typeof record.base64 === 'string' ? { ...record, base64: '[sent as vision input]' } : capture
    })
  }
  return { ...result, data: nextData }
}

export interface RealtimeToolRun {
  ok: boolean
  /** What goes back to the model as the tool result (screenshot bytes stripped). */
  output: Record<string, unknown>
  image: RealtimeToolImage | null
  durationMs: number
}

export async function runRealtimeTool(args: {
  name: string
  argumentsJson: string
  worldId: string
  agentType?: string
}): Promise<RealtimeToolRun> {
  const startedAt = Date.now()
  let parsed: Record<string, unknown> = {}
  if (args.argumentsJson.trim()) {
    try { parsed = recordFrom(JSON.parse(args.argumentsJson)) || {} } catch { parsed = {} }
  }
  const toolArgs = applyRealtimeAgentDefaults(
    args.name,
    normalizeRealtimeToolArgs(args.name, parsed, args.worldId),
    args.agentType || REALTIME_CALL_AGENT_TYPE,
  )
  try {
    const response = await fetchOasisToolFromBrowser(args.name, toolArgs, { worldId: args.worldId })
    const result = await readOasisToolJson(response)
    const image = args.name === 'screenshot_viewport' ? extractScreenshotImage(result) : null
    return {
      ok: response.ok && result.ok !== false,
      output: image ? stripScreenshotPayload(result) : result,
      image,
      durationMs: Date.now() - startedAt,
    }
  } catch (error) {
    return {
      ok: false,
      output: { ok: false, error: error instanceof Error ? error.message : 'The tool call failed.' },
      image: null,
      durationMs: Date.now() - startedAt,
    }
  }
}
