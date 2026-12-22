'use client'

/**
 * Online Oasis v1 REST & identity client (Debugger contract draft 1 + Hacker security spec, 21 Dec 2026).
 *
 * Security invariants held here:
 * - The session token and Ed25519 assertion live in module memory ONLY: never in localStorage, sessionStorage,
 *   cookies, URLs, Zustand persisted stores, or console logs.
 * - Local /api/collab/auth is called with same-origin POST + application/json only; private keys never reach JS.
 * - Passwords and pasted invites are never logged, stored, or echoed back in error notices.
 * - Imports send ONLY sanitized world data (collab-sanitize allowlist) plus clean name/icon: no local id,
 *   userId, creator name, paths, media, browser windows, or conjured asset URLs.
 */

import { sanitizeCollabWorld } from '../../../packages/oasis-room-server/src/collab-sanitize'
import { COLLAB_PUBLIC_ORIGIN, collabHostEndpoint } from './collab-session'
import type {
  OnlineMission,
  OnlineMissionCreateInput,
  OnlineMissionPatchInput,
  OnlineSessionInfo,
  OnlineWorldCreateInput,
  OnlineWorldImportInput,
  OnlineWorldMeta,
  OnlineWorldPublicCard,
  OnlineWorldRevision,
  OnlineWorldSettingsPatch,
} from './collab-online-types'
import { ONLINE_LIMITS } from './collab-online-types'

/** Refresh the in-memory session slightly before its 30 min TTL ends. */
const SESSION_REFRESH_MARGIN_MS = 60_000

export class OnlineApiError extends Error {
  readonly status: number
  readonly code: string
  readonly userMessage: string

  constructor(status: number, code: string, userMessage: string) {
    super(userMessage)
    this.name = 'OnlineApiError'
    this.status = status
    this.code = code
    this.userMessage = userMessage
  }
}

export interface OnlineApiDeps {
  fetch: typeof fetch
  now: () => number
  localAuthUrl: () => string
  collabRestBase: () => string
  collabServerOrigin: () => string
}

