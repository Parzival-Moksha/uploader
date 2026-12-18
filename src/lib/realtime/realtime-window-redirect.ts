/**
 * Which placed agent windows hand over to the one realtime call panel when focused: only the old Real-time
 * (OpenAI voice) windows. NPC windows (Quest Zero's Fire Guardian) and Gemini windows keep their own panels.
 *
 * Returns null when the focused window is not one of them, else the avatar id the call should speak through
 * ('' when the window has no linked avatar: the panel keeps its own choice).
 */

interface WindowLike { id: string; agentType: string; linkedAvatarId?: string }
interface AvatarLike { id: string; linkedWindowId?: string }

export interface RealtimeWindowStore {
  placedAgentWindows: readonly WindowLike[]
  placedAgentAvatars: readonly AvatarLike[]
}

export function realtimeWindowAvatar(state: RealtimeWindowStore, focusedId: string | null | undefined): string | null {
  if (!focusedId) return null
  const win = state.placedAgentWindows.find(entry => entry.id === focusedId)
  if (!win || win.agentType !== 'realtime') return null
  const linked = win.linkedAvatarId && state.placedAgentAvatars.some(avatar => avatar.id === win.linkedAvatarId)
    ? win.linkedAvatarId
    : state.placedAgentAvatars.find(avatar => avatar.linkedWindowId === win.id)?.id
  return linked || ''
}
