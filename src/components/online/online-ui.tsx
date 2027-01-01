'use client'

import { createContext, useContext, useRef, useState } from 'react'
import type { SettingsState } from '@/lib/collab/online-settings-state'
import type { ChosenCopy, ListedModel } from '@/lib/collab/online-world-upload'
import type { OnlineSpeak, OnlineVoice } from '@/lib/collab/collab-online-types'

export type Visibility = 'private' | 'unlisted' | 'public'
export type MissionStatus = 'open' | 'in-progress' | 'done'

export interface WorldOptions {
  name: string
  visibility: Visibility
  anyoneCanEdit: boolean
  pvpEnabled: boolean
  /** Who may write in text chat. Missing when the server has no such rule yet. */
  speak?: OnlineSpeak
  /** Who may talk by voice, apart from text chat. Missing when the server has one rule for both. */
  voice?: OnlineVoice
  visitorVoice?: boolean
}

export interface OnlineWorld extends WorldOptions {
  id: string
  icon?: string
  thumbnailUrl?: string | null
  owned: boolean
  hasPassword: boolean
  guessingLocked?: boolean
  /** Imported from a world on this PC: models missing in it can be sent from here. */
  canSendModels?: boolean
  /** When it was made (ms), to tell two with the same name apart. */
  madeAt?: number
  /** The number of the import that made it; undefined when the server does not say. */
  tryId?: string | null
  /** Which state of its settings this is. */
  settingsRev?: number
  /** See SettingsState: never shown, `code` is. */
  doorCode?: string | null
  /** When something was last saved in it. */
  updatedAt?: number
  code?: string | null
  revisions?: readonly { rev: number; at: number; bytes: number }[]
}

export interface OnlineMission {
  id: string
  num?: number
  title: string
  notes: string
  status: MissionStatus
  assigneeName?: string | null
  createdByName?: string
  /** Claimer-private PR proof code (Hacker rule 7): present ONLY to the active claimer before XP is awarded. */
  claimCode?: string | null
  prNumber?: number | null
  landedByGithub?: string | null
  xpAwarded?: number
  /** True when the local daily/weekly cap is still holding this mission's XP back. */
  xpPendingCap?: boolean
  updatedAt?: number
  canClaim: boolean
  canSetStatus: boolean
}

/** Commands go straight to the adapter. Never persist, log or echo a password or pasted invite.
 * An omitted password keeps the existing one. Only the explicit remove switch sends null. */
export type OnlineAction =
  /** 'go-online' signs in and loads the lists; 'go-there' also takes the player in: the last world, else one of their own. */
  | { type: 'go-online' | 'go-there' | 'go-local' }
  | { type: 'join'; invite: string; password?: string }
  | { type: 'enter'; id: string; password?: string }
  | { type: 'create'; options: WorldOptions; password?: string }
  /** from: the state the form was opened on, whatever the list says since. */
  | { type: 'settings'; id: string; options: WorldOptions; password?: string | null; from?: SettingsState }
  | { type: 'list-revisions' | 'rotate-code'; id: string }
  | { type: 'restore-revision'; id: string; rev: number }
  | { type: 'delete-world'; id: string; expectedName?: string; expectedNeedsSuffix?: boolean }
  /** models: the files of this PC that may go, as the owner ticked them just now. Nothing else is sent, on neither. */
  | { type: 'import'; localId: string; visibility?: 'private'; options?: WorldOptions; password?: string; models?: readonly string[]; /** After an import without an answer: the world that is its copy, as it stood when it was chosen, or 'new'. */ copy?: 'new' | ChosenCopy }
  /** missing: the placements that stand there without their model, when the list was of those only. */
  | { type: 'send-models'; id: string; models: readonly string[]; missing?: readonly string[] }
  | { type: 'add-mission'; title: string; notes: string }
  | { type: 'claim'; id: string }
  | { type: 'status'; id: string; status: MissionStatus }
  | {
      type: 'run-mission-agent'
      id: string
      num: number
      expectedUpdatedAt: number
      expectedTitle: string
      expectedNotes: string
      expectedAuthor: string
      confirmedPrompt: string
    }

/** Supplied only by the local client. The adapter owns identity, permissions, the network
 * and the return to local data. Keep room set until local saves are safe again. */
export interface OnlineUI {
  /** Opaque display generation, changed on account changes. Never a token. */
  generation: number
  connected: boolean
  /** False: signed in or not, the lists are still to come. */
  listed?: boolean
  creator: boolean
  /** The server has a voice rule apart from text chat. Without it the sheets show the one rule for both. */
  voiceRule?: boolean
  /** Synchronously fence agent perception before rendering any shared mission text. */
  setMissionsVisible: (visible: boolean) => void
  busy?: string
  /** A safe, player-facing message. No raw responses. */
  notice?: string
  /** Where the player is on the way to, until the world is in. */
  going?: string
  /** Where the Back online button leads. */
  to?: string
  /** What the last press of it still needs from the player: a password, or a world to put online. A new object each time. */
  asks?: { password: string } | { putOnline: true }
  /** The world made or imported last from this page. */
  fresh?: string
  /** The last one they were in comes first. */
  worlds: readonly OnlineWorld[]
  missions: readonly OnlineMission[]
  /** True on a local Oasis where an isolated builder can be started in a clean temporary copy of the repo. */
  canRunMissionAgent?: boolean
  room: { worldId: string; name: string; code?: string; inviteLink?: string; visitorLink?: string } | null
  /** Resolve true on success. Report failure in notice. */
  run: (action: OnlineAction) => Promise<boolean>
  /** The worlds are looked at again: shows what the server holds now. */
  lookAgain?: () => Promise<void>
  /** The last look failed: the notice says so, and a button offers to look again. */
  unsure?: boolean
  /** A local world's own models, or those of the local world an online one came from. Null when it cannot be read. */
  listModels?: (of: { localId: string } | { worldId: string }) => Promise<ListedModel[] | null>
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
    listModels: ui.listModels,
    lookAgain: ui.unsure ? ui.lookAgain : undefined,
    busy: !!ui.busy || pending,
    message: ui.busy || (pending ? 'Working…' : ui.notice || (failed ? 'Couldn’t finish that. Please try again.' : '')),
  }
}

export type OnlineControls = Omit<ReturnType<typeof useOnlineAction>, 'listModels' | 'lookAgain'> & Pick<OnlineUI, 'listModels' | 'lookAgain'>
