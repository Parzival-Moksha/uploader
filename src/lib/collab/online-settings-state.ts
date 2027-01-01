/** What the settings of an online world say, as a page shows them. */
export interface SettingsState {
  name: string
  visibility: string
  anyoneCanEdit: boolean
  pvpEnabled: boolean
  hasPassword?: boolean
  speak?: string
  voice?: string
  visitorVoice?: boolean
  /** Goes up with every saving. A server from before the rule does not say it. */
  settingsRev?: number
  /** The owner's code, also while the world is Private and no page shows it: every change of the password makes a new one. */
  doorCode?: string | null
}

export const settingsState = ({ name, visibility, anyoneCanEdit, pvpEnabled, hasPassword, speak, voice, visitorVoice, settingsRev, doorCode }: SettingsState): SettingsState =>
  ({ name, visibility, anyoneCanEdit, pvpEnabled, hasPassword, speak, voice, visitorVoice, settingsRev, doorCode })

/** Somebody saved in between. A password that was replaced shows in none of the fields, so the number and the code count too. */
export function settingsChanged(a: SettingsState, b: SettingsState): boolean {
  return a.settingsRev !== b.settingsRev || (a.doorCode ?? null) !== (b.doorCode ?? null) || a.name !== b.name || a.visibility !== b.visibility ||
    a.hasPassword !== b.hasPassword || a.pvpEnabled !== b.pvpEnabled || a.anyoneCanEdit !== b.anyoneCanEdit || a.speak !== b.speak ||
    a.voice !== b.voice || !!a.visitorVoice !== !!b.visitorVoice
}
