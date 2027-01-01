'use client'

// ░▒▓ CHARACTER MENU HOST — Lightweight closed-state shell for CharacterMenu ▓▒░
// Keeps the K / Escape keyboard shortcut, layer registration, rail-menu exclusion,
// and profile cache warm without pulling CharacterMenu (AvatarGallery, BodyShowcase,
// SkillMapBoard, HostedAcademyPanel, KeychainPanel, AcademySheet) into the boot chunk.

import { useEffect } from 'react'
import { matchesControl } from '@/lib/controls/keybindings'
import { persistCachedJson } from '@/lib/cached-json'
import { useInputManager, useUILayer } from '@/lib/input-manager'
import { usePhoneFullPanel } from '@/lib/phone-panel-lock'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { topmostLayer, useLayer } from '@/lib/ui-kit/layers'
import { characterKeyAction } from '@/lib/village/character-menu'
import { closeHostedSkillSheet, isHostedSkillSheetOpen } from '@/lib/village/hosted-academy-sheet'
import { useRailMenuExclusion } from '@/hooks/useRailMenuExclusion'
import { useOasisStore } from '@/store/oasisStore'
import { createLazyPanel } from '../forge/lazy-panels'
import { closeAcademyReader, getAcademyState, useAcademyEnabled } from './academy-store'
import {
  CHARACTER_MENU_LAYER,
  closeCharacter,
  getCharacterState,
  openCharacter,
  useCharacterState,
} from './character-store'
import { refreshKeychainIfOlder } from './keychain-store'
import { isTypingTarget } from './village-actions'

const PROFILE_URL = '/api/profile'
persistCachedJson(PROFILE_URL)

const CharacterMenuContent = createLazyPanel(
  () => import('./CharacterMenu').then((m) => m.CharacterMenuContent),
  { label: 'Character menu' },
)

function railMenuOnTop(): boolean {
  const top = topmostLayer()
  return Boolean(top && ['spellbook', 'settings', 'world-menu'].includes(top.id))
}

export function CharacterMenuHost() {
  const { open } = useCharacterState()
  const academyEnabled = useAcademyEnabled()
  const hosted = useIsHostedOasis()
  const academy = academyEnabled && !hosted
  const focusedAgentId = useOasisStore((s) => s.agentEngine.focusedAgentId)

  const worldReady = useOasisStore(s => s._worldReady)
  useEffect(() => {
    if (!worldReady) return
    const warm = () => {
      // Share the lazy loader with K, including its retry after an idle failure.
      void CharacterMenuContent.preload().catch(() => {})
      if (!hosted) void refreshKeychainIfOlder()
    }
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(warm, { timeout: 1500 })
      return () => window.cancelIdleCallback(idle)
    }
    const timer = window.setTimeout(warm, 1500)
    return () => window.clearTimeout(timer)
  }, [worldReady, hosted])

  useUILayer(CHARACTER_MENU_LAYER, open)
  usePhoneFullPanel(open, 'character-menu')
  useRailMenuExclusion('character', open, closeCharacter)
  useLayer('character-menu', 'place', open, () => {
    if (isHostedSkillSheetOpen()) closeHostedSkillSheet()
    else {
      const reader = getAcademyState()
      if (reader.reader && reader.readerMap) closeAcademyReader()
      else closeCharacter()
    }
  })

  useEffect(() => {
    if (open) useInputManager.getState().releasePointerLock()
  }, [open])

  useEffect(() => {
    if (focusedAgentId) closeCharacter()
  }, [focusedAgentId])

  useEffect(() => useInputManager.subscribe((state, prev) => {
    if (prev._uiLayerStack.includes(CHARACTER_MENU_LAYER) && !state._uiLayerStack.includes(CHARACTER_MENU_LAYER)) {
      closeCharacter()
    }
  }), [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!matchesControl(event.code, 'character') && event.code !== 'Escape') return
      const character = getCharacterState()
      const reader = getAcademyState()
      const readerOpen = Boolean(reader.reader && reader.readerMap) || isHostedSkillSheetOpen()
      const action = characterKeyAction({
        code: event.code,
        ctrl: event.ctrlKey,
        meta: event.metaKey,
        alt: event.altKey,
        repeat: event.repeat,
        typing: isTypingTarget(event.target),
        open: character.open,
        tab: character.tab,
        readerOpen,
        agentOpen: Boolean(useOasisStore.getState().agentEngine.focusedAgentId),
        worldKeysFree: useInputManager.getState().can().enterFocuses || railMenuOnTop(),
      })
      if (!action && event.code === 'Escape' && character.open && readerOpen && !isTypingTarget(event.target)) {
        if (isHostedSkillSheetOpen()) closeHostedSkillSheet()
        else closeAcademyReader()
        event.preventDefault()
        event.stopImmediatePropagation()
        return
      }
      if (!action) return
      if (action !== 'close' && !academy) return
      if (action === 'open') openCharacter()
      else closeCharacter()
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [academy])

  return open ? <CharacterMenuContent onLazyError={closeCharacter} /> : null
}
