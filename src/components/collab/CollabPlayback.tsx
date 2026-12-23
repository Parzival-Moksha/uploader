'use client'

import { useEffect } from 'react'
import styles from './voice-layout.module.css'
import { useCollabSession } from '@/lib/collab/collab-session'
import { roomTalk, setCollabVoice, useRoomSpeakers, useRoomTalk } from '@/lib/collab/collab-presence'
import { TAP_TO_HEAR } from '@/lib/collab/collab-voice'
import { registerRoomKey, talkKey } from '@/lib/collab/room-talk-key'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { getInputCapabilities } from '@/lib/input-manager'
import { useOasisStore } from '@/store/oasisStore'
import { controlCode, keyLabel } from '@/lib/controls/keybindings'
import { isTypingTarget } from '../forge/bolts/shared'

/** Outside settings so visitors can unlock sound while walking. */
export function CollabPlayback() {
  const mobile = isProbablyMobileDevice()
  const offered = useCollabSession(s => s.voiceOffered)
  const blocked = useCollabSession(s => s.voiceLine === TAP_TO_HEAR)
  const { phase, locked, waiting, line } = useRoomTalk()
  const speakers = useRoomSpeakers()
  useEffect(() => {
    if (!offered) return
    const keys = talkKey({ ...roomTalk, locked: () => useRoomTalk.getState().locked })
    const remove = registerRoomKey(keys)
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || document.hidden ||
        isTypingTarget(e.target) || isTypingTarget(document.activeElement) || !getInputCapabilities().transformShortcuts) return
      if (keys.down(e.code, e.repeat, !!useOasisStore.getState().selectedObjectId)) e.preventDefault()
    }
    const up = (e: KeyboardEvent) => keys.up(e.code)
    const hide = () => { if (document.hidden) keys.cancel() }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', keys.cancel)
    document.addEventListener('visibilitychange', hide)
    return () => {
      remove()
      keys.cancel()
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', keys.cancel)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [offered])
  if (!offered) return null
  const key = controlCode('room-talk')
  const hint = mobile ? 'Hold Talk, slide up to lock' : key ? 'Hold ' + keyLabel(key) + ' to talk or click to lock' : 'Lock mic'
  const status = phase === 'live' ? 'You are heard' + (waiting ? ' · ' + waiting + ' connecting' : '')
    : phase === 'connecting' ? 'Connecting...' : line || hint
  return (
    <div className={styles.lane + ' pointer-events-none fixed z-[120] mx-auto flex w-fit flex-col items-center gap-1 text-center'}
      style={{ top: 'max(4.5rem, calc(var(--voice-notice-top) + var(--guest-voice-clearance, 0px)))' }}>
      {mobile && !locked ? (
        <span role="status" className={'rounded-full px-4 py-2 text-sm font-semibold text-white shadow-lg ' +
          (phase === 'live' ? 'bg-emerald-800' : 'bg-slate-950/90')}>{line || status}</span>
      ) : (
      <button type="button" aria-pressed={locked} onClick={locked ? roomTalk.cancel : roomTalk.lock} title={locked ? 'Stop talking' : 'Click to lock the microphone on'}
        className={'pointer-events-auto rounded-full px-4 py-2 text-sm font-semibold text-white shadow-lg focus-visible:ring-2 ' +
          (locked ? 'bg-red-800' : phase === 'live' ? 'bg-emerald-800' : 'bg-slate-950/90')}>
        <span role="status">{line || status}</span>{locked && ' · Stop'}
      </button>
      )}
      {blocked && <button type="button" onClick={() => setCollabVoice(true)}
        className="pointer-events-auto rounded-full bg-slate-950 px-5 py-3 font-semibold text-white">{TAP_TO_HEAR}</button>}
      {!!speakers.length && <span className="max-w-full truncate rounded-full bg-slate-950/90 px-3 py-1 text-sm text-white">
        Speaking · {speakers.join(', ')}
      </span>}
    </div>
  )
}
