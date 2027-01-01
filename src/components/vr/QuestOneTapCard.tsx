'use client'

// ░▒▓ QUEST ONE-TAP ARRIVAL CARD — Direct single-tap VR entry for standalone Quest Browser ▓▒░
// Shown on standalone Quest Browser once WebXR support is confirmed: displays a lightweight
// "Preparing VR…" state while the lazy VR rig mounts and the world finishes loading, then swaps
// to a crisp one-tap "Drop straight into VR" card with a quiet "Stay in browser" option and the
// existing play-area warning. On trusted tap, calls vr.enter() synchronously with zero awaited
// work before navigator.xr.requestSession.

import type { ReactNode } from 'react'
import { KitButton, KitChip, KitPanel } from '@/components/ui-kit'
import { setGraphicsPref } from '@/lib/graphics-prefs'
import { vrNextPicture, vrPictureLabel, type VrPicture } from '@/lib/vr-perf'

export type QuestOneTapStage = 'hidden' | 'preparing' | 'ready'

export function resolveQuestOneTapStage(input: {
  isQuestBrowser: boolean
  vrActive: boolean
  vrAvailable: boolean
  enterBound: boolean
  worldReady: boolean
  dismissed: boolean
  enteredOnce: boolean
}): QuestOneTapStage {
  if (!input.isQuestBrowser || input.vrActive || input.dismissed || input.enteredOnce || !input.vrAvailable) {
    return 'hidden'
  }
  return input.enterBound && input.worldReady ? 'ready' : 'preparing'
}

export function QuestOneTapCard({
  stage,
  busy,
  message,
  vrSharpness,
  questLiteActive,
  icon,
  onEnter,
  onStay,
}: {
  stage: Exclude<QuestOneTapStage, 'hidden'>
  busy: boolean
  message: string
  vrSharpness: VrPicture | undefined
  questLiteActive: boolean
  icon: ReactNode
  onEnter: () => void
  onStay: () => void
}) {
  const ready = stage === 'ready'
  const warningText = message || 'Clear your play area, then enter VR.'

  return (
    <div
      data-oasis-vr-one-tap-card
      data-stage={stage}
      className="pointer-events-none fixed inset-0 z-[calc(var(--z-hud)_+_20)] flex items-center justify-center p-4"
    >
      <KitPanel
        title="Step into the Oasis"
        icon={<span className="inline-flex">{icon}</span>}
        onClose={onStay}
        className="pointer-events-auto w-[340px] max-w-full shadow-2xl"
      >
        <p className="kit-hint mb-3 text-xs leading-relaxed" role="status">
          {ready ? warningText : 'Preparing VR rig and floor…'}
        </p>

        <KitButton
          type="button"
          variant="primary"
          disabled={!ready || busy}
          data-oasis-vr-one-tap
          className="inline-flex w-full items-center justify-center gap-2 !py-3.5 !text-base font-semibold"
          onClick={() => {
            if (!ready || busy) return
            onEnter()
          }}
        >
          {icon}
          {busy ? 'Starting VR…' : ready ? 'Drop straight into VR' : 'Preparing VR…'}
        </KitButton>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <KitChip
            type="button"
            disabled={busy}
            data-oasis-vr-one-tap-picture
            onClick={() => setGraphicsPref('vrSharpness', vrNextPicture(vrSharpness))}
          >
            {questLiteActive ? 'Quest Lite · ' : ''}Picture: {vrPictureLabel(vrSharpness)}
          </KitChip>
          <button
            type="button"
            data-oasis-vr-stay
            onClick={onStay}
            className="cursor-pointer rounded px-2 py-1 text-xs text-white/65 underline-offset-2 transition-colors hover:text-white hover:underline"
          >
            Stay in browser
          </button>
        </div>
      </KitPanel>
    </div>
  )
}
