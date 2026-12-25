'use client'

// ░▒▓ SPELL TAB HOST — Single lightweight listener that lazy-loads each SpellTab on first cast ▓▒░
// Replaces 10 eager SpellTab mounts in Scene.tsx (7 distinct tab modules + bodies + SpellTabFrame).
// Preserves the exact `oasis:open-spelltab` / `oasis:close-spelltabs` contract, cancels opens if
// `oasis:close-spelltabs` arrives while loading, and retries cleanly after chunk-load failures.

import { useCallback, useEffect, useState } from 'react'
import { createLazyPanel } from '../lazy-panels'

const CraftSpellTab = createLazyPanel(() => import('./CraftSpellTab').then((m) => m.CraftSpellTab), { label: 'Text to 3D' })
const GeneratePicSpellTab = createLazyPanel(() => import('./GeneratePicSpellTab').then((m) => m.GeneratePicSpellTab), { label: 'Text to Pic' })
const GenerateMusicSpellTab = createLazyPanel(() => import('./GenerateMusicSpellTab').then((m) => m.GenerateMusicSpellTab), { label: 'Text to Music' })
const GenerateVideoSpellTab = createLazyPanel(() => import('./GenerateVideoSpellTab').then((m) => m.GenerateVideoSpellTab), { label: 'Text to Video' })
const PortalCraftSpellTab = createLazyPanel(() => import('./PortalCraftSpellTab').then((m) => m.PortalCraftSpellTab), { label: 'Portal Craft' })
const MediaSpellTab = createLazyPanel(() => import('./MediaSpellTab').then((m) => m.MediaSpellTab), { label: 'Media upload' })
const ConjureSpellTab = createLazyPanel(() => import('./ConjureSpellTab').then((m) => m.ConjureSpellTab), { label: '3D Conjure' })

export const SPELL_TAB_IDS = [
  'text-to-3d',
  'text-to-pic',
  'text-to-music',
  'text-to-video',
  'portal-create',
  'own-audio-upload',
  'own-video-upload',
  'own-image-upload',
  'meshy-object',
  'pic-to-3d',
] as const

export type SpellTabId = (typeof SPELL_TAB_IDS)[number]

const SPELL_TAB_ID_SET = new Set<string>(SPELL_TAB_IDS)

export function isSpellTabId(value: unknown): value is SpellTabId {
  return typeof value === 'string' && SPELL_TAB_ID_SET.has(value)
}

export function SpellTabHost() {
  const [activeSpell, setActiveSpell] = useState<SpellTabId | null>(null)
  const [mounted, setMounted] = useState<SpellTabId[]>([])

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ spellId?: unknown }>).detail
      const spellId = detail?.spellId
      if (!isSpellTabId(spellId)) {
        if (typeof spellId === 'string') setActiveSpell(null)
        return
      }
      setActiveSpell(spellId)
      setMounted((prev) => (prev.includes(spellId) ? prev : [...prev, spellId]))
    }
    const onClose = () => setActiveSpell(null)
    window.addEventListener('oasis:open-spelltab', onOpen as EventListener)
    window.addEventListener('oasis:close-spelltabs', onClose as EventListener)
    return () => {
      window.removeEventListener('oasis:open-spelltab', onOpen as EventListener)
      window.removeEventListener('oasis:close-spelltabs', onClose as EventListener)
    }
  }, [])

  const handleLoadError = useCallback((spellId: SpellTabId) => {
    setMounted((prev) => prev.filter((id) => id !== spellId))
    setActiveSpell((cur) => (cur === spellId ? null : cur))
  }, [])

  if (mounted.length === 0) return null

  return (
    <>
      {mounted.map((spellId) => {
        const initialOpen = activeSpell === spellId
        const onLazyError = () => handleLoadError(spellId)
        switch (spellId) {
          case 'text-to-3d':
            return <CraftSpellTab key={spellId} initialOpen={initialOpen} onLazyError={onLazyError} />
          case 'text-to-pic':
            return <GeneratePicSpellTab key={spellId} initialOpen={initialOpen} onLazyError={onLazyError} />
          case 'text-to-music':
            return <GenerateMusicSpellTab key={spellId} initialOpen={initialOpen} onLazyError={onLazyError} />
          case 'text-to-video':
            return <GenerateVideoSpellTab key={spellId} initialOpen={initialOpen} onLazyError={onLazyError} />
          case 'portal-create':
            return <PortalCraftSpellTab key={spellId} initialOpen={initialOpen} onLazyError={onLazyError} />
          case 'own-audio-upload':
          case 'own-video-upload':
          case 'own-image-upload':
            return <MediaSpellTab key={spellId} spellId={spellId} initialOpen={initialOpen} onLazyError={onLazyError} />
          case 'meshy-object':
          case 'pic-to-3d':
            return <ConjureSpellTab key={spellId} spellId={spellId} initialOpen={initialOpen} onLazyError={onLazyError} />
        }
      })}
    </>
  )
}
