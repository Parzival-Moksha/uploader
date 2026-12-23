'use client'

import { create } from 'zustand'
import type { MultiplayerRoomChatInput, MultiplayerRoomChatMessage } from './multiplayer-room-client'

/** A collab room's pasted picture (8B): `url` is a blob: URL this page made from the checked bytes, never an address
 *  from the room. The chat owns it: a message leaving the list revokes it. */
export interface WorldChatImage { id: string; url: string; w: number; h: number }
export type WorldChatMessage = MultiplayerRoomChatMessage & { image?: WorldChatImage }

const WORLD_CHAT_MAX_MESSAGES = 80
const WORLD_CHAT_MAX_TEXT = 280
const WORLD_CHAT_MAX_NAME = 40

let worldChatSender: ((input: MultiplayerRoomChatInput) => void) | null = null
/** A collab room's picture sender (8B): resolves to null when the picture went, else a line for the person. */
let worldChatImageSender: ((file: Blob) => Promise<string | null>) | null = null
let worldChatImageRemover: ((sid: string) => void) | null = null

/** The blob: URLs of messages that left the list are let go (only ones this page made, by their scheme). */
function releaseImages(gone: WorldChatMessage[]): void {
  for (const message of gone) {
    const url = message.image?.url
    if (url && url.startsWith('blob:')) { try { URL.revokeObjectURL(url) } catch { /* gone already */ } }
  }
}

/** Whitespace normalized to plain space BEFORE invisible/control stripping so tabs/newlines never glue words. */
const CHAT_WHITESPACE = /[\r\n\t\v\f\u0085\u2028\u2029]/g
/** Controls + Braille blank + Default_Ignorable_Code_Point EXCEPT ZWNJ (U+200C for Persian), ZWJ (U+200D), and VS16 (U+FE0F) for emoji in chat lines. */
const CHAT_LINE_INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u2800]|(?![\u200c\u200d\ufe0f])\p{Default_Ignorable_Code_Point}/gu
/** For display names: strip ALL Default_Ignorable_Code_Point (incl. U+3164, U+FFA0, U+00AD, U+034F, U+200C, U+200D, U+FE0F) + U+2800 + controls. */
const CHAT_NAME_INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u2800]|\p{Default_Ignorable_Code_Point}/gu
/** Drop U+200C/U+200D immediately before a combining mark so joiners between accents cannot bypass the combining-mark cap (Hacker C1). */
const CHAT_JOINER_BEFORE_MARK = /[\u200c\u200d]+(?=\p{M})/gu
/** Cap stacked combining marks to at most 3 in a row (stops 200-accent Zalgo flood). */
const CHAT_COMBINING_CAP = /(\p{M}{3})\p{M}+/gu

