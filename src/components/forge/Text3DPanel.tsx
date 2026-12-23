// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// TEXT 3D PANEL ░▒▓█ Type. Style. Place. Words become matter. █▓▒░
// ─═̷─═̷─ॐ─═̷─═̷─ Extruded letters land in front of the camera ─═̷─═̷─ॐ─═̷─═̷─
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { KitButton, KitPanel, KitSlider, KitTextField } from '@/components/ui-kit'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { useFrameOnClose } from './useFrameOnClose'
import { wordsInView } from '@/lib/forge/words-in-view'

import { useInputManager, useUILayer } from '@/lib/input-manager'
import { useOasisStore } from '@/store/oasisStore'
import { useSpellWindow } from './use-spell-window'
import {
  TEXT3D_MAX_LENGTH,
  clampText3DInput,
  makeText3DId,
  type Text3DFontId,
  type Text3DObject,
} from '@/lib/forge/text-3d-object'
import { getCameraSnapshot } from '@/lib/camera-bridge'

const PANEL_WIDTH = 320
/** The one font Words uses (the owner's phone playtest, 14 Dec: no native font list). The one that ships with the page, so it works offline too. */
const WORDS_FONT_ID: Text3DFontId = 'helvetiker_regular'
/** The panel's width: 320 px, or the screen less its margins on a narrower one (the same number the drag clamp uses). */
const panelWidth = () => typeof window === 'undefined' ? PANEL_WIDTH : Math.min(PANEL_WIDTH, Math.max(0, window.innerWidth - 2 * PANEL_MARGIN))
const PANEL_MARGIN = 12
const PANEL_POSITION_KEY = 'oasis-text3d-panel-position'

interface PanelPosition { x: number; y: number }

function clampPanelPosition(position: PanelPosition): PanelPosition {
  if (typeof window === 'undefined') return position
  return {
    x: Math.max(PANEL_MARGIN, Math.min(window.innerWidth - panelWidth() - PANEL_MARGIN, position.x)),
    y: Math.max(PANEL_MARGIN, Math.min(window.innerHeight - 96, position.y)),
  }
}

function getInitialPanelPosition(): PanelPosition {
  if (typeof window === 'undefined') return { x: 0, y: 96 }
  try {
    const stored = JSON.parse(localStorage.getItem(PANEL_POSITION_KEY) || 'null') as PanelPosition | null
    if (stored && Number.isFinite(stored.x) && Number.isFinite(stored.y)) return clampPanelPosition(stored)
  } catch {}
  return clampPanelPosition({ x: 20, y: 96 })
}

