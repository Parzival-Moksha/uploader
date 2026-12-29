'use client'

// Listens for somebody who tries to turn the view with the left mouse button, and tells them how it goes, as a passing
// notice. The rules and the reasons: lib/first-quests/controls-hint.ts. Draws nothing itself; a phone drags to look.

import { useEffect } from 'react'
import { showNotice } from './GlobalNotice'
import { controlCode, keyShort } from '@/lib/controls/keybindings'
import { lookHintDue, lookHintText, readControlsKnown, triedToLook, writeControlsKnown, type ControlsKnown } from '@/lib/first-quests/controls-hint'
import { firstQuestionOwed } from '@/lib/first-quests/state'
import { beamHolding } from '@/lib/forge/ultrahand-bridge'
import { isFreeMouseTurning } from '@/lib/free-mouse-turn'
import { useInputManager } from '@/lib/input-manager'
import { clearToast, getNotices } from '@/lib/notices'
import { useOasisStore } from '@/store/oasisStore'

export function ControlsHint({ hosted }: { hosted: boolean }) {
  useEffect(() => {
    // On an install, whoever has set up their menus knows the Oasis (as SpellsNudge has it).
    try { if (!hosted && window.localStorage.getItem('oasis-menu-look')) return } catch { /* private mode: go on */ }
    let known = readControlsKnown()
    let shown: string | null = null
    const learn = (change: Partial<ControlsKnown>) => { known = { ...known, ...change }; writeControlsKnown(known) }

    let press: { id: number; x: number; at: number } | null = null
    const onDown = (event: PointerEvent) => {
      const input = useInputManager.getState()
      const free = event.pointerType === 'mouse' && event.button === 0 && (event.target as Element | null)?.tagName === 'CANVAS' &&
        input.inputState === 'third-person' && input.freeMouse && !beamHolding() && !useOasisStore.getState().selectedObjectId
      press = free ? { id: event.pointerId, x: event.clientX, at: performance.now() } : null
    }
    const onMove = () => {
      if (known.turned || !isFreeMouseTurning()) return
      learn({ turned: true })
      const toast = getNotices().toast
      if (toast && toast.message === shown) clearToast(toast.id)
    }
    const onUp = (event: PointerEvent) => {
      const from = press
      if (!from || event.pointerId !== from.id || event.button !== 0) return
      press = null
      if (!triedToLook({ dx: event.clientX - from.x, ms: performance.now() - from.at }) || !lookHintDue(known) || firstQuestionOwed()) return
      const code = controlCode('run')
      shown = lookHintText(code ? keyShort(code) : null)
      learn({ told: known.told + 1 })
      showNotice(shown, 'info', { hint: true })
    }
    const letGo = () => { press = null }

    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('blur', letGo)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('blur', letGo)
    }
  }, [hosted])
  return null
}