/** Plain-text cleaner for chat lines: whitespace -> space first, strip invisibles (preserving ZWNJ/ZWJ/VS16), drop joiners before combining marks, cap combining marks to 3, cap by code points BEFORE joiner-only emptiness check. */
export function sanitizeChatDisplayText(raw: string, max = WORLD_CHAT_MAX_TEXT): string {
  const cleaned = String(raw ?? '')
    .replace(CHAT_WHITESPACE, ' ')
    .replace(CHAT_LINE_INVISIBLE, '')
    .replace(CHAT_JOINER_BEFORE_MARK, '')
    .replace(CHAT_COMBINING_CAP, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  const points = Array.from(cleaned)
  const capped = (points.length > max ? points.slice(0, max).join('') : cleaned).trim()
  // Drop lines that only contain ZWNJ / ZWJ / VS16 after capping (Merge Goat HOLD 4629: 280 ZWNJs + 'a').
  if (!capped.replace(/[\u200c\u200d\ufe0f]/g, '').trim()) return ''
  return capped
}

/** Plain-text cleaner for sender display names: strips all Default_Ignorable + U+2800 + controls so invisible names fall back cleanly. */
export function sanitizeChatDisplayName(raw: string, max = WORLD_CHAT_MAX_NAME): string {
  const cleaned = String(raw ?? '')
    .replace(CHAT_WHITESPACE, ' ')
    .replace(CHAT_NAME_INVISIBLE, '')
    .replace(CHAT_COMBINING_CAP, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  const points = Array.from(cleaned)
  return points.length > max ? points.slice(0, max).join('').trim() : cleaned
}

function cleanChatText(text: string): string {
  return sanitizeChatDisplayText(text, WORLD_CHAT_MAX_TEXT)
}

function makeChatId(): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `chat-${Date.now().toString(36)}-${rand}`
}

interface WorldChatState {
  worldId: string | null
  localSessionId: string | null
  connected: boolean
  /** A collab room that takes pasted pictures is on (8B). */
  canSendImages: boolean
  /** A room's host: may take away the pictures of a seat that has left (the room server checks it again). */
  canRemoveImages: boolean
  /** Moves with every new picture sender and every world: a paste's answer from an older one is not this room's. */
  imageEpoch: number
  /** Goes up when the room or world really changes, not at a reconnect: what was typed for the old one goes with it. */
  roomEpoch: number
  open: boolean
  messages: WorldChatMessage[]
  /** The last line this page sent that the room did not take, and why; the box puts it back. */
  refused: { text: string; line: string } | null
  /** Text the box starts with the next time it opens (the Djinn's "djinn, "); taken once. */
  prefill: string | null
  /** Someone you can talk to by pressing E, standing near you (the party Djinn), or null. */
  talkTarget: { name: string; prefix: string } | null
  setWorldId: (worldId: string | null) => void
  setLocalSessionId: (sessionId: string | null) => void
  setConnected: (connected: boolean) => void
  setCanSendImages: (on: boolean) => void
  setOpen: (open: boolean) => void
  openWith: (text: string) => void
  takePrefill: () => string | null
  setTalkTarget: (target: { name: string; prefix: string } | null) => void
  append: (message: WorldChatMessage) => void
  clear: () => void
  /** Drops the picture messages with these ids (the room no longer has them). */
  dropImages: (ids: string[]) => void
  /** The room is another one from here: lines, a refused line, and what was typed all go. */
  leaveRoom: () => void
}

/** Another room or world: its chat starts with nothing of the last one, neither lines nor what was still in the box
 *  (Merge Kid, 23 Dec: a line refused in room A stood in room B's box, one Enter from being sent there). */
function emptied(state: WorldChatState) {
  releaseImages(state.messages)
  onItsWay = ''
  return { messages: [], open: false, refused: null, prefill: null, roomEpoch: state.roomEpoch + 1 }
}

export const useWorldChat = create<WorldChatState>((set, get) => ({
  worldId: null,
  localSessionId: null,
  connected: false,
  canSendImages: false,
  canRemoveImages: false,
  imageEpoch: 0,
  roomEpoch: 0,
  open: false,
  messages: [],
  refused: null,
  prefill: null,
  talkTarget: null,
  setWorldId: worldId => set(state => {
    if (state.worldId === worldId) return { worldId }
    return { ...emptied(state), worldId, imageEpoch: state.imageEpoch + 1 }
  }),
  setLocalSessionId: localSessionId => set({ localSessionId }),
  setConnected: connected => set({ connected }),
  setCanSendImages: canSendImages => set({ canSendImages }),
  setOpen: open => set({ open }),
  openWith: text => set({ open: true, prefill: text }),
  takePrefill: () => { const text = get().prefill; if (text !== null) set({ prefill: null }); return text },
  setTalkTarget: talkTarget => set(state => (state.talkTarget?.name === talkTarget?.name ? state : { talkTarget })),
  append: message => set(state => {
    if (state.worldId && message.worldId !== state.worldId) return state
    if (state.messages.some(item => item.id === message.id)) return state
    const all = [...state.messages, message]
    const cut = Math.max(0, all.length - WORLD_CHAT_MAX_MESSAGES)
    releaseImages(all.slice(0, cut))
    return { messages: all.slice(cut) }
  }),
  leaveRoom: () => set(state => emptied(state)),
  clear: () => set(state => {
    releaseImages(state.messages)
    return { messages: [] }
  }),
  dropImages: ids => set(state => {
    const gone = new Set(ids)
    const dropped = state.messages.filter(message => message.image && gone.has(message.image.id))
    if (!dropped.length) return state
    releaseImages(dropped)
    return { messages: state.messages.filter(message => !dropped.includes(message)) }
  }),
}))

export function setWorldChatSender(sender: ((input: MultiplayerRoomChatInput) => void) | null): void {
  worldChatSender = sender
  useWorldChat.getState().setConnected(Boolean(sender))
}

/** This page's last line, until the room has shown it. */
let onItsWay = ''
/** The room did not pass on what was sent last. */
export function noteWorldChatRefused(line: string): void {
  useWorldChat.setState({ refused: { text: onItsWay, line } })
  onItsWay = ''
}

export function sendWorldChatMessage(text: string): boolean {
  const clean = cleanChatText(text)
  if (!clean || !worldChatSender) return false
  onItsWay = clean
  if (useWorldChat.getState().refused) useWorldChat.setState({ refused: null })
  worldChatSender({ id: makeChatId(), text: clean })
  // One count on the deployed Oasis (lib/demo-hits.ts), never the text.
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:demo-hit', { detail: { e: 'chat' } }))
  return true
}

/** Adds a text line. Whatever came with it besides text, a picture least of all, is not kept (a room's message
 *  object can carry any field). Strips direction marks / zero-width / tag chars (Hacker rule 3).
 *  False when the list did not take it (empty after cleaning, another world, or a line it has). */
export function appendWorldChatMessage(message: MultiplayerRoomChatMessage): boolean {
  const { id, worldId, sessionId, userId, playerId, displayName, color, text, createdAt } = message
  const cleanText = sanitizeChatDisplayText(text, WORLD_CHAT_MAX_TEXT)
  if (!cleanText) return false
  if (cleanText === onItsWay && sessionId === useWorldChat.getState().localSessionId) onItsWay = ''
  const cleanName = typeof displayName === 'string' ? sanitizeChatDisplayName(displayName, WORLD_CHAT_MAX_NAME) : displayName
  const line: WorldChatMessage = { id, worldId, sessionId, userId, playerId, displayName: cleanName, color, text: cleanText, createdAt }
  useWorldChat.getState().append(line)
  return useWorldChat.getState().messages.includes(line)
}

/** Adds a collab room's picture line (8B). Only a blob: URL this page made is taken; a line the list refused lets its
 *  URL go here, so the caller never holds one the chat does not. */
export function appendWorldChatImage(message: MultiplayerRoomChatMessage, image: WorldChatImage): boolean {
  if (typeof image.url !== 'string' || !image.url.startsWith('blob:')) return false
  const { id, worldId, sessionId, playerId, displayName, color, text, createdAt } = message
  const cleanText = sanitizeChatDisplayText(text, WORLD_CHAT_MAX_TEXT) || 'sent a picture'
  const cleanName = typeof displayName === 'string' ? sanitizeChatDisplayName(displayName, WORLD_CHAT_MAX_NAME) : displayName
  const line: WorldChatMessage = { id, worldId, sessionId, playerId, displayName: cleanName, color, text: cleanText, createdAt, image: { ...image } }
  useWorldChat.getState().append(line)
  const taken = useWorldChat.getState().messages.includes(line)
  if (!taken) releaseImages([line])
  return taken
}

/** The host's remover of a departed seat's pictures (null for everyone else). */
export function setWorldChatImageRemover(remover: ((sid: string) => void) | null): void {
  worldChatImageRemover = remover
  useWorldChat.setState({ canRemoveImages: Boolean(remover) })
}

/** Asks the room to take away that seat's pictures; they leave this page when the room says they are gone. */
export function removeWorldChatImagesOf(sid: string): void {
  if (sid) worldChatImageRemover?.(sid)
}

export function setWorldChatImageSender(sender: ((file: Blob) => Promise<string | null>) | null): void {
  worldChatImageSender = sender
  useWorldChat.setState(state => ({ canSendImages: Boolean(sender), imageEpoch: state.imageEpoch + 1 }))
}

/** A paste's answer: it went, it was refused (a line for the person), or the room it was pasted in is gone (say nothing). */
export type WorldChatPasteResult = { state: 'sent' } | { state: 'refused'; line: string } | { state: 'stale' }

/** A pasted picture to the room it was pasted in (8B). An answer that comes after that room is gone is 'stale'. */
export async function sendWorldChatImage(file: Blob): Promise<WorldChatPasteResult> {
  const sender = worldChatImageSender
  const epoch = useWorldChat.getState().imageEpoch
  if (!sender) return { state: 'refused', line: 'Pictures go to a room only.' }
  const refusal = await sender(file)
  if (worldChatImageSender !== sender || useWorldChat.getState().imageEpoch !== epoch) return { state: 'stale' }
  return refusal === null ? { state: 'sent' } : { state: 'refused', line: refusal }
}

export interface RecentChatBubble {
  id: string
  text: string
  createdAt: number
}

/** The last thing each player said in the last few seconds, by room session: shown over their heads. */
export const CHAT_BUBBLE_MS = 7000
export function recentChatBySession(messages: WorldChatMessage[], now: number): Map<string, string> {
  const out = new Map<string, string>()
  for (const message of messages) {
    if (now - message.createdAt > CHAT_BUBBLE_MS) continue
    out.set(message.sessionId, message.text)
  }
  return out
}

/** Same as `recentChatBySession`, preserving message `id` so repeated identical text still triggers a fresh speech animation. */
export function recentChatBubbleBySession(messages: WorldChatMessage[], now: number): Map<string, RecentChatBubble> {
  const out = new Map<string, RecentChatBubble>()
  for (const message of messages) {
    if (now - message.createdAt > CHAT_BUBBLE_MS) continue
    out.set(message.sessionId, { id: message.id, text: message.text, createdAt: message.createdAt })
  }
  return out
}
