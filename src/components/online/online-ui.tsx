'use client'

import { createContext, useContext, useRef, useState } from 'react'

export type Visibility = 'private' | 'unlisted' | 'public'
export type MissionStatus = 'open' | 'in-progress' | 'done'

export interface WorldOptions {
  name: string
  visibility: Visibility
  anyoneCanEdit: boolean
  pvpEnabled: boolean
}

export interface OnlineWorld extends WorldOptions {
  id: string
  icon?: string
  thumbnailUrl?: string | null
  owned: boolean
  hasPassword: boolean
  guessingLocked?: boolean
  code?: string | null
  revisions?: readonly { rev: number; at: number; bytes: number }[]
}

export interface OnlineMission {
  id: string
  title: string
  notes: string
  status: MissionStatus
  assigneeName?: string | null
  canClaim: boolean
  canSetStatus: boolean
}

/** Commands go straight to the adapter. Never persist, log or echo a password or pasted invite.
 * An omitted password keeps the existing one. Only the explicit remove switch sends null. */
export type OnlineAction =
  | { type: 'go-online' | 'go-local' }
  | { type: 'join'; invite: string; password?: string }
  | { type: 'enter'; id: string; password?: string }
  | { type: 'create'; options: WorldOptions; password?: string }
  | { type: 'settings'; id: string; options: WorldOptions; password?: string | null }
  | { type: 'list-revisions' | 'rotate-code'; id: string }
  | { type: 'restore-revision'; id: string; rev: number }
  | { type: 'import'; localId: string; visibility: 'private' }
  | { type: 'add-mission'; title: string; notes: string }
  | { type: 'claim'; id: string }
  | { type: 'status'; id: string; status: MissionStatus }

/** Supplied only by the local client. The adapter owns identity, permissions, the network
 * and the return to local data. Keep room set until local saves are safe again. */
export interface OnlineUI {
  /** Opaque display generation, changed on account changes. Never a token. */
  generation: number
  connected: boolean
  creator: boolean
  /** Synchronously fence agent perception before rendering any shared mission text. */
  setMissionsVisible: (visible: boolean) => void
  busy?: string
  /** A safe, player-facing message. No raw responses. */
  notice?: string
  worlds: readonly OnlineWorld[]
  missions: readonly OnlineMission[]
  room: { worldId: string; name: string; code?: string; inviteLink?: string } | null
  /** Resolve true on success. Report failure in notice. */
  run: (action: OnlineAction) => Promise<boolean>
}

const OnlineContext = createContext<OnlineUI | null>(null)
export const OnlineUIProvider = OnlineContext.Provider
export const useOnlineUI = () => useContext(OnlineContext)

export const ONLINE_WORLDS_EVENT = 'oasis:open-online-worlds'
export function openOnlineWorlds() {
  window.dispatchEvent(new CustomEvent(ONLINE_WORLDS_EVENT))
}

/** Cover the first click before the adapter publishes busy. Never surface thrown payloads. */
export function useOnlineAction(ui: OnlineUI) {
  const running = useRef(false)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  async function send(action: OnlineAction) {
    if (ui.busy || running.current) return false
    running.current = true
    setPending(true)
    setFailed(false)
    try {
      const ok = await ui.run(action)
      setFailed(!ok)
      return ok
    } catch {
      setFailed(true)
      return false
    } finally {
      running.current = false
      setPending(false)
    }
  }
  return {
    send,
    busy: !!ui.busy || pending,
    message: ui.busy || (pending ? 'Working…' : ui.notice || (failed ? 'Couldn’t finish that. Please try again.' : '')),
  }
}

export type OnlineControls = ReturnType<typeof useOnlineAction>