export function Text3DPanel() {
  const isOpen = useOasisStore(s => s.text3dPanelOpen)
  const setOpen = useOasisStore(s => s.setText3dPanelOpen)
  const settings = useOasisStore(s => s.text3dSettings)
  const updateSettings = useOasisStore(s => s.updateText3dSettings)
  const addText3dObject = useOasisStore(s => s.addText3dObject)

  const [panelPosition, setPanelPosition] = useState<PanelPosition>(getInitialPanelPosition)
  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null)
  const bringPanelToFront = useOasisStore(s => s.bringPanelToFront)

  useUILayer('text3d-panel', isOpen)
  const frameOnClose = useFrameOnClose(isOpen, 'words')

  useEffect(() => {
    if (!isOpen) return
    const onResize = () => {
      setPanelPosition(current => {
        const clamped = clampPanelPosition(current)
        try { localStorage.setItem(PANEL_POSITION_KEY, JSON.stringify(clamped)) } catch {}
        return clamped
      })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [isOpen])

  const close = useCallback(() => setOpen(false), [setOpen])
  const panelZIndex = useSpellWindow('text3d-panel', 'panel', isOpen, close)

  const persistPanelPosition = useCallback((position: PanelPosition) => {
    try { localStorage.setItem(PANEL_POSITION_KEY, JSON.stringify(position)) } catch {}
  }, [])

  const beginPanelDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const panel = event.currentTarget.closest('[data-menu-portal="text3d-panel"]') as HTMLElement | null
    const rect = panel?.getBoundingClientRect()
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - (rect?.left ?? panelPosition.x),
      offsetY: event.clientY - (rect?.top ?? panelPosition.y),
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
    event.stopPropagation()
  }, [panelPosition.x, panelPosition.y])

  const dragPanel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    setPanelPosition(clampPanelPosition({ x: event.clientX - drag.offsetX, y: event.clientY - drag.offsetY }))
    event.preventDefault()
    event.stopPropagation()
  }, [])

  const endPanelDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch {}
    setPanelPosition(current => {
      const clamped = clampPanelPosition(current)
      persistPanelPosition(clamped)
      return clamped
    })
  }, [persistPanelPosition])

  const handlePlace = useCallback(() => {
    const text = clampText3DInput(settings.text || '').trim()
    if (!text) return
    const input = useInputManager.getState()
    const mode = input.inputState === 'ui-focused' ? input._previousCameraState : input.inputState
    const feet = mode === 'third-person' ? getPlayerAvatarPose()?.position : null
    const { position, rotation, floorLimited } = wordsInView(getCameraSnapshot(), feet ?? null)
    const object: Text3DObject = {
      id: makeText3DId(),
      type: 'text_3d',
      text,
      fontId: WORDS_FONT_ID,
      size: settings.size,
      depth: settings.depth,
      color: settings.color,
      toneBias: settings.toneBias,
      shininess: settings.shininess,
      position,
      rotation,
      createdAt: Date.now(),
    }
    frameOnClose(floorLimited ? position : null)
    addText3dObject(object)
    // Placed: the panel goes (Wizard's frameOnClose above then looks at the words), no second tap to get it out of the way.
    close()
  }, [settings, addText3dObject, frameOnClose, close])

  if (!isOpen || typeof document === 'undefined') return null

  // The Forged kit panel (the owner, 13 Dec: no more glass box with its own font). Dragged by its title row; the kit's
  // own plates, fields, sliders and a big Place button.
  const onlyHead = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    return Boolean(target.closest('.kit-panel-head')) && !target.closest('.kit-close')
  }
  return createPortal(
    <div
      data-ui-panel
      data-menu-portal="text3d-panel"
      className="fixed overflow-hidden"
      style={{ left: panelPosition.x, top: panelPosition.y, width: panelWidth(), zIndex: panelZIndex, maxHeight: `calc(100vh - ${panelPosition.y}px - 12px)`, overflowY: 'auto' }}
      onMouseDown={() => bringPanelToFront('text3d-panel')}
      onPointerDown={event => { if (onlyHead(event)) beginPanelDrag(event); event.stopPropagation() }}
      onPointerMove={dragPanel}
      onPointerUp={endPanelDrag}
      onPointerCancel={endPanelDrag}
      onClick={event => event.stopPropagation()}
    >
      <KitPanel title="Words in 3D" onClose={close}>
        {/* Only the title row is a drag handle: it moves and cannot be selected; the text box stays selectable. */}
        <style>{`[data-menu-portal="text3d-panel"] .kit-panel-head { cursor: move; user-select: none; -webkit-user-select: none; }`}</style>
        <div className="flex flex-col gap-2">
          <KitTextField
            multiline
            rows={2}
            value={settings.text}
            onChange={e => updateSettings({ text: clampText3DInput(e.target.value) })}
            maxLength={TEXT3D_MAX_LENGTH}
            placeholder="Type your manifestation"
          />
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            <KitSlider label="Size" value={settings.size} min={0.05} max={3} step={0.05} format={v => `${v.toFixed(2)}m`} onChange={v => updateSettings({ size: v })} />
            <KitSlider label="Depth" value={settings.depth} min={0.01} max={1} step={0.01} format={v => `${(v * 100).toFixed(0)}cm`} onChange={v => updateSettings({ depth: v })} />
            <KitSlider label="Shine" value={settings.shininess} min={0} max={1} step={0.05} format={v => `${(v * 100).toFixed(0)}%`} onChange={v => updateSettings({ shininess: v })} />
            <KitSlider
              label="Tone"
              value={settings.toneBias}
              min={-1}
              max={1}
              step={0.05}
              format={v => v < -0.05 ? `B${Math.round(Math.abs(v) * 100)}` : v > 0.05 ? `W${Math.round(v * 100)}` : 'pick'}
              onChange={v => updateSettings({ toneBias: v })}
            />
          </div>
          <KitTextField label="Colour" type="color" value={settings.color} onChange={e => updateSettings({ color: e.target.value })} style={{ height: 36, padding: 2, cursor: 'pointer' }} />
          <KitButton variant="primary" onClick={handlePlace} disabled={!settings.text.trim()} style={{ width: '100%', minHeight: 52, fontSize: 15, marginTop: 4 }}>
            Place
          </KitButton>
        </div>
      </KitPanel>
    </div>,
    document.body,
  )
}
