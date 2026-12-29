'use client'

import { useLayer } from '@/lib/ui-kit/layers'
import { useEffect, useRef, useState } from 'react'

import { useAudioManager } from '@/lib/audio-manager'
import { useUILayer } from '@/lib/input-manager'
import { useOasisCapabilities } from '@/lib/oasis-mode-client'

import { KitPanel } from '@/components/ui-kit'
import { useIsMobileOasis } from './MobileOasisControls'
import { PlacementPalette, type PaletteTab } from './PlacementPalette'

const PLACE_MENU_TABS = new Set<PaletteTab>(['catalog', 'portal', 'spatial', 'conjured', 'crafted', 'media'])

export function PlaceMenu({
  initialOpen = false,
  initialTab: initTab = 'catalog',
}: {
  initialOpen?: boolean
  initialTab?: PaletteTab
} = {}) {
  const [isOpen, setIsOpen] = useState(initialOpen)
  const [initialTab, setInitialTab] = useState<PaletteTab>(PLACE_MENU_TABS.has(initTab) ? initTab : 'catalog')
  const menuRef = useRef<HTMLDivElement>(null)
  const { canUseFullWizard } = useOasisCapabilities()
  const isMobile = useIsMobileOasis()
  useUILayer('place-menu', isOpen)
  // In the window order while open: opened after an agent panel, it is in front of it (the owner, 1 Dec: 'the place
  // window is behind the agent panel where I'm voice typing'); it was pinned to the bottom of the panel layer.
  const zIndex = useLayer('place-menu', 'panel', isOpen, () => setIsOpen(false))

  const playClick = () => useAudioManager.getState().play('buttonClick')

  useEffect(() => {
    const openMenu = (event: Event) => {
      const tab = (event as CustomEvent<{ tab?: PaletteTab }>).detail?.tab
      if (tab && PLACE_MENU_TABS.has(tab)) setInitialTab(tab)
      else setInitialTab('catalog')
      setIsOpen(true)
    }
    window.addEventListener('oasis:open-place-menu', openMenu)
    return () => window.removeEventListener('oasis:open-place-menu', openMenu)
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return
      setIsOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  return (
    <>
      {isOpen && (
        <div
          ref={menuRef}
          data-ui-panel
          data-place-menu-panel
          style={{ zIndex }}
          className="fixed left-1/2 top-4 flex max-h-[min(82vh,760px)] w-[min(94vw,980px)] -translate-x-1/2 max-[700px]:left-2 max-[700px]:right-2 max-[700px]:top-[58px] max-[700px]:max-h-[calc(100vh-70px)] max-[700px]:w-auto max-[700px]:translate-x-0"
          onMouseDown={event => event.stopPropagation()}
        >
          <KitPanel
            title="Object Gallery"
            onClose={() => {
              playClick()
              setIsOpen(false)
            }}
            className="min-w-0 flex-1"
            style={{ maxHeight: '100%' }}
          >
            <div className="mb-2 text-[11px] opacity-70">Pick an object, press Place in world, then {isMobile ? 'aim and tap Place' : 'click the ground'}.</div>
            <PlacementPalette
              showConjured={canUseFullWizard}
              columns={isMobile ? 2 : 4}
              initialTab={initialTab}
              onPlace={() => {
                playClick()
                setIsOpen(false)
              }}
            />
          </KitPanel>
        </div>
      )}
    </>
  )
}
