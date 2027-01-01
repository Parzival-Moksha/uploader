'use client'

import { matchesControl } from '@/lib/controls/keybindings'
import { useControlKey } from '@/lib/controls/use-keybindings'

import { type ClipboardEvent, type CSSProperties, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useAudioManager } from '@/lib/audio-manager'
import { useUILayer } from '@/lib/input-manager'
import { usePhoneFullPanel } from '@/lib/phone-panel-lock'
import { useRailMenuExclusion } from '@/hooks/useRailMenuExclusion'
import { removeWorldChatImagesOf, sanitizeChatDisplayName, sanitizeChatDisplayText, sendWorldChatImage, sendWorldChatMessage, useWorldChat } from '@/lib/world-chat'
import { useCollabSession, type CollabRole } from '@/lib/collab/collab-session'
import { chatClosedLine } from '@/lib/collab/speak'
import type { CollabTalk } from '../../../packages/oasis-room-server/src/collab-sanitize'
import { resolveVisitorDisplayName } from '@/lib/multiplayer-identity'
import { useWizardDockVersion, wizardDockInset } from '@/lib/forge/wizard-dock'
import { KitButton, useKitStyle } from '@/components/ui-kit'
import { GameMenuButton } from '@/components/forge/GameMenuButton'
import { PrivateNotice, RoomAgentCard, RoomPersonCard } from './RoomPersonCard'
import { seatLabel, selectPerson, useRoomPeople } from '@/lib/collab/room-people'
import { useKeyboardInset } from '@/lib/keyboard-inset'
import { isFilmMode } from '@/lib/film-mode'

/** The chat box in the kit's looks. Forged: the gold plate frame of the Three spells bars (public/ui/rail/plate-gold.png), a dark field with gold lettering. */
const CHAT_CSS = `
[data-world-chat-form] { background: rgba(10,12,18,0.94); border: 1px solid rgba(255,255,255,0.2); border-radius: 12px; color: #f5f1e6; }
[data-world-chat-form] input { min-width: 0; flex: 1; border-radius: 8px; border: 1px solid rgba(255,255,255,0.2); background: rgba(255,255,255,0.08); padding: 9px 12px; font-size: 16px; color: inherit; outline: none; }
[data-world-chat-form] input::placeholder { color: rgba(255,255,255,0.45); }
[data-world-chat-form] input:focus { border-color: rgba(245,201,106,0.8); }
[data-world-chat-form][data-kit-style="forged"] { border: 3px solid transparent; border-image: url(/ui/rail/plate-gold.png) 46 / 14px / 2px stretch; border-radius: 0; background: linear-gradient(180deg, rgba(14,15,20,0.97), rgba(8,9,13,0.99)); box-shadow: 0 8px 26px rgba(0,0,0,0.6); }
[data-world-chat-form][data-kit-style="forged"] input { border-radius: 2px; border-color: #6b4f1f; background: #0b0907; color: #f1dca8; box-shadow: inset 0 1px 3px #000; }
[data-world-chat-form][data-kit-style="parchment"] { background: #e8d5a8; border: 2px solid #6b4a1e; color: #2b1a08; }
[data-world-chat-form][data-kit-style="parchment"] input { background: #fff8e2; border-color: #6b4a1e; color: #2b1a08; }
[data-world-chat-form][data-kit-style="parchment"] input::placeholder { color: rgba(43,26,8,0.6); }
[data-world-chat-form][data-kit-style="terminal"] { background: #050b07; border: 1px solid #22c55e; border-radius: 0; color: #b8f8c8; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
[data-world-chat-form][data-kit-style="terminal"] input { border-radius: 0; border-color: #22c55e; background: #030805; color: #dcfce7; }
[data-world-chat-form][data-kit-style="terminal"] input::placeholder { color: rgba(134,239,172,0.56); }
[data-world-chat-form][data-kit-style="terminal"] input:focus { border-color: #fbbf24; }
[data-world-chat-form] .kit-btn { padding: 8px 12px 7px; font-size: 11px; letter-spacing: 0.08em; white-space: nowrap; }
[data-world-chat-people-list] { background: rgba(10,12,18,0.96); border: 1px solid rgba(255,255,255,0.22); border-radius: 10px; color: #f5f1e6; box-shadow: 0 10px 28px rgba(0,0,0,0.68); }
[data-world-chat-people-list][data-kit-style="glass"] { background: color-mix(in srgb, var(--kit-glass-bg, rgba(31,33,37,0.1)) 22%, rgba(10,13,20,0.94)); border-color: color-mix(in srgb, var(--kit-glass-border, rgba(255,255,255,0.18)) 65%, rgba(255,255,255,0.28)); color: #f4f8fc; }
[data-world-chat-people-list][data-kit-style="forged"] { border: 2px solid #8a6a30; border-radius: 4px; background: linear-gradient(180deg, rgba(16,17,22,0.98), rgba(9,10,14,0.99)); color: #f1dca8; }
[data-world-chat-people-list][data-kit-style="parchment"] { background: #e8d5a8; border: 2px solid #6b4a1e; color: #2b1a08; }
[data-world-chat-people-list][data-kit-style="terminal"] { background: #050b07; border: 1px solid #22c55e; border-radius: 0; color: #b8f8c8; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
/* On a phone the open box stands over the bottom edge, where the stick and the button column are: while you type they step aside (Citizens, 14 Dec: the box covered Jump and the top of Dash). */
:root[data-world-chat-open] [data-mobile-joystick], :root[data-world-chat-open] [data-mobile-stack] { visibility: hidden !important; pointer-events: none !important; }
/* Landscape phone with room voice: keep chat, person cards and remote agent cards to the right of TALK (left: 144..264px) and bounded by the smaller of keyboard-visible height and FULLSCREEN/FPS clearance. */
@media (min-width: 480px) and (max-height: 540px) {
  :root[data-world-chat-open][data-world-chat-voice] [data-world-chat-form] { left: 274px !important; right: 12px !important; width: auto !important; max-height: min(var(--chat-kb-max-h, calc(100dvh - 76px)), calc(100dvh - 76px)) !important; }
}
`

