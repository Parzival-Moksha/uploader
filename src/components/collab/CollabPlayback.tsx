'use client'

import { useEffect } from 'react'
import styles from './voice-layout.module.css'
import { useKitStyle } from '@/components/ui-kit'
import { useCollabSession } from '@/lib/collab/collab-session'
import { roomTalk, setCollabVoice, useRoomSpeakers, useRoomTalk } from '@/lib/collab/collab-presence'
import { TAP_TO_HEAR } from '@/lib/collab/collab-voice'
import { registerRoomKey, talkKey } from '@/lib/collab/room-talk-key'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { getInputCapabilities, useInputManager } from '@/lib/input-manager'
import { useOasisStore } from '@/store/oasisStore'
import { controlCode, keyLabel } from '@/lib/controls/keybindings'
import { isTypingTarget } from '../forge/bolts/shared'

export function shouldHidePhoneVoiceOverlay(layers: readonly string[], phase: string, locked: boolean): boolean {
  if (locked || phase === 'live') return false
  return layers.includes('world-menu') || layers.includes('settings-menu')
}

/** Outside settings so visitors can unlock sound while walking. */
export function CollabPlayback() {
  const kit = useKitStyle()
  const mobile = isProbablyMobileDevice()
  const uiLayers = useInputManager(s => s._uiLayerStack)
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
  const voiceState = locked ? 'locked' : phase
  const liveBars = phase === 'live' || locked
  const hideBehindPhoneMenu = shouldHidePhoneVoiceOverlay(uiLayers, phase, locked)
  return (
    <div
      data-voice-overlay=""
      data-kit-style={kit}
      data-phone-menu-open={hideBehindPhoneMenu ? '1' : undefined}
      className={styles.lane + ' ' + styles.overlay + ' pointer-events-none fixed ' + (liveBars ? 'z-[calc(var(--z-menu)_+_10)]' : 'z-[120]') + ' mx-auto flex w-fit flex-col items-center gap-2 text-center'}
    >
      {mobile && !locked ? (
        <span role="status" data-kit-style={kit} data-voice-state={voiceState} className={styles.bubble}>
          {liveBars ? (
            <span aria-hidden="true" className={styles.wave}><i /><i /><i /></span>
          ) : (
            <span aria-hidden="true" className={styles.dot} />
          )}
          <span className={styles.bubbleText}>{line || status}</span>
        </span>
      ) : (
      <button type="button" aria-pressed={locked} onClick={locked ? roomTalk.cancel : roomTalk.lock} title={locked ? 'Stop talking' : 'Click to lock the microphone on'}
        data-kit-style={kit} data-voice-state={voiceState} className={styles.bubble + ' pointer-events-auto'}>
        {liveBars ? (
          <span aria-hidden="true" className={styles.wave}><i /><i /><i /></span>
        ) : (
          <span aria-hidden="true" className={styles.dot} />
        )}
        <span role="status" className={styles.bubbleText}>{line || status}</span>
        {locked && <span className={styles.stop}>Stop</span>}
      </button>
      )}
      {blocked && <button type="button" onClick={() => setCollabVoice(true)} data-kit-style={kit} data-voice-cta="1"
        className={styles.cta + ' pointer-events-auto'}>{TAP_TO_HEAR}</button>}
      {!!speakers.length && <span data-kit-style={kit} data-voice-speakers="" className={styles.speakers}>
        <span aria-hidden="true" className={styles.wave}><i /><i /><i /></span>
        <span className={styles.speakerLabel}>Speaking</span>
        <span aria-hidden="true" className={styles.speakerSep}> · </span>
        <span className={styles.speakerNames}><bdi>{speakers.join(', ')}</bdi></span>
      </span>}
    </div>
  )
}
