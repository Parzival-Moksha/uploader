'use client'

// ░▒▓ EMOTE & DANCE BUTTON ▓▒░
// Quick-access button + Forged tray for working shipped CC0 dances & emotes.
// - Mobile (`variant="mobile"`): mounted inside `MobileOasisControls` right above Jump/Dash
//   so it flows cleanly with the thumb stack on portrait & landscape phones.
// - Desktop (`variant="desktop"`): mounted beside the bottom SpellDock / vitals strip
//   (clear of both SpellDock and the 320px combat vitals panel on desktop viewports).

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useInputManager, useUILayer } from '@/lib/input-manager'
import { useLayer } from '@/lib/ui-kit/layers'
import { useAudioManager } from '@/lib/audio-manager'
import { pressIsDismissOnly, swallowDismissPress } from '@/lib/spell-dock'
import { getPlayerAnimationState, subscribePlayerAnimationState } from '@/lib/player-avatar-runtime'
import { EMOTE_CLIP_IDS, EMOTE_PRESETS, type EmotePreset } from '@/lib/forge/emote-presets'
import { PREVIEW_ANIMATION_EVENT } from './AnimationBrowser'

const EMOTE_TRAY_STYLES = `
[data-emote-tray] {
  border: 3px solid transparent;
  border-image: url(/ui/rail/plate-gold.png) 46 / 14px / 2px stretch;
  background: linear-gradient(180deg, rgba(14,15,20,0.96), rgba(8,9,13,0.98));
  box-shadow: 0 10px 28px rgba(0,0,0,0.68);
}
[data-emote-btn] {
  transition: filter 120ms ease-out, transform 120ms ease-out;
}
[data-emote-btn]:hover {
  filter: brightness(1.16) drop-shadow(0 0 6px rgba(245,201,106,0.45));
}
[data-emote-btn]:active {
  transform: scale(0.96);
}
@media (prefers-reduced-motion: reduce) {
  [data-emote-btn] { transition: none !important; }
  [data-emote-btn]:active { transform: none !important; }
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
      role="dialog"
      aria-label="Emotes and Dances"
      className={
        variant === 'mobile'
          ? 'pointer-events-auto fixed bottom-[calc(152px+var(--oasis-dock-h,0px))] right-4 z-[calc(var(--z-hud)_+_65)] w-[min(272px,calc(100vw-24px))] max-h-[min(60vh,340px)] overflow-y-auto p-2.5 text-amber-50 select-none [@media(max-height:480px)_and_(orientation:landscape)]:bottom-3 [@media(max-height:480px)_and_(orientation:landscape)]:right-[168px] [@media(max-height:480px)_and_(orientation:landscape)]:w-[min(272px,calc(100vw-312px))] [@media(max-height:480px)_and_(orientation:landscape)]:max-h-[calc(100vh-140px)] [@media(max-height:480px)_and_(orientation:portrait)]:right-2 [@media(max-height:480px)_and_(orientation:portrait)]:w-[min(272px,calc(100vw-128px))]'
          : 'pointer-events-auto absolute bottom-full left-1/2 z-30 mb-2.5 w-[280px] -translate-x-1/2 p-2.5 text-amber-50'
      }
      onPointerDown={e => e.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-amber-200/20 pb-1.5">
        <span className="text-[11px] font-black uppercase tracking-[0.12em] text-amber-200">
          Dance &amp; Emotes
        </span>
        {activeId ? (
          <button
            type="button"
            data-emote-stop=""
            onClick={stop}
            className="rounded border border-rose-300/60 bg-rose-950/85 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-rose-100 hover:bg-rose-900/90"
          >
            ■ Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={close}
            aria-label="Close emotes"
            className="rounded px-1.5 py-0.5 text-[11px] font-bold text-amber-200/70 hover:text-amber-100"
          >
            ×
          </button>
        )}
      </div>

      <div className="space-y-2">
        <div>
          <div className="mb-1 text-[9px] font-bold uppercase tracking-[0.14em] text-amber-300/75">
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
                  className={`rounded-md border px-2 py-1.5 text-left text-[11px] font-bold transition-colors ${
                    isActive
                      ? 'border-amber-300 bg-amber-500/25 text-amber-100 shadow-[0_0_10px_rgba(245,201,106,0.35)]'
                      : 'border-amber-200/25 bg-white/5 text-amber-50/90 hover:border-amber-300/60 hover:bg-amber-400/15'
                  }`}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <div className="mb-1 text-[9px] font-bold uppercase tracking-[0.14em] text-amber-300/75">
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
                  className={`rounded-md border px-2 py-1.5 text-left text-[11px] font-bold transition-colors ${
                    isActive
                      ? 'border-amber-300 bg-amber-500/25 text-amber-100 shadow-[0_0_10px_rgba(245,201,106,0.35)]'
                      : 'border-amber-200/25 bg-white/5 text-amber-50/90 hover:border-amber-300/60 hover:bg-amber-400/15'
                  }`}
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

  if (variant === 'mobile') {
    const mobileTray = tray && typeof document !== 'undefined' ? createPortal(tray, document.body) : null
    return (
      <div ref={rootRef} data-emote-control="mobile" className="pointer-events-none relative flex items-center gap-1.5">
        <style>{EMOTE_TRAY_STYLES}</style>
        {mobileTray}
        {activeId && !open ? (
          <button
            type="button"
            data-emote-stop=""
            aria-label="Stop emote"
            onClick={stop}
            className="mab pointer-events-auto h-11 touch-none px-3"
            data-mab="red"
          >
            ■ Stop
          </button>
        ) : null}
        <button
          type="button"
          data-emote-trigger=""
          aria-expanded={open}
          aria-label="Dance and emotes"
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
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      data-emote-control="desktop"
      data-ui-panel="emote-menu"
      className={`pointer-events-none fixed bottom-4 left-[calc(50%+176px)] ${open ? 'z-[calc(var(--z-hud)_+_12)]' : 'z-[calc(var(--z-hud)_+_6)]'} hidden select-none min-[701px]:flex items-center gap-1.5 [@media(pointer:coarse)]:hidden`}
    >
      <style>{EMOTE_TRAY_STYLES}</style>
      {tray}
      <button
        type="button"
        data-emote-btn=""
        data-emote-trigger=""
        aria-expanded={open}
        aria-label="Dance and emotes (X for random dance)"
        title="Dance & Emotes (X for random dance)"
        onClick={() => {
          useAudioManager.getState().play('buttonClick')
          setOpen(prev => !prev)
        }}
        className="pointer-events-auto flex h-[44px] items-center gap-1.5 rounded-xl px-3 text-[11px] font-black uppercase tracking-[0.08em] text-amber-100"
        style={{
          background: 'linear-gradient(180deg, #2a2016, #0e0a06)',
          boxShadow: open || activeId
            ? '0 0 0 2px #f5c96a, 0 0 14px rgba(245,201,106,0.55)'
            : '0 0 0 2px #5a3d16, 0 0 0 3px #e0b765, 0 5px 14px rgba(0,0,0,0.65)',
        }}
      >
        <SparkleIcon className="h-4 w-4 text-amber-200" />
        <span>Emote</span>
      </button>
      {activeId && !open ? (
        <button
          type="button"
          data-emote-stop=""
          aria-label="Stop animation"
          title="Stop animation"
          onClick={stop}
          className="pointer-events-auto h-[44px] rounded-xl border border-rose-300/60 bg-rose-950/90 px-2.5 text-[11px] font-black uppercase tracking-wider text-rose-100 shadow-lg hover:bg-rose-900"
        >
          ■ Stop
        </button>
      ) : null}
    </div>
  )
}
