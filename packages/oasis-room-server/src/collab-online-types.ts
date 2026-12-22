/**
 * Online Oasis v1 (21 Dec): the shapes the collab server's Online Worlds and Online Missions answer with, and the text
 * rule both sides use. Pure (no imports), so the page can take it too. Contract: C:/oasis-scratch/debugger/online-v1-contract.md.
 *
 * ownerHash never appears here: every object says `mine` instead (Hacker's H1).
 */

export type OnlineVisibility = 'private' | 'unlisted' | 'public'
export const ONLINE_VISIBILITIES: readonly OnlineVisibility[] = ['private', 'unlisted', 'public']

/** What the owner sees (mine: true) or what a seated visitor sees. */
export interface OnlineWorldMeta {
  /** 22 base64url, server-made (128 random bits, never derived from a local id). */
  id: string
  name: string
  icon: string
  visibility: OnlineVisibility
  anyoneCanEdit: boolean
  pvp: boolean
  hasPassword: boolean
  mine: boolean
  /** 6 chars, owner only (null for everyone else). */
  code: string | null
  /** People in its room now. */
  live: number
  createdAt: number
  updatedAt: number
  /** Snapshot size, owner only (0 otherwise). */
  bytes: number
  /** Owner only: password entry is locked for 15 min (someone is guessing). No addresses, ever. */
  guessingLocked: boolean
}

/** A row of the public list. */
export interface OnlineWorldPublicCard {
  id: string
  name: string
  icon: string
  anyoneCanEdit: boolean
  pvp: boolean
  hasPassword: boolean
  live: number
  updatedAt: number
  mine: boolean
}

export interface OnlineWorldRevision { rev: number; at: number; bytes: number }

export type OnlineMissionStatus = 'open' | 'in-progress' | 'done'
export const ONLINE_MISSION_STATUSES: readonly OnlineMissionStatus[] = ['open', 'in-progress', 'done']

export interface OnlineMission {
  id: string
  title: string
  notes: string
  status: OnlineMissionStatus
  assigneeName: string | null
  createdByName: string
  /** I created it (I may edit and delete it). */
  mine: boolean
  claimedByMe: boolean
  createdAt: number
  updatedAt: number
}

export const ONLINE_LIMITS = {
  name: 64,
  icon: 8,
  password: [8, 128] as const,
  missionTitle: 120,
  missionNotes: 500,
  personName: 32,
  worldsPerOwner: 25,
  snapshotBytes: 1536 * 1024,
  publicPage: 50,
}

/** Errors every Online route may answer with (the body's `error`). */
export type OnlineError = 'bad request' | 'session' | 'denied' | 'full' | 'too big' | 'slow down' | 'busy' | 'not a creator'

// Control characters (C0, DEL, C1), zero-width and direction marks, line/paragraph separators, bidi embeddings and
// overrides (U+202A-202E), isolates (U+2066-2069) and the BOM. Built from char codes: no escape in this file can be
// turned into the character itself on its way to disk.
const span = (a: number, b: number) => String.fromCharCode(a) + '-' + String.fromCharCode(b)
const STRIPPED = new RegExp('[' + [span(0x00, 0x1f), span(0x7f, 0x9f), span(0x200b, 0x200f), span(0x2028, 0x202e), span(0x2060, 0x2069), String.fromCharCode(0xfeff)].join('') + ']', 'g')
const SPACES = /\s+/g

/**
 * Display text as both sides keep it (Hacker's 2 and 5): NFC, the stripped characters above removed, runs of white
 * space made one space (notes keep their line breaks), trimmed, then cut to `max` code points. null: not a string.
 * The page renders it as a text node only.
 */
export function cleanOnlineText(raw: unknown, max: number, keepLines = false): string | null {
  if (typeof raw !== 'string') return null
  let text = raw.normalize('NFC')
  if (keepLines) {
    text = text.replace(/\r\n?/g, '\n').split('\n').map(line => line.replace(STRIPPED, '').replace(SPACES, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n')
  } else {
    text = text.replace(STRIPPED, '').replace(SPACES, ' ')
  }
  text = text.trim()
  const points = Array.from(text)
  return points.length > max ? points.slice(0, max).join('').trim() : text
}

/** A password as the server hashes it: NFKC, 8-128 code points after that. null: not one. */
export function normalizeOnlinePassword(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.normalize('NFKC')
  const n = Array.from(text).length
  return n >= ONLINE_LIMITS.password[0] && n <= ONLINE_LIMITS.password[1] ? text : null
}

export const ONLINE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const ONLINE_CODE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/
export const ONLINE_ID = /^[A-Za-z0-9_-]{22}$/

/** A typed code as the server reads it: upper case, no spaces or dashes. null: not a code. */
export function normalizeOnlineCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const code = raw.toUpperCase().replace(/[\s-]/g, '')
  return ONLINE_CODE.test(code) ? code : null
}
