import type { OnlineSpeak } from './collab-online-types'

/** Why this person's chat field is closed, in one friendly line; null when they may write. */
export function chatClosedLine(canSpeak: boolean, speak: OnlineSpeak | undefined): string | null {
  if (canSpeak) return null
  if (speak === 'owner') return 'Only the owner writes here. You can read along.'
  return speak === 'nobody' ? 'The chat is closed in this world.' : 'You can’t write in this world right now.'
}

/** Why a line did not go out (the room server's `chat-refused`). */
export function chatRefusedLine(why: 'world' | 'slow', speak: OnlineSpeak | undefined): string {
  return why === 'slow' ? 'Too fast. Wait a few seconds, then send it again.' : chatClosedLine(false, speak)!
}
