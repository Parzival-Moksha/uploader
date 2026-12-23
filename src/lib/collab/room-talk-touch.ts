import type { TalkHold } from './collab-voice'

export function roomTalkTouch(talk: {
  press(): TalkHold | undefined
  cancel(): void
  locked(): boolean
}) {
  let finger: { id: number; y: number; slid: boolean; hold: TalkHold } | undefined
  return {
    down(id: number, y: number, capture: () => void) {
      if (finger) return
      if (talk.locked()) { talk.cancel(); return }
      try { capture() } catch { return }
      const hold = talk.press()
      if (hold) finger = { id, y, slid: false, hold }
    },
    move(id: number, y: number) {
      if (finger?.id !== id || finger.slid || finger.y - y < 48) return
      finger.slid = true
      finger.hold.lockHeld()
    },
    up(id: number) {
      if (finger?.id !== id) return
      const { hold } = finger
      finger = undefined
      hold.release()
    },
    lost(id?: number) {
      if (!finger || (id !== undefined && finger.id !== id)) return
      const { hold } = finger
      finger = undefined
      hold.cancel()
    },
  }
}
