/**
 * Re-exports the canonical Online Oasis v1 shared types and text/code helpers from packages/oasis-room-server,
 * plus client-only request payload shapes.
 */
export * from '../../../packages/oasis-room-server/src/collab-online-types'
import type { OnlineMissionStatus, OnlineVisibility } from '../../../packages/oasis-room-server/src/collab-online-types'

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
}

export interface OnlineWorldSettingsPatch {
  name?: string
  icon?: string
  visibility?: OnlineVisibility
  anyoneCanEdit?: boolean
  pvp?: boolean
  password?: string | null
  rotateCode?: true
}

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
  origin: string
}