/** HTTP base URL for the collab server's REST routes (mirrors ws(s)://.../rooms/collab -> http(s)://.../rooms/collab). */
export function resolveCollabRestBase(endpoint = collabHostEndpoint()): string {
  const url = new URL(endpoint)
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

export function resolveCollabOrigin(endpoint = collabHostEndpoint()): string {
  try {
    const url = new URL(endpoint)
    url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
    return url.origin
  } catch {
    return COLLAB_PUBLIC_ORIGIN
  }
}

function defaultDeps(): OnlineApiDeps {
  return {
    fetch: (input, init) => globalThis.fetch(input, init),
    now: () => Date.now(),
    localAuthUrl: () => `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/collab/auth`,
    collabRestBase: () => resolveCollabRestBase(),
    collabServerOrigin: () => resolveCollabOrigin(),
  }
}

function safeErrorMessage(status: number, error?: string, what?: string): string {
  if (status === 401 || error === 'session') return 'Your online session expired. Try again.'
  if (error === 'not a creator') return 'This install is not enabled to create Online Worlds yet. You can still join any room.'
  if (status === 403) return 'That action is not allowed for this world.'
  if (status === 409 && error === 'full') {
    if (what === 'owner-worlds') return `You reached the limit of ${ONLINE_LIMITS.worldsPerOwner} Online Worlds.`
    if (what === 'missions') return 'The Online Missions board is full right now.'
    return 'The Online Oasis server is full right now.'
  }
  if (status === 413 || error === 'too big') return 'That world is too large for Online Worlds (1.5 MB limit).'
  if (status === 429 || error === 'slow down') return 'Too many requests — wait a moment and try again.'
  if (status === 503 || error === 'busy') return 'The Online Oasis server is busy. Try again in a few seconds.'
  if (status === 400) return 'Check your input and try again.'
  return 'Could not reach Online Oasis right now.'
}

export interface OnlineApiClient {
  /** Current cached in-memory session info (null when offline or cleared). Never persisted. */
  peekSession(): OnlineSessionInfo | null
  /** Run or reuse the 3-step Ed25519 nonce handshake; returns an in-memory session token (30 min absolute). */
  ensureSession(force?: boolean): Promise<OnlineSessionInfo>
  /** Sign a fresh single-use assertion (POST /nonce + local /api/collab/auth) for sensitive owner actions. */
  signFreshAssertion(): Promise<string>
  /** Revoke the in-memory session on the server (DELETE /collab/session) and clear local memory immediately. */
  revokeSession(): Promise<void>
  /** Forget the in-memory session token locally without a network call. */
  clearSession(): void
  listMyWorlds(): Promise<OnlineWorldMeta[]>
  listPublicWorlds(page?: number): Promise<{ worlds: OnlineWorldPublicCard[]; next: number | null }>
  createWorld(input: OnlineWorldCreateInput): Promise<OnlineWorldMeta>
  importLocalWorld(input: OnlineWorldImportInput): Promise<OnlineWorldMeta>
  updateWorldSettings(id: string, patch: OnlineWorldSettingsPatch): Promise<OnlineWorldMeta>
  deleteWorld(id: string): Promise<void>
  listRevisions(id: string): Promise<OnlineWorldRevision[]>
  restoreRevision(id: string, rev: number): Promise<OnlineWorldMeta>
  listMissions(): Promise<{ missions: OnlineMission[]; rev: number }>
  createMission(input: OnlineMissionCreateInput): Promise<OnlineMission>
  updateMission(id: string, patch: OnlineMissionPatchInput): Promise<{ mission?: OnlineMission; ok?: true }>
}

/**
 * Cleans a raw local WorldState (or store slice) for POST /collab/worlds/import.
 * Drops local id, userId, creator names, paths, conjured assets, browser/agent windows, portals, behaviors.
 * Returns null if the world fails sanitization or exceeds the 1.5 MiB cap.
 */
export function prepareImportSnapshot(rawWorld: Record<string, unknown>): Record<string, unknown> | null {
  const clean = sanitizeCollabWorld({
    terrain: rawWorld.terrain ?? rawWorld.terrainParams,
    terrainHeights: rawWorld.terrainHeights,
    groundPresetId: rawWorld.groundPresetId,
    groundTiles: rawWorld.groundTiles,
    craftedScenes: rawWorld.craftedScenes,
    catalogPlacements: rawWorld.catalogPlacements ?? rawWorld.placedCatalogAssets,
    transforms: rawWorld.transforms,
    lights: rawWorld.lights ?? rawWorld.worldLights,
    skyBackgroundId: rawWorld.skyBackgroundId ?? rawWorld.worldSkyBackground,
    spawn: rawWorld.spawn ?? rawWorld.worldSpawn,
    paintStrokes: rawWorld.paintStrokes,
    text3dObjects: rawWorld.text3dObjects,
  })
  if (!clean) return null
  const serialized = JSON.stringify(clean)
  if (new TextEncoder().encode(serialized).length > ONLINE_LIMITS.snapshotBytes) return null
  return clean
}

export function createOnlineApiClient(customDeps: Partial<OnlineApiDeps> = {}): OnlineApiClient {
  const deps: OnlineApiDeps = { ...defaultDeps(), ...customDeps }
  let cached: OnlineSessionInfo | null = null
  let inflightHandshake: Promise<OnlineSessionInfo> | null = null

  const sessionValid = (info: OnlineSessionInfo | null): info is OnlineSessionInfo =>
    !!info && info.origin === deps.collabServerOrigin() && deps.now() + SESSION_REFRESH_MARGIN_MS < info.exp

  async function signFreshAssertion(): Promise<string> {
    const base = deps.collabRestBase()
    const origin = deps.collabServerOrigin()

    // 1) Ask collab server for a single-use 32-byte nonce (60 s TTL).
    let nonceRes: Response
    try {
      nonceRes = await deps.fetch(`${base}/nonce`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
        cache: 'no-store',
      })
    } catch {
      throw new OnlineApiError(0, 'network', 'Could not reach Online Oasis right now.')
    }
    const nonceJson = await nonceRes.json().catch(() => null) as { nonce?: string; exp?: number; error?: string } | null
    if (!nonceRes.ok || !nonceJson?.nonce) {
      throw new OnlineApiError(nonceRes.status, nonceJson?.error || 'nonce', safeErrorMessage(nonceRes.status, nonceJson?.error))
    }

    // 2) Ask our local loopback Oasis (/api/collab/auth) to sign the nonce with data/collab-identity.key.
    let authRes: Response
    try {
      authRes = await deps.fetch(deps.localAuthUrl(), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nonce: nonceJson.nonce, origin }),
        cache: 'no-store',
      })
    } catch {
      throw new OnlineApiError(0, 'local-auth', 'Local Oasis identity signer did not respond.')
    }
    const authJson = await authRes.json().catch(() => null) as { assertion?: string; publicKey?: string; error?: string } | null
    if (!authRes.ok || !authJson?.assertion) {
      const msg = authRes.status === 404
        ? 'Online identity signing is only available in a local Oasis install.'
        : authRes.status === 403
          ? 'This Online Oasis server origin is not allowed by your local Oasis.'
          : safeErrorMessage(authRes.status, authJson?.error)
      throw new OnlineApiError(authRes.status, authJson?.error || 'auth', msg)
    }
    return authJson.assertion
  }

  async function runHandshake(): Promise<OnlineSessionInfo> {
    const base = deps.collabRestBase()
    const origin = deps.collabServerOrigin()
    const assertion = await signFreshAssertion()

    // 3) Exchange the single-use assertion for a 30 min absolute in-memory session token.
    let sessRes: Response
    try {
      sessRes = await deps.fetch(`${base}/session`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ assertion }),
        cache: 'no-store',
      })
    } catch {
      throw new OnlineApiError(0, 'network', 'Could not finish connecting to Online Oasis.')
    }
    const sessJson = await sessRes.json().catch(() => null) as { session?: string; exp?: number; creator?: boolean; error?: string } | null
    if (!sessRes.ok || !sessJson?.session || typeof sessJson.exp !== 'number') {
      throw new OnlineApiError(sessRes.status, sessJson?.error || 'denied', safeErrorMessage(sessRes.status, sessJson?.error))
    }

    const info: OnlineSessionInfo = {
      session: sessJson.session,
      exp: sessJson.exp,
      creator: sessJson.creator === true,
      origin,
    }
    cached = info
    return info
  }

  async function ensureSession(force = false): Promise<OnlineSessionInfo> {
    if (!force && sessionValid(cached)) return cached
    if (inflightHandshake) return inflightHandshake
    const pending = runHandshake().finally(() => {
      if (inflightHandshake === pending) inflightHandshake = null
    })
    inflightHandshake = pending
    return pending
  }

  async function request<T>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: Record<string, unknown>,
    options: { retried?: boolean; freshAssertion?: boolean } = {},
  ): Promise<T> {
    const info = await ensureSession(options.retried)
    const payload = options.freshAssertion
      ? { ...(body || {}), assertion: await signFreshAssertion() }
      : body
    const base = deps.collabRestBase()
    let res: Response
    try {
      res = await deps.fetch(`${base}${path}`, {
        method,
        headers: {
          'x-collab-session': info.session,
          ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
        cache: 'no-store',
      })
    } catch {
      throw new OnlineApiError(0, 'network', 'Could not reach Online Oasis right now.')
    }
    const json = await res.json().catch(() => null) as (T & { error?: string; what?: string }) | null
    if (res.status === 401 && !options.retried) {
      cached = null
      return request<T>(method, path, body, { ...options, retried: true })
    }
    if (!res.ok || !json) {
      throw new OnlineApiError(res.status, json?.error || 'error', safeErrorMessage(res.status, json?.error, json?.what))
    }
    return json
  }

  return {
    peekSession: () => (sessionValid(cached) ? cached : null),
    ensureSession,
    signFreshAssertion,
    async revokeSession() {
      const current = cached
      cached = null
      inflightHandshake = null
      if (!current) return
      try {
        await deps.fetch(`${deps.collabRestBase()}/session`, {
          method: 'DELETE',
          headers: { 'x-collab-session': current.session },
          cache: 'no-store',
        })
      } catch {
        // Best-effort server revoke; local session is already cleared.
      }
    },
    clearSession: () => {
      cached = null
      inflightHandshake = null
    },
    async listMyWorlds() {
      const res = await request<{ worlds: OnlineWorldMeta[] }>('GET', '/worlds/mine')
      return Array.isArray(res.worlds) ? res.worlds : []
    },
    async listPublicWorlds(page = 0) {
      const p = Math.max(0, Math.floor(page))
      const res = await request<{ worlds: OnlineWorldPublicCard[]; next: number | null }>('GET', `/worlds/public?page=${p}`)
      return { worlds: Array.isArray(res.worlds) ? res.worlds : [], next: typeof res.next === 'number' ? res.next : null }
    },
    async createWorld(input) {
      const res = await request<{ world: OnlineWorldMeta }>('POST', '/worlds', input as unknown as Record<string, unknown>)
      return res.world
    },
    async importLocalWorld(input) {
      const clean = prepareImportSnapshot(input.snapshot)
      if (!clean) {
        throw new OnlineApiError(413, 'too big', 'That world is too large or contains unsupported data for Online Worlds (1.5 MB limit).')
      }
      const res = await request<{ world: OnlineWorldMeta }>('POST', '/worlds/import', {
        name: input.name.slice(0, ONLINE_LIMITS.name),
        ...(input.icon ? { icon: input.icon.slice(0, ONLINE_LIMITS.icon) } : {}),
        snapshot: clean,
      })
      return res.world
    },
    async updateWorldSettings(id, patch) {
      // Hacker MUST: fresh assertion required on password change, visibility change, or code rotation.
      const needsFresh = patch.password !== undefined || patch.visibility !== undefined || patch.rotateCode === true
      const res = await request<{ world: OnlineWorldMeta }>(
        'POST',
        `/worlds/${encodeURIComponent(id)}/settings`,
        patch as unknown as Record<string, unknown>,
        { freshAssertion: needsFresh },
      )
      return res.world
    },
    async deleteWorld(id) {
      await request<{ ok: true }>('POST', `/worlds/${encodeURIComponent(id)}/delete`, {}, { freshAssertion: true })
    },
    async listRevisions(id) {
      const res = await request<{ revisions: OnlineWorldRevision[] }>('GET', `/worlds/${encodeURIComponent(id)}/revisions`)
      return Array.isArray(res.revisions) ? res.revisions : []
    },
    async restoreRevision(id, rev) {
      const res = await request<{ world: OnlineWorldMeta }>('POST', `/worlds/${encodeURIComponent(id)}/restore`, { rev }, { freshAssertion: true })
      return res.world
    },
    async listMissions() {
      const res = await request<{ missions: OnlineMission[]; rev: number }>('GET', '/missions')
      return { missions: Array.isArray(res.missions) ? res.missions : [], rev: typeof res.rev === 'number' ? res.rev : 0 }
    },
    async createMission(input) {
      const res = await request<{ mission: OnlineMission }>('POST', '/missions', input as unknown as Record<string, unknown>)
      return res.mission
    },
    async updateMission(id, patch) {
      return request<{ mission?: OnlineMission; ok?: true }>('POST', `/missions/${encodeURIComponent(id)}`, patch as unknown as Record<string, unknown>)
    },
  }
}

export const onlineApi = createOnlineApiClient()