export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  // A focused control owns Enter even if the kit renders it outside the panel.
  return tag === 'INPUT'
    || tag === 'BUTTON'
    || tag === 'TEXTAREA'
    || tag === 'SELECT'
    || el.isContentEditable
    || Boolean(el.closest('[data-ui-panel]'))
}

/** Notice inside the chat composer when the user's own "Chat and voice" switch blocks incoming messages. */
export function chatTalkNotice(role: CollabRole | null, talk: CollabTalk): string | null {
  if (role !== 'host' && role !== 'guest' && role !== 'online') return null
  if (talk === 'none') return 'You hear nobody. Messages to you do not arrive.'
  if (talk === 'host') return 'You hear only the host. Messages from other guests do not arrive.'
  return null
}

export function WorldChatOverlay({ visible = true }: { visible?: boolean }) {
  const useKey = useControlKey('use')
  const messages = useWorldChat(state => state.messages)
  const connected = useWorldChat(state => state.connected)
  const canSendImages = useWorldChat(state => state.canSendImages)
  const imageEpoch = useWorldChat(state => state.imageEpoch)
  const roomEpoch = useWorldChat(state => state.roomEpoch)
  // A pasted picture's progress or refusal (8B), shown under the box for a few seconds.
  const [imageNote, setImageNote] = useState<string | null>(null)
  const imageNoteTimer = useRef<number | null>(null)
  const open = useWorldChat(state => state.open)
  const setOpen = useWorldChat(state => state.setOpen)
  const localSessionId = useWorldChat(state => state.localSessionId)
  const canRemoveImages = useWorldChat(state => state.canRemoveImages)
  const roomSeats = useCollabSession(state => state.seats)
  const person = useRoomPeople(state => state.selected)
  const remoteAgent = useRoomPeople(state => state.selectedAgent)
  const threads = useRoomPeople(state => state.threads)
  const onlineHost = useCollabSession(s => s.onlineIsHost)
  const visiting = useCollabSession(s => s.visitor)
  const collabRole = useCollabSession(state => state.role)
  const collabTalk = useCollabSession(state => state.switches.talk)
  const voiceOffered = useCollabSession(state => state.voiceOffered)
  const canSpeak = useCollabSession(state => state.canSpeak)
  const speak = useCollabSession(state => state.onlineWorld?.speak)
  const closedLine = chatClosedLine(canSpeak, speak)
  const refused = useWorldChat(state => state.refused)
  const talkNotice = closedLine ?? chatTalkNotice(collabRole, collabTalk)
  const talkTarget = useWorldChat(state => state.talkTarget)
  // The docked Wizard console covers the right edge: the chat sits left of it while it is open.
  useWizardDockVersion()
  const dockInset = typeof window === 'undefined' ? 0 : wizardDockInset(window.innerWidth)
  const rightOfDock = dockInset > 0 ? { right: dockInset + 16 } : undefined
  const [draft, setDraft] = useState('')
  const [peopleOpen, setPeopleOpen] = useState(false)
  const [now, setNow] = useState(Date.now())
  const inputRef = useRef<HTMLInputElement | null>(null)
  const kitLook = useKitStyle()
  // A phone (touch): the box docks above the on-screen keyboard (window.visualViewport) so what is typed and Send stay in view.
  const [touch, setTouch] = useState(false)
  useEffect(() => { setTouch(window.matchMedia('(pointer: coarse)').matches) }, [])
  const keyboard = useKeyboardInset(touch && open)
  const lastSoundIdRef = useRef<string | null>(null)
  const onlinePeople = collabRole === 'online' || (collabRole === 'guest' && visiting)
  const otherSeats = useMemo(
    () => (onlinePeople ? roomSeats.filter(seat => !seat.ghost && seat.role && seat.sid !== localSessionId) : []),
    [onlinePeople, roomSeats, localSessionId],
  )
  const closeChat = useCallback(() => setOpen(false), [setOpen])

  useUILayer('world-chat', visible && open)
  usePhoneFullPanel(Boolean(visible && open), 'world-chat')
  useRailMenuExclusion('chat', Boolean(visible && open), closeChat)
  // Tell the touch controls to step aside while the box is open (the page root carries it for as long as the box stands).
  useEffect(() => {
    if (!touch || !open) return
    document.documentElement.setAttribute('data-world-chat-open', '')
    if (voiceOffered) document.documentElement.setAttribute('data-world-chat-voice', '')
    else document.documentElement.removeAttribute('data-world-chat-voice')
    return () => {
      document.documentElement.removeAttribute('data-world-chat-open')
      document.documentElement.removeAttribute('data-world-chat-voice')
    }
  }, [touch, open, voiceOffered])
  useEffect(() => {
    if (!open || !otherSeats.length) setPeopleOpen(false)
  }, [open, otherSeats.length, roomEpoch])

  useEffect(() => {
    if (visible || !open) return
    setOpen(false)
    setDraft('')
  }, [open, setOpen, visible])

  useEffect(() => {
    if (!visible) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [visible])

  useEffect(() => {
    if (!visible) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (isFilmMode()) return // its box would open unseen and take the keys
      // Enter on the Chat rail button is that button's own press (it toggles); from anywhere else in the world Enter opens the box.
      const onChatButton = event.target instanceof Element && Boolean(event.target.closest('[data-rail-button="chat"]'))
      if (event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && !isTypingTarget(event.target) && !onChatButton) {
        event.preventDefault()
        setOpen(true)
        window.setTimeout(() => inputRef.current?.focus(), 0)
      } else if ((matchesControl(event.code, 'use') || matchesControl(event.code, 'talk')) && !open && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey && !isTypingTarget(event.target) && useWorldChat.getState().talkTarget) {
        // Standing next to someone you can talk to (the party Djinn): E or T opens the chat with their name typed.
        event.preventDefault()
        event.stopPropagation()
        useWorldChat.getState().openWith(useWorldChat.getState().talkTarget?.prefix || '')
      } else if (event.key === 'Escape' && open) {
        event.preventDefault()
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [open, setOpen, visible])

  useEffect(() => {
    if (!open) return
    const prefill = useWorldChat.getState().takePrefill()
    if (prefill !== null) setDraft(prefill)
    window.setTimeout(() => {
      const input = inputRef.current
      if (!input) return
      input.focus()
      // The cursor after the typed name, so the guest just goes on typing.
      const end = input.value.length
      try { input.setSelectionRange(end, end) } catch { /* not a text input */ }
    }, 0)
  }, [open])

  useEffect(() => {
    const latest = messages[messages.length - 1]
    if (!latest || latest.id === lastSoundIdRef.current) return
    lastSoundIdRef.current = latest.id
    if (latest.sessionId && latest.sessionId !== localSessionId) {
      useAudioManager.getState().play('notification')
    }
  }, [localSessionId, messages])

  const visibleMessages = useMemo(() => {
    const recent = messages.filter(message => !threads.get(message.sessionId)?.muted && (open || now - message.createdAt < 18_000))
    return recent.slice(-10)
  }, [messages, now, open, threads])

  useEffect(() => () => { if (imageNoteTimer.current !== null) window.clearTimeout(imageNoteTimer.current) }, [])
  const showImageNote = (text: string | null, forMs = 0) => {
    if (imageNoteTimer.current !== null) window.clearTimeout(imageNoteTimer.current)
    imageNoteTimer.current = null
    setImageNote(text)
    if (text && forMs > 0) imageNoteTimer.current = window.setTimeout(() => { imageNoteTimer.current = null; setImageNote(null) }, forMs)
  }
  // A new room or world: an older paste's note is not this room's (its answer is dropped as stale too).
  useEffect(() => { showImageNote(null) }, [imageEpoch]) // eslint-disable-line react-hooks/exhaustive-deps
  // Another room: what stands in the box was meant for the last one. A reconnect to the same room keeps it.
  const boxRoom = useRef(roomEpoch)
  useEffect(() => {
    if (boxRoom.current === roomEpoch) return
    boxRoom.current = roomEpoch
    setDraft('')
    showImageNote(null)
  }, [roomEpoch]) // eslint-disable-line react-hooks/exhaustive-deps
  // A line the room did not take comes back into the box, with the reason.
  useEffect(() => {
    if (!refused) return
    setDraft(typed => typed || refused.text)
    showImageNote(refused.line, 5000)
  }, [refused]) // eslint-disable-line react-hooks/exhaustive-deps
  /** 8B: a picture pasted into the box goes to the room re-encoded (collab-image-client.ts); text pastes as before. */
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    if (!useWorldChat.getState().canSendImages) return
    const file = Array.from(event.clipboardData?.files || []).find(item => item.type.startsWith('image/'))
    if (!file) return
    event.preventDefault()
    showImageNote('Sending the picture...')
    void sendWorldChatImage(file).then(result => {
      if (result.state === 'stale') return
      const refusal = result.state === 'refused' ? result.line : null
      useAudioManager.getState().play(refusal ? 'error' : 'buttonClick')
      showImageNote(refusal, refusal ? 5000 : 0)
    })
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const sent = sendWorldChatMessage(draft)
    if (sent) {
      setDraft('')
      useAudioManager.getState().play('buttonClick')
    } else {
      useAudioManager.getState().play('error')
    }
  }

  if (!visible) return null

  return (
    <>
      <div className="pointer-events-none fixed right-4 top-20 z-[calc(var(--z-hud)_+_15)] flex w-[min(360px,calc(100vw-2rem))] flex-col items-end gap-1 font-mono max-[700px]:left-[112px] max-[700px]:right-2 max-[700px]:top-[226px] max-[700px]:w-auto" style={rightOfDock}>
        {!person && <PrivateNotice />}
        {visibleMessages.map(message => {
          const own = message.sessionId === localSessionId
          const seat = roomSeats.find(p => p.sid === message.sessionId && !p.ghost && p.role)
          const badge = own && (collabRole === 'online' || visiting)
            ? seatLabel({ role: visiting ? 'visitor' : 'installed', host: onlineHost })
            : seat ? seatLabel(seat) : ''
          // The host may take away the pictures of someone who has left (one still here is removed with Kick).
          const departed = canRemoveImages && !own && !!message.image && !!message.sessionId && !roomSeats.some(seat => seat.sid === message.sessionId)
          return (
            <div
              key={message.id}
              className={`max-w-full rounded-md border px-2 py-1 text-[11px] leading-snug shadow-lg backdrop-blur-md ${own ? 'border-cyan-200/30 bg-cyan-950/70 text-cyan-50' : 'border-white/10 bg-black/70 text-white'}`}
            >
              <span className="font-black" style={{ color: message.color || '#67e8f9' }}>
                {own ? 'You' : (sanitizeChatDisplayName(resolveVisitorDisplayName(message.playerId || message.sessionId, { profileName: message.displayName }), 40) || 'Visitor')}
              </span>
              {badge && (seat && !own && !person ? (
                <button type="button" className="pointer-events-auto ml-2 underline underline-offset-2" data-ui-panel
                  onClick={() => selectPerson(seat.sid)}>{badge}</button>
              ) : <span className="ml-2 opacity-80">{badge}</span>)}
              <span className="ml-2 whitespace-pre-wrap break-words">{sanitizeChatDisplayText(message.text)}</span>
              {message.image && message.image.url.startsWith('blob:') ? (
                // Only a blob: URL this page made from the checked bytes (lib/world-chat.ts takes no other); not a link.
                <img
                  src={message.image.url}
                  width={message.image.w}
                  height={message.image.h}
                  alt=""
                  draggable={false}
                  className="mt-1 block h-auto max-h-[180px] w-auto max-w-full rounded"
                />
              ) : null}
              {departed ? (
                <button
                  type="button"
                  className="pointer-events-auto mt-1 rounded border border-white/20 bg-black/60 px-2 py-0.5 text-[10px] text-white/80 hover:bg-white/10"
                  onClick={() => removeWorldChatImagesOf(message.sessionId)}
                  data-world-chat-remove-images
                >
                  Remove their pictures
                </button>
              ) : null}
            </div>
          )
        })}
      </div>

      {talkTarget && !open && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-[calc(var(--z-hud)_+_25)] -translate-x-1/2 rounded-lg border border-amber-200/40 bg-black/80 px-4 py-2 font-mono text-[13px] text-amber-50 shadow-[0_0_24px_rgba(245,201,106,0.3)] backdrop-blur-md" data-talk-hint>
          <span className="mr-2 rounded border border-amber-200/60 px-1.5 py-0.5 text-[11px] font-black">{useKey}</span>
          talk to the {talkTarget.name}
        </div>
      )}

      {open && person ? (
        <>
          <style>{CHAT_CSS}</style>
          <RoomPersonCard key={roomEpoch + '-' + person} sid={person} style={touch
            ? ({ left: 8, right: 8, width: 'auto', bottom: keyboard.inset + 8, maxHeight: keyboard.visibleHeight ? Math.max(0, keyboard.visibleHeight - 16) : 'calc(100dvh - 16px)', '--chat-kb-max-h': keyboard.visibleHeight ? `${Math.max(0, keyboard.visibleHeight - 16)}px` : 'calc(100dvh - 16px)' } as CSSProperties)
            : { ...rightOfDock, maxHeight: 'calc(100dvh - 2rem)' }} />
        </>
      ) : open && remoteAgent ? (
        <>
          <style>{CHAT_CSS}</style>
          <RoomAgentCard key={roomEpoch + '-' + remoteAgent.id} agent={remoteAgent} style={touch
            ? ({ left: 8, right: 8, width: 'auto', bottom: keyboard.inset + 8, '--chat-kb-max-h': keyboard.visibleHeight ? `${Math.max(0, keyboard.visibleHeight - 16)}px` : 'calc(100dvh - 16px)' } as CSSProperties)
            : rightOfDock} />
        </>
      ) : open ? (
        <form
          data-ui-panel
          data-world-chat-form=""
          data-kit-style={kitLook}
          onSubmit={submit}
          className="fixed bottom-4 right-4 z-[calc(var(--z-hud)_+_40)] flex w-[min(420px,calc(100vw-2rem))] items-center gap-2 p-2 font-mono shadow-[0_0_40px_rgba(0,0,0,0.5)]"
          style={touch ? ({ left: 8, right: 8, width: 'auto', bottom: keyboard.inset + 8, '--chat-kb-max-h': keyboard.visibleHeight ? `${Math.max(0, keyboard.visibleHeight - 16)}px` : 'calc(100dvh - 16px)' } as CSSProperties) : rightOfDock}
        >
          <style>{CHAT_CSS}</style>
          <KitButton type="button" aria-label="Close chat" onClick={() => setOpen(false)} className="!min-w-0 shrink-0 !px-3">x</KitButton>
          {otherSeats.length > 0 ? (
            <button
              type="button"
              data-world-chat-people-btn=""
              aria-label={`People in this world (${otherSeats.length})`}
              aria-expanded={peopleOpen}
              onClick={() => setPeopleOpen(o => !o)}
              className="flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-md border border-current/20 bg-white/10 px-2 py-1 text-[11px] font-bold"
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${connected ? 'bg-emerald-300' : 'bg-red-300'}`} />
              <span>{otherSeats.length}</span>
            </button>
          ) : (
            <div className={`h-2 w-2 shrink-0 rounded-full ${connected ? 'bg-emerald-300' : 'bg-red-300'}`} />
          )}
          <input
            ref={inputRef}
            value={draft}
            maxLength={280}
            onChange={event => setDraft(event.target.value)}
            onPaste={onPaste}
            placeholder={closedLine ? 'You can read along' : connected ? (canSendImages ? 'Message this room (paste a picture)' : 'Message this world') : 'Connecting chat...'}
            disabled={!connected || closedLine !== null}
            enterKeyHint="send"
            className="disabled:opacity-45"
          />
          <KitButton type="submit" variant="primary" disabled={!connected || closedLine !== null || !draft.trim()} className="shrink-0">Send</KitButton>
          {peopleOpen && otherSeats.length > 0 ? (
            <div
              data-ui-panel
              data-world-chat-people-list=""
              data-kit-style={kitLook}
              role="region"
              aria-label="People in this world"
              className="absolute bottom-full left-0 mb-2 flex max-h-[min(44dvh,220px)] w-[min(280px,100%)] flex-col gap-1.5 overflow-y-auto p-2.5 text-xs"
            >
              <div className="flex items-center justify-between border-b border-current/15 pb-1 text-[10px] font-black uppercase tracking-[0.14em] opacity-80">
                <span>People</span>
                <button type="button" aria-label="Close people list" onClick={() => setPeopleOpen(false)} className="px-1.5 py-0.5 text-xs font-bold">✕</button>
              </div>
              {otherSeats.map(seat => {
                const name = sanitizeChatDisplayName(seat.name) || 'Player'
                const muted = threads.get(seat.sid)?.muted === true
                return (
                  <button
                    key={seat.sid}
                    type="button"
                    data-world-chat-person={seat.sid}
                    onClick={() => { setPeopleOpen(false); selectPerson(seat.sid) }}
                    className="flex min-h-[36px] w-full items-center gap-2 rounded-md border border-current/15 bg-current/[0.06] px-2 py-1 text-left transition hover:bg-current/[0.14]"
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: seat.color }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold"><bdi>{name}</bdi></span>
                      <span className="block truncate text-[10px] opacity-75">{seatLabel(seat)}{muted ? ' · Muted' : ''}</span>
                    </span>
                    <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider opacity-80">Open</span>
                  </button>
                )
              })}
            </div>
          ) : null}
          {talkNotice ? (
            <div className="absolute -top-7 left-2 right-2 truncate rounded bg-amber-950/90 px-2 py-1 text-[11px] text-amber-100" data-world-chat-talk-note="" role="status">{talkNotice}</div>
          ) : null}
          {imageNote ? (
            <div className={`absolute ${talkNotice ? '-top-14' : '-top-7'} left-2 right-2 truncate rounded bg-black/80 px-2 py-1 text-[11px] text-amber-50`} data-world-chat-image-note role="status">{imageNote}</div>
          ) : null}
        </form>
      ) : null}
    </>
  )
}

/** The Chat button of the always-on rail, right under Character: the same Forged plate as every rail button (Hipster, 14 Dec: Chat was a corner chip that
 *  covered Dash on a phone held sideways). It opens and closes the box that WorldChatOverlay draws. */
export function ChatRailButton() {
  const open = useWorldChat(state => state.open)
  const setOpen = useWorldChat(state => state.setOpen)
  return (
    <GameMenuButton
      type="button"
      label="Chat"
      accent="#6EE7B7"
      active={open}
      aria-label="Chat"
      data-oasis-tooltip="Chat"
      data-rail-button="chat"
      className="oasis-tooltip"
      onClick={() => setOpen(!open)}
    />
  )
}
