'use client'

import { create } from 'zustand'
import type { MultiplayerRoomChatInput, MultiplayerRoomChatMessage } from './multiplayer-room-client'

/** A collab room's pasted picture (8B): `url` is a blob: URL this page made from the checked bytes, never an address
 *  from the room. The chat owns it: a message leaving the list revokes it. */
export interface WorldChatImage { id: string; url: string; w: number; h: number }
export type WorldChatMessage = MultiplayerRoomChatMessage & { image?: WorldChatImage }

const WORLD_CHAT_MAX_MESSAGES = 80
const WORLD_CHAT_MAX_TEXT = 280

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

function cleanChatText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, WORLD_CHAT_MAX_TEXT)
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
  open: boolean
  messages: WorldChatMessage[]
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
}

export const useWorldChat = create<WorldChatState>((set, get) => ({
  worldId: null,
  localSessionId: null,
  connected: false,
  canSendImages: false,
  canRemoveImages: false,
  imageEpoch: 0,
  open: false,
  messages: [],
  prefill: null,
  talkTarget: null,
  setWorldId: worldId => set(state => {
    if (state.worldId === worldId) return { worldId }
    releaseImages(state.messages)
    return { worldId, messages: [], open: false, imageEpoch: state.imageEpoch + 1 }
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

export function sendWorldChatMessage(text: string): boolean {
  const clean = cleanChatText(text)
  if (!clean || !worldChatSender) return false
  worldChatSender({ id: makeChatId(), text: clean })
  // One count on the deployed Oasis (lib/demo-hits.ts), never the text.
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:demo-hit', { detail: { e: 'chat' } }))
  return true
}

/** Adds a text line. Whatever came with it besides text, a picture least of all, is not kept (a room's message
 *  object can carry any field). False when the list did not take it (another world, or a line it has). */
export function appendWorldChatMessage(message: MultiplayerRoomChatMessage): boolean {
  const { id, worldId, sessionId, userId, playerId, displayName, color, text, createdAt } = message
  const line: WorldChatMessage = { id, worldId, sessionId, userId, playerId, displayName, color, text, createdAt }
  useWorldChat.getState().append(line)
  return useWorldChat.getState().messages.includes(line)
}

/** Adds a collab room's picture line (8B). Only a blob: URL this page made is taken; a line the list refused lets its
 *  URL go here, so the caller never holds one the chat does not. */
export function appendWorldChatImage(message: MultiplayerRoomChatMessage, image: WorldChatImage): boolean {
  if (typeof image.url !== 'string' || !image.url.startsWith('blob:')) return false
  const { id, worldId, sessionId, playerId, displayName, color, text, createdAt } = message
  const line: WorldChatMessage = { id, worldId, sessionId, playerId, displayName, color, text, createdAt, image: { ...image } }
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
