import { oldHandles } from '../forge/old-handles'
import type { TalkHold } from './collab-voice'
import { matchesControl } from '../controls/keybindings'

interface TalkActions {
  press(): TalkHold | undefined
  lock(): void
  cancel(): void
  locked(): boolean
}

export function talkKey(actions: TalkActions) {
  let hold: TalkHold | undefined
  let down = ''
  let tapAt = -Infinity
  let started = 0
  let pendingRead: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  function cancel() {
    clearTimeout(timer)
    down = ''
    tapAt = -Infinity
    pendingRead = undefined
    hold?.cancel()
    hold = undefined
  }

  return {
    cancel,
    down(code: string, repeat: boolean, selected: boolean, read?: () => void) {
      if (!matchesControl(code, 'room-talk') || (selected && oldHandles() && matchesControl(code, 'handle-move'))) return false
      if (repeat || down) return true
      down = code
      started = Date.now()
      if (actions.locked()) { cancel(); actions.cancel(); return true }
      if (read) {
        pendingRead = read
        timer = setTimeout(() => { pendingRead = undefined; hold = actions.press() }, 250)
      } else if (started - tapAt <= 320) {
        tapAt = -Infinity
        actions.lock()
      } else hold = actions.press()
      return true
    },
    up(code: string) {
      if (!down || down !== code) return
      clearTimeout(timer)
      down = ''
      if (pendingRead) {
        const open = pendingRead
        pendingRead = undefined
        tapAt = -Infinity
        open()
        return
      }
      tapAt = hold && !actions.locked() && Date.now() - started < 250 ? Date.now() : -Infinity
      hold?.release()
      hold = undefined
    },
  }
}

// The Pill reader runs in capture, before the general room shortcut.
let reader: ReturnType<typeof talkKey> | undefined
export function registerRoomKey(handler: ReturnType<typeof talkKey>) {
  reader = handler
  return () => { if (reader === handler) reader = undefined }
}
export function deferPillRead(code: string, read: () => void) {
  return reader?.down(code, false, false, read) ?? false
}
