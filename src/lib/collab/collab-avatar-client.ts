'use client'

/**
 * Collab 4B, the page's side (Hacker's spec, 19 Dec: docs/research/2026-12-19_collab-4b-8b-security-spec.md).
 *
 * A seat whose own body is not one of the shipped gallery avatars sends its GLB to the room server once (POST
 * <room>/avatar, the seat token in a header, never in the URL); the server checks it and lists an id on the seat.
 * Another page fetches that id from ITS OWN room server address (never a URL a peer supplied), with its own seat
 * token, a 10 s limit and a 16 MiB stop, runs the same seven checks again, parses it with no decoders (no Draco,
 * KTX2 or meshopt), checks triangles, texture sizes and bones once more, and on any failure shows a gallery body.
 */
import { useEffect, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'
import { COLLAB_AVATAR_LIMITS, collabGlbCredit, isCollabGalleryAvatar, stripCollabGlb, validateCollabGlb } from '../../../packages/oasis-room-server/src/collab-glb'

/** An avatar id as the room server makes them: 128 random bits, base64url. */
export const COLLAB_GLB_ID = /^[A-Za-z0-9_-]{22}$/
const FETCH_TIMEOUT_MS = 10_000
const MAX_TEXTURE_SIDE = 2048
const MAX_BONES = 256

interface Access { base: string; seat: string }
let access: Access | null = null
let sentUrl: string | null = null
/** Bumped on every body choice that changes what this seat shows (a gallery one too), and on a new or lost access: a
 *  file read that started under an older choice is never posted (Merge Kid's 4264, Merge Goat's D: A, gallery, A). */
let choice = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null
let notice: ((text: string) => void) | null = null
let creditToldFor: string | null = null

/**
 * Where the page says, once per body file, whose name travels with it: a VRM whose licence asks for credit keeps its
 * author in the shared copy, so the person learns that before the first upload (a notice, it never blocks the upload).
 */
export function setCollabAvatarNotice(fn: ((text: string) => void) | null): void {
  notice = fn
}

export function isShippedGalleryAvatar(url: string | null | undefined): boolean {
  return isCollabGalleryAvatar(url)
}

/** The room server's avatar address from the room's own WebSocket endpoint (ws -> http, wss -> https). */
export function collabAvatarBase(endpoint: string): string | null {
  let url: URL
  try { url = new URL(endpoint) } catch { return null }
  if (url.protocol === 'wss:') url.protocol = 'https:'
  else if (url.protocol === 'ws:') url.protocol = 'http:'
  else return null
  url.search = ''
  url.hash = ''
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/avatar`
  return url.toString()
}

/** At the welcome: where this page's room server takes and gives avatars, and this seat's token. */
export function setCollabAvatarAccess(endpoint: string, seat: unknown): void {
  const base = collabAvatarBase(endpoint)
  if (!base || typeof seat !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(seat)) { access = null; return }
  access = { base, seat }
  sentUrl = null
  choice++
}

/** When the seat leaves (only the seat that set it clears it). */
export function clearCollabAvatarAccess(seat?: unknown): void {
  if (seat !== undefined && access?.seat !== seat) return
  access = null
  sentUrl = null
  choice++
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
}

/** Reads a response body, giving up past `max` bytes. */
export async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) return null
  if (!res.body) {
    const whole = new Uint8Array(await res.arrayBuffer())
    return whole.byteLength > max ? null : whole
  }
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) { try { await reader.cancel() } catch { /* gone */ } return null }
    parts.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.byteLength }
  return out
}

/**
 * Sends this seat's own body when it is not a shipped gallery avatar (those every Oasis has). The file comes from
 * this page's own origin only. One try; a 429 (one upload a minute) tries once more after the minute, and so does a
 * 409 (the room server saw this choice only after the upload began). A gallery body (or none) chosen meanwhile drops
 * the waiting retry and forgets the sent file, so choosing the file again sends it again (the room server dropped it:
 * Merge Kid's 4254).
 */
export async function uploadOwnCollabAvatar(url: string | null | undefined): Promise<void> {
  const now = access
  if (!now) return
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//') || url.includes('\\') || isShippedGalleryAvatar(url)) {
    sentUrl = null
    choice++
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
    return
  }
  if (sentUrl === url) return
  sentUrl = url
  const mine = ++choice
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS * 3)
  try {
    const own = await fetch(url, { credentials: 'same-origin', signal: ctl.signal })
    if (!own.ok) return
    const file = await readCapped(own, COLLAB_AVATAR_LIMITS.maxFileBytes)
    // Only the stripped file leaves this PC (no extras, no maker's meta, clean names, no image metadata); a file that
    // fails the checks is not sent at all (the room server would say 422: keep the upload slot).
    const stripped = file ? stripCollabGlb(file) : null
    if (!stripped || !stripped.ok) return
    const bytes = stripped.bytes
    // Still this seat and still this choice, right before the POST: a gallery body (or another file) chosen while the
    // file was read means this one is not the body any more.
    if (access !== now || choice !== mine) return
    if (creditToldFor !== url) {
      const credit = collabGlbCredit(bytes)
      if (credit && notice) { creditToldFor = url; notice(`Travels with your avatar: ${credit}`) }
    }
    const res = await fetch(now.base, {
      method: 'POST',
      headers: { 'content-type': 'model/gltf-binary', 'x-collab-seat': now.seat },
      body: bytes as unknown as BodyInit,
      credentials: 'omit',
      signal: ctl.signal,
    })
    if ((res.status === 429 || res.status === 409) && access === now && choice === mine) {
      sentUrl = null
      retryTimer = setTimeout(() => { retryTimer = null; if (access === now && choice === mine) void uploadOwnCollabAvatar(url) }, COLLAB_AVATAR_LIMITS.seatGapMs + 1000)
    }
  } catch { /* a gallery body is shown instead */ } finally {
    clearTimeout(timer)
  }
}

/** Width and height of a PNG or JPEG from its header, before anything decodes it. */
export function imageSize(bytes: Uint8Array): { w: number; h: number } | null {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return { w: view.getUint32(16), h: view.getUint32(20) }
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i += 1; continue }
      const marker = bytes[i + 1]
      if (marker === 0xff) { i += 1; continue }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue }
      const len = (bytes[i + 2] << 8) | bytes[i + 3]
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { h: (bytes[i + 5] << 8) | bytes[i + 6], w: (bytes[i + 7] << 8) | bytes[i + 8] }
      }
      if (len < 2) return null
      i += 2 + len
    }
  }
  return null
}

/** Every embedded image of a checked GLB is at most MAX_TEXTURE_SIDE a side (read from its header, not decoded). */
export function glbImagesSmall(bytes: Uint8Array, max = MAX_TEXTURE_SIDE): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const jsonLength = view.getUint32(12, true)
  let json: { images?: Array<{ bufferView?: number }>; bufferViews?: Array<{ byteOffset?: number; byteLength: number }> }
  try { json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) } catch { return false }
  const binStart = 20 + jsonLength + 8
  for (const image of json.images ?? []) {
    const bv = json.bufferViews?.[image.bufferView as number]
    if (!bv) return false
    const start = binStart + (bv.byteOffset ?? 0)
    const size = imageSize(bytes.subarray(start, start + bv.byteLength))
    if (!size || size.w < 1 || size.h < 1 || size.w > max || size.h > max) return false
  }
  return true
}

/** The parsed body's own counts, once more after parsing. */
export function parsedWithinLimits(scene: THREE.Object3D): boolean {
  let triangles = 0
  const bones = new Set<THREE.Bone>()
  let ok = true
  scene.traverse(child => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh) return
    const geometry = mesh.geometry as THREE.BufferGeometry
    const count = geometry.index ? geometry.index.count : (geometry.getAttribute('position')?.count ?? 0)
    triangles += Math.floor(count / 3)
    const skinned = child as THREE.SkinnedMesh
    if (skinned.isSkinnedMesh && skinned.skeleton) for (const bone of skinned.skeleton.bones) bones.add(bone)
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const value of Object.values(material as unknown as Record<string, unknown>)) {
        const texture = value as THREE.Texture | null
        if (!texture || !(texture as THREE.Texture).isTexture) continue
        const image = texture.image as { width?: number; height?: number } | undefined
        if (image && ((image.width ?? 0) > MAX_TEXTURE_SIDE || (image.height ?? 0) > MAX_TEXTURE_SIDE)) ok = false
      }
    }
  })
  return ok && triangles <= COLLAB_AVATAR_LIMITS.maxTriangles && bones.size <= MAX_BONES
}

function disposeGltf(gltf: GLTF): void {
  try { VRMUtils.deepDispose(gltf.scene) } catch { /* already gone */ }
}

/** Fetches and parses a peer's avatar from this page's own room server; null on any failure. */
export async function loadCollabGlb(id: string, signal: AbortSignal): Promise<GLTF | null> {
  const now = access
  if (!now || !COLLAB_GLB_ID.test(id)) return null
  const ctl = new AbortController()
  const stop = () => ctl.abort()
  signal.addEventListener('abort', stop)
  const timer = setTimeout(stop, FETCH_TIMEOUT_MS)
  let bytes: Uint8Array | null
  try {
    const res = await fetch(`${now.base}/${id}`, { headers: { 'x-collab-seat': now.seat }, credentials: 'omit', cache: 'no-store', signal: ctl.signal })
    if (!res.ok) return null
    bytes = await readCapped(res, COLLAB_AVATAR_LIMITS.maxFileBytes)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
  }
  if (!bytes || signal.aborted) return null
  if (!validateCollabGlb(bytes).ok || !glbImagesSmall(bytes)) return null
  const loader = new GLTFLoader() // no Draco, KTX2 or meshopt decoder is set: a file that needs one fails
  loader.register(parser => new VRMLoaderPlugin(parser))
  let gltf: GLTF
  try {
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    gltf = await loader.parseAsync(buffer, '')
  } catch {
    return null
  }
  if (signal.aborted || !parsedWithinLimits(gltf.scene)) { disposeGltf(gltf); return null }
  return gltf
}

/** A peer's own avatar, parsed for this mount only (no cache); disposed when the id changes or the body unmounts. */
export function useCollabGlb(id: string | undefined): GLTF | null {
  const [gltf, setGltf] = useState<GLTF | null>(null)
  useEffect(() => {
    setGltf(null)
    if (!id || !COLLAB_GLB_ID.test(id)) return
    const ctl = new AbortController()
    let made: GLTF | null = null
    void loadCollabGlb(id, ctl.signal).then(result => {
      if (!result) return
      if (ctl.signal.aborted) { disposeGltf(result); return }
      made = result
      setGltf(result)
    })
    return () => {
      ctl.abort()
      if (made) disposeGltf(made)
    }
  }, [id])
  return gltf
}
