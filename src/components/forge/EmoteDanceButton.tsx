'use client'

// ░▒▓ EMOTE & DANCE BUTTON ▓▒░
// Quick-access button + Forged tray for working shipped CC0 dances & emotes.
// - Mobile (`variant="mobile"`): mounted inside `MobileOasisControls` right above Jump/Dash
//   so it flows cleanly with the thumb stack on portrait & landscape phones.
// - Desktop (`variant="desktop"`): mounted beside the bottom SpellDock / vitals strip
//   (clear of both SpellDock and the 320px combat vitals panel on desktop viewports).

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useKitStyle } from '@/components/ui-kit'
import { ACTION_BUTTON_CSS } from './action-button-css'
import { useInputManager, useUILayer } from '@/lib/input-manager'
import { useRailMenuExclusion } from '@/hooks/useRailMenuExclusion'
import { useLayer } from '@/lib/ui-kit/layers'
import { useAudioManager } from '@/lib/audio-manager'
import { pressIsDismissOnly, swallowDismissPress } from '@/lib/spell-dock'
import { getPlayerAnimationState, subscribePlayerAnimationState } from '@/lib/player-avatar-runtime'
import { EMOTE_CLIP_IDS, EMOTE_PRESETS, type EmotePreset } from '@/lib/forge/emote-presets'
import { PREVIEW_ANIMATION_EVENT } from './AnimationBrowser'

const EMOTE_TRAY_STYLES = `
[data-emote-tray] {
  border-radius: 12px;
  border: 1px solid rgba(255,255,255,0.18);
  background: #121621;
  color: #eef1f5;
  box-shadow: 0 12px 32px rgba(0,0,0,0.68);
}
[data-emote-tray][data-kit-style="forged"] {
  border: 3px solid transparent;
  border-radius: 4px;
  border-image: url(/ui/rail/plate-gold.png) 46 / 14px / 2px stretch;
  background: linear-gradient(180deg, rgba(14,15,20,0.97), rgba(8,9,13,0.99));
  color: #fff6e0;
}
[data-emote-tray][data-kit-style="parchment"] {
  border: 2px solid #6e4a22;
  border-radius: 6px;
  background: #f5e6c4;
  color: #2d1b07;
  box-shadow: 0 12px 28px rgba(42,24,6,0.55);
}
[data-emote-tray][data-kit-style="rune"] {
  border: 1.5px solid #b89358;
  border-radius: 6px;
  background: #1b130b;
  color: #f0d199;
  box-shadow: inset 0 0 0 1px rgba(214,178,116,0.2), 0 12px 30px rgba(0,0,0,0.75);
}
[data-emote-tray] .emote-item {
  border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
  background: color-mix(in srgb, currentColor 6%, transparent);
  color: inherit;
}
[data-emote-tray] .emote-item:hover {
  border-color: color-mix(in srgb, currentColor 50%, transparent);
  background: color-mix(in srgb, currentColor 14%, transparent);
}
[data-emote-tray] .emote-item[aria-pressed="true"] {
  border-color: #f5c96a;
  background: rgba(245,201,106,0.22);
  box-shadow: 0 0 10px rgba(245,201,106,0.3);
}
[data-emote-tray][data-kit-style="parchment"] .emote-item[aria-pressed="true"] {
  border-color: #4a2d0c;
  background: linear-gradient(180deg, #7a4c1d 0%, #5c3611 100%);
  color: #fbecc8;
  box-shadow: none;
}
[data-emote-control="desktop"] .mab:hover {
  filter: brightness(1.16) drop-shadow(0 0 6px rgba(245,201,106,0.45));
}
`

function activeEmoteIdFromState(animState: string): string | null {
  if (!animState.startsWith('custom:')) return null
  const id = animState.slice('custom:'.length)
  return EMOTE_CLIP_IDS.has(id) ? id : null
}

