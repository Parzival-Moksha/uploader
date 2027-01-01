/**
 * Re-exports the canonical Online Oasis v1 shared types and text/code helpers from packages/oasis-room-server,
 * plus client-only request payload shapes.
 */
export * from '../../../packages/oasis-room-server/src/collab-online-types'
import type { OnlineMissionStatus, OnlineSpeak, OnlineVisibility, OnlineVoice } from '../../../packages/oasis-room-server/src/collab-online-types'

export interface OnlineWorldCreateInput {
  name: string
  icon?: string
  visibility: OnlineVisibility
  anyoneCanEdit?: boolean
  pvp?: boolean
  password?: string
  snapshot?: Record<string, unknown>
}

export interface OnlineWorldImportInput {
  name: string
  icon?: string
  snapshot: Record<string, unknown>
  /** The number of this try (22 characters), for a server that knows them. */
  tryId?: string
}

export interface OnlineWorldSettingsPatch {
  name?: string
  icon?: string
  visibility?: OnlineVisibility
  anyoneCanEdit?: boolean
  pvp?: boolean
  speak?: OnlineSpeak
  voice?: OnlineVoice
  visitorVoice?: boolean
  password?: string | null
  rotateCode?: true
  /** The `settingsRev` this saving is based on. The server refuses it when somebody saved since. */
  base?: number
}

/** Where this PC keeps the models no other Oasis has: conjured ones, and models an agent's script made. */
export const OWN_MODEL_ROOT = /^\/(?:conjured|models\/imported)\//i

export interface OnlineMissionCreateInput {
  title: string
  notes?: string
  createdByName: string
}

export interface OnlineMissionPatchInput {
  title?: string
  notes?: string
  status?: OnlineMissionStatus
  claim?: true
  unclaim?: true
  assigneeName?: string
  delete?: true
}

export interface OnlineSessionInfo {
  session: string
  exp: number
  creator: boolean
  /** The room server takes visitors by link. */
  visitorLink?: boolean
  /** The room server has a voice rule of its own, apart from text chat. An older one has one rule for both. */
  voiceRule?: boolean
  /** The room server knows an import by its number (`tryId`) and never makes a second world of it. */
  importTries?: boolean
  origin: string
}