function triggerEmote(preset: EmotePreset | null): void {
  if (typeof window === 'undefined') return
  if (!preset) {
    window.dispatchEvent(new CustomEvent(PREVIEW_ANIMATION_EVENT, { detail: { animId: null } }))
    return
  }
  window.dispatchEvent(new CustomEvent(PREVIEW_ANIMATION_EVENT, {
    detail: {
      animId: preset.id,
      faceCamera: false,
      music: Boolean(preset.music),
      rootMotion: Boolean(preset.rootMotion),
      oneShot: Boolean(preset.oneShot),
    },
  }))
}

function SparkleIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </svg>
  )
}

export function EmoteDanceButton({ variant }: { variant: 'mobile' | 'desktop' }) {
  const kitLook = useKitStyle()
  const [open, setOpen] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(() => activeEmoteIdFromState(getPlayerAnimationState()))
  const rootRef = useRef<HTMLDivElement>(null)
  const trayRef = useRef<HTMLDivElement>(null)

  const inputState = useInputManager(s => s.inputState)
  const previousCameraState = useInputManager(s => s._previousCameraState)

  const close = useCallback(() => setOpen(false), [])

  // Keep open tray alive while our own UI layer owns focus; close immediately if the player enters paint/placement/noclip/agent-focus.
  useEffect(() => {
    if (!open) return
    if (inputState !== 'third-person' && !(inputState === 'ui-focused' && previousCameraState === 'third-person')) {
      setOpen(false)
    }
  }, [open, inputState, previousCameraState])

  useUILayer('emote-menu', open)
  useRailMenuExclusion('emote', open, close)
  useLayer('emote-menu', 'hud', open, close)

  useEffect(() => {
    setActiveId(activeEmoteIdFromState(getPlayerAnimationState()))
    return subscribePlayerAnimationState(state => {
      setActiveId(activeEmoteIdFromState(state))
    })
  }, [])

  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Node) {
        if (rootRef.current?.contains(event.target)) return
        if (trayRef.current?.contains(event.target)) return
      }
      if (pressIsDismissOnly(event.target, event.button)) swallowDismissPress(event)
      close()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [open, close])

  const visible = inputState === 'third-person' || (open && inputState === 'ui-focused' && previousCameraState === 'third-person')
  if (!visible) return null

  const dances = EMOTE_PRESETS.filter(p => p.group === 'dance')
  const emotes = EMOTE_PRESETS.filter(p => p.group === 'emote')

  const pick = (preset: EmotePreset) => {
    useAudioManager.getState().play('buttonClick')
    if (activeId === preset.id && !preset.oneShot) {
      triggerEmote(null)
    } else {
      triggerEmote(preset)
    }
    close()
  }

  const stop = () => {
    useAudioManager.getState().play('buttonClick')
    triggerEmote(null)
    close()
  }

  const tray = open ? (
    <div
      ref={trayRef}
      data-emote-tray=""
      data-kit-style={kitLook}
      role="dialog"
      aria-label="Emotes and Dances"
      className={
        variant === 'mobile'
          ? 'pointer-events-auto fixed bottom-[calc(204px+var(--oasis-dock-h,0px))] right-4 z-[calc(var(--z-hud)_+_65)] flex w-[min(272px,calc(100vw-24px))] max-h-[min(calc(100dvh-224px-var(--oasis-dock-h,0px)),460px)] flex-col overflow-hidden p-2.5 select-none [@media(max-height:480px)_and_(orientation:landscape)]:bottom-[calc(82px+var(--oasis-dock-h,0px))] [@media(max-height:480px)_and_(orientation:landscape)]:right-[124px] [@media(max-height:480px)_and_(orientation:landscape)]:w-[min(288px,calc(100vw-280px))] [@media(max-height:480px)_and_(orientation:landscape)]:max-h-[calc(100dvh-146px)] [@media(max-height:480px)_and_(orientation:landscape)]:p-2 [@media(max-height:480px)_and_(orientation:portrait)]:bottom-[calc(152px+var(--oasis-dock-h,0px))] [@media(max-height:480px)_and_(orientation:portrait)]:right-2 [@media(max-height:480px)_and_(orientation:portrait)]:w-[min(272px,calc(100vw-128px))] [@media(max-height:480px)_and_(orientation:portrait)]:max-h-[calc(100dvh-168px)]'
          : 'pointer-events-auto absolute bottom-full left-1/2 z-30 mb-2.5 flex w-[280px] -translate-x-1/2 flex-col overflow-hidden p-2.5'
      }
      onPointerDown={e => e.stopPropagation()}
    >
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2 border-b border-[color-mix(in_srgb,currentColor_20%,transparent)] pb-1.5">
        <span className="text-[11px] font-black uppercase tracking-[0.12em]">
          Dance &amp; Emotes
        </span>
        {activeId ? (
          <button
            type="button"
            data-emote-stop=""
            onClick={stop}
            className="rounded border border-rose-300/60 bg-rose-950/90 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-rose-100 hover:bg-rose-900"
          >
            ■ Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={close}
            aria-label="Close emotes"
            className="rounded px-1.5 py-0.5 text-[11px] font-bold opacity-75 hover:opacity-100"
          >
            ×
          </button>
        )}
      </div>

      <div data-emote-scroll="" className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-0.5 pb-0.5">
        <div>
          <div className="mb-1 text-[9px] font-bold uppercase tracking-[0.14em] opacity-70">
            Dances
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {dances.map(preset => {
              const isActive = activeId === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-emote-item={preset.id}
                  aria-pressed={isActive}
                  onClick={() => pick(preset)}
                  className="emote-item rounded-md px-2 py-1.5 text-left text-[11px] font-bold transition-colors"
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <div className="mb-1 text-[9px] font-bold uppercase tracking-[0.14em] opacity-70">
            Emotes &amp; Idles
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {emotes.map(preset => {
              const isActive = activeId === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-emote-item={preset.id}
                  aria-pressed={isActive}
                  onClick={() => pick(preset)}
                  className="emote-item rounded-md px-2 py-1.5 text-left text-[11px] font-bold transition-colors"
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  ) : null

  // A phone mounts the plate styles with its other controls. Desktop has no thumb stack.
  const mobile = variant === 'mobile'
  const trigger = (
    <button
      type="button"
      data-emote-trigger=""
      aria-expanded={open}
      aria-label={mobile ? 'Dance and emotes' : 'Dance and emotes (X for random dance)'}
      title={mobile ? undefined : 'Dance & Emotes (X for random dance)'}
      onClick={() => {
        useAudioManager.getState().play('buttonClick')
        setOpen(prev => !prev)
      }}
      className="mab pointer-events-auto h-11 min-w-[88px] gap-1.5 touch-none px-3"
      data-mab={open || activeId ? 'gold' : 'violet'}
    >
      <SparkleIcon className="h-3.5 w-3.5" />
      <span>Emote</span>
    </button>
  )
  const stopButton = activeId && !open ? (
    <button
      type="button"
      data-emote-stop=""
      aria-label={mobile ? 'Stop emote' : 'Stop animation'}
      title={mobile ? undefined : 'Stop animation'}
      onClick={stop}
      className="mab pointer-events-auto h-11 touch-none px-3"
      data-mab="red"
    >
      ■ Stop
    </button>
  ) : null

  return (
    <div
      ref={rootRef}
      data-kit-style={kitLook}
      data-emote-control={variant}
      data-ui-panel={mobile ? undefined : 'emote-menu'}
      className={mobile
        ? 'pointer-events-none relative flex items-center gap-1.5'
        : `pointer-events-none fixed bottom-4 left-[calc(50%+176px)] ${open ? 'z-[calc(var(--z-hud)_+_12)]' : 'z-[calc(var(--z-hud)_+_6)]'} hidden select-none min-[701px]:flex items-center gap-1.5 [@media(pointer:coarse)]:hidden`}
    >
      {!mobile && <style>{ACTION_BUTTON_CSS}</style>}
      <style>{EMOTE_TRAY_STYLES}</style>
      {mobile && tray && typeof document !== 'undefined' ? createPortal(tray, document.body) : tray}
      {mobile && stopButton}
      {trigger}
      {!mobile && stopButton}
    </div>
  )
}
