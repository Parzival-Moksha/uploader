'use client'

// ═══════════════════════════════════════════════════════════════════════════════
// LIGHTS PANEL — Standalone draggable/resizable world-lights editor
// ─═̷─ Replaces the "open WizCon" path for the Lights button in WorldMenu.
// Visitors (owner or FFA/sandbox) need lighting control without the full forge
// surface, so this panel lifts only the lights-section from WizardConsole.
// Chrome mimics TerrainBrushPanel; the inner controls reuse the same store
// actions WizCon does (addWorldLight / updateWorldLight / removeWorldLight) so
// scene mutations land identically. ─═̷─
// ═══════════════════════════════════════════════════════════════════════════════

import { useSpellWindow } from './use-spell-window'
import { useCallback, useContext, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'

import { useUILayer } from '@/lib/input-manager'
import { useOasisStore } from '@/store/oasisStore'
import { useAudioManager } from '@/lib/audio-manager'
import { LIGHT_INTENSITY_MAX, LIGHT_INTENSITY_STEP, type WorldLightType } from '@/lib/conjure/types'
import { AzimuthPicture, ElevationPicture, LIGHT_INFO, LightPicture, Swatch, WithTip } from './lights/LightsParts'
import { KitButton, KitCard, KitCloseButton, KitSlider, useKitStyle } from '@/components/ui-kit'
import { lightsSpellMax } from '@/lib/forge/light-scale'
import { SettingsContext } from '../scene-lib'

const PANEL_MIN_WIDTH = 280
const PANEL_MIN_HEIGHT = 360
// Two cards to a row (the owner, 1 Dec: each card half to two thirds as wide as before, bigger text).
const DEFAULT_PANEL_WIDTH = 520
const DEFAULT_PANEL_HEIGHT = 600
const PANEL_MARGIN = 12
const PANEL_POSITION_KEY = 'oasis-lights-panel-position'
const PANEL_SIZE_KEY = 'oasis-lights-panel-size-v2'

interface PanelPosition { x: number; y: number }
interface PanelSize { width: number; height: number }

function clampPanelPosition(position: PanelPosition, size: PanelSize): PanelPosition {
  if (typeof window === 'undefined') return position
  return {
    x: Math.max(PANEL_MARGIN, Math.min(window.innerWidth - size.width - PANEL_MARGIN, position.x)),
    y: Math.max(PANEL_MARGIN, Math.min(window.innerHeight - 96, position.y)),
  }
}

function clampPanelSize(size: PanelSize): PanelSize {
  if (typeof window === 'undefined') return size
  return {
    width: Math.max(PANEL_MIN_WIDTH, Math.min(window.innerWidth - 2 * PANEL_MARGIN, size.width)),
    height: Math.max(PANEL_MIN_HEIGHT, Math.min(window.innerHeight - 2 * PANEL_MARGIN, size.height)),
  }
}

function getInitialPanelPosition(size: PanelSize): PanelPosition {
  if (typeof window === 'undefined') return { x: 0, y: 96 }
  try {
    const stored = JSON.parse(localStorage.getItem(PANEL_POSITION_KEY) || 'null') as PanelPosition | null
    if (stored && Number.isFinite(stored.x) && Number.isFinite(stored.y)) {
      return clampPanelPosition(stored, size)
    }
  } catch {}
  return clampPanelPosition({
    x: Math.round((window.innerWidth - size.width) / 2),
    y: Math.round((window.innerHeight - size.height) / 2),
  }, size)
}

function getInitialPanelSize(): PanelSize {
  if (typeof window === 'undefined') return { width: DEFAULT_PANEL_WIDTH, height: DEFAULT_PANEL_HEIGHT }
  try {
    const stored = JSON.parse(localStorage.getItem(PANEL_SIZE_KEY) || 'null') as PanelSize | null
    if (stored && Number.isFinite(stored.width) && Number.isFinite(stored.height)) {
      return clampPanelSize(stored)
    }
  } catch {}
  return clampPanelSize({ width: DEFAULT_PANEL_WIDTH, height: DEFAULT_PANEL_HEIGHT })
}

const LIGHTS_THEME_CSS = `
[data-menu-portal="lights-panel"][data-kit-style="parchment"] [data-lights-add] .kit-tile {
  border: 1.5px solid rgba(107,68,35,0.52);
  border-radius: 4px;
  background: rgba(255,250,236,0.72);
  color: #241508;
  box-shadow: inset 0 1px 0 rgba(255,252,242,0.85), 0 2px 6px rgba(42,24,6,0.2);
}
[data-menu-portal="lights-panel"][data-kit-style="parchment"] [data-lights-add] .kit-tile:hover {
  border-color: #4c2b0d;
  background: rgba(255,250,236,0.94);
}
[data-menu-portal="lights-panel"][data-kit-style="parchment"] [data-lights-add] .kit-tile span {
  color: #241508;
  opacity: 0.92;
}
[data-menu-portal="lights-panel"][data-kit-style="glass"] [data-lights-add] .kit-tile {
  border: 1px solid rgba(210,236,255,0.28);
  border-radius: 10px;
  background: rgba(12,22,38,0.52);
  color: #f8fcff;
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.22), 0 6px 16px rgba(0,0,0,0.34);
}
[data-menu-portal="lights-panel"][data-kit-style="glass"] [data-lights-add] .kit-tile:hover {
  border-color: rgba(143,211,255,0.72);
  background: rgba(24,52,86,0.62);
}
[data-menu-portal="lights-panel"][data-kit-style="terminal"] [data-lights-add] .kit-tile {
  border: 1px solid rgba(34,197,94,0.58);
  border-radius: 0;
  background: #07140c;
  color: #b8f8c8;
}
`

const PARCHMENT_LIGHT_COLOR: Record<string, string> = {
  directional: '#7c2d12',
  ambient: '#3b2410',
  hemisphere: '#1e3a8a',
  spot: '#713f12',
  point: '#9a3412',
  environment: '#0f5132',
}

interface LightsPanelProps {
  isOpen: boolean
  onClose: () => void
}

export function LightsPanel({ isOpen, onClose }: LightsPanelProps) {
  const worldLights = useOasisStore(s => s.worldLights)
  // Environment tops out by the sky in use (lib/forge/light-scale.ts).
  const skyId = useOasisStore(s => s.worldSkyBackground)
  const addWorldLight = useOasisStore(s => s.addWorldLight)
  const updateWorldLight = useOasisStore(s => s.updateWorldLight)
  const removeWorldLight = useOasisStore(s => s.removeWorldLight)
  const bringPanelToFront = useOasisStore(s => s.bringPanelToFront)
  // Registered as open while it shows, so opening it puts it in front of an agent panel that was open first (the
  // owner, 1 Dec, three times: Lights opened behind the panel he was voice typing in). A click still raises it.
  const panelZIndex = useSpellWindow('lights-panel', 'panel', isOpen, onClose)
  const kit = useKitStyle()

  const [panelSize, setPanelSize] = useState<PanelSize>(getInitialPanelSize)
  const [panelPosition, setPanelPosition] = useState<PanelPosition>(() => getInitialPanelPosition(getInitialPanelSize()))

  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null)
  const resizeRef = useRef<{ pointerId: number; startX: number; startY: number; startWidth: number; startHeight: number } | null>(null)

  useUILayer('lights-panel', isOpen)

  const persistPanelPosition = useCallback((position: PanelPosition) => {
    try { localStorage.setItem(PANEL_POSITION_KEY, JSON.stringify(position)) } catch {}
  }, [])
  const persistPanelSize = useCallback((size: PanelSize) => {
    try { localStorage.setItem(PANEL_SIZE_KEY, JSON.stringify(size)) } catch {}
  }, [])

  // Play audio on open/close transitions.
  const prevOpenRef = useRef(isOpen)
  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      useAudioManager.getState().play('panelOpen')
    } else if (!isOpen && prevOpenRef.current) {
      useAudioManager.getState().play('panelClose')
    }
    prevOpenRef.current = isOpen
  }, [isOpen])

  const close = useCallback(() => onClose(), [onClose])

  // ── Drag (title bar)
  const beginPanelDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const panel = event.currentTarget.closest('[data-menu-portal="lights-panel"]') as HTMLElement | null
    const rect = panel?.getBoundingClientRect()
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - (rect?.left ?? panelPosition.x),
      offsetY: event.clientY - (rect?.top ?? panelPosition.y),
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    bringPanelToFront('lights-panel')
    event.preventDefault()
    event.stopPropagation()
  }, [bringPanelToFront, panelPosition.x, panelPosition.y])

  const dragPanel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    setPanelPosition(clampPanelPosition({ x: event.clientX - drag.offsetX, y: event.clientY - drag.offsetY }, panelSize))
    event.preventDefault()
    event.stopPropagation()
  }, [panelSize])

  const endPanelDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch {}
    setPanelPosition(current => {
      const clamped = clampPanelPosition(current, panelSize)
      persistPanelPosition(clamped)
      return clamped
    })
    event.preventDefault()
    event.stopPropagation()
  }, [panelSize, persistPanelPosition])

  // ── Resize (bottom-right handle)
  const beginPanelResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    resizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: panelSize.width,
      startHeight: panelSize.height,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    bringPanelToFront('lights-panel')
    event.preventDefault()
    event.stopPropagation()
  }, [bringPanelToFront, panelSize.height, panelSize.width])

  const resizePanel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current
    if (!r || r.pointerId !== event.pointerId) return
    const next = clampPanelSize({
      width: r.startWidth + (event.clientX - r.startX),
      height: r.startHeight + (event.clientY - r.startY),
    })
    setPanelSize(next)
    event.preventDefault()
    event.stopPropagation()
  }, [])

  const endPanelResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current
    if (!r || r.pointerId !== event.pointerId) return
    resizeRef.current = null
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch {}
    setPanelSize(current => {
      const clamped = clampPanelSize(current)
      persistPanelSize(clamped)
      return clamped
    })
    setPanelPosition(current => clampPanelPosition(current, panelSize))
    event.preventDefault()
    event.stopPropagation()
  }, [panelSize, persistPanelSize])

  // ── Window resize: keep panel on-screen
  useEffect(() => {
    if (!isOpen) return
    const onResize = () => {
      setPanelSize(current => {
        const clampedSize = clampPanelSize(current)
        persistPanelSize(clampedSize)
        setPanelPosition(currentPos => {
          const clampedPos = clampPanelPosition(currentPos, clampedSize)
          persistPanelPosition(clampedPos)
          return clampedPos
        })
        return clampedSize
      })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [isOpen, persistPanelPosition, persistPanelSize])

  if (!isOpen || typeof document === 'undefined') return null

  const phone = typeof window !== 'undefined' && window.innerWidth <= 700
  const windowBox = () => (document.querySelector('[data-menu-portal="lights-panel"]') as HTMLElement | null)?.getBoundingClientRect() ?? null
  const onMap = worldLights
  const addable: WorldLightType[] = ['directional', 'ambient', 'hemisphere', 'spot', 'point', ...(worldLights.some(l => l.type === 'environment') ? [] : ['environment' as WorldLightType])]
  const aim = (azimuthDeg: number, elevationDeg: number, r: number) => {
    const a = azimuthDeg * Math.PI / 180, el = elevationDeg * Math.PI / 180
    return [r * Math.cos(el) * Math.sin(a), r * Math.sin(el), r * Math.cos(el) * Math.cos(a)] as [number, number, number]
  }

  // Desktop: a draggable window (the title bar) with a resize corner. Phone: a strip right of the rail, short enough
  // that the big buttons at the bottom stay free (the owner, 1 Dec).
  const frameStyle: React.CSSProperties = phone
    ? { position: 'fixed', top: 8, left: 116, right: 8, maxHeight: 'calc(100vh - 420px)', minHeight: 260, zIndex: panelZIndex }
    : { position: 'fixed', left: panelPosition.x, top: panelPosition.y, width: panelSize.width, height: panelSize.height, zIndex: panelZIndex }

  return createPortal(
    <div
      data-ui-panel
      data-menu-portal="lights-panel"
      data-kit-style={kit}
      className="kit-panel flex flex-col overflow-hidden"
      style={frameStyle}
      onMouseDown={() => bringPanelToFront('lights-panel')}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
    >
      <style>{LIGHTS_THEME_CSS}</style>
      {/* Title bar: drags the window on a desktop. */}
      <div
        className={`kit-panel-head select-none ${phone ? '' : 'cursor-move'}`}
        onPointerDown={phone ? undefined : beginPanelDrag}
        onPointerMove={phone ? undefined : dragPanel}
        onPointerUp={phone ? undefined : endPanelDrag}
        onPointerCancel={phone ? undefined : endPanelDrag}
      >
        <div className="kit-panel-title">Lights</div>
        <span className="mr-2 text-[11px] opacity-70">{worldLights.length} on the map</span>
        <KitCloseButton onClick={close} title="Close lights" />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 max-[700px]:p-2">
        {/* On the map: every light in this world, one card each, two to a row on a desktop. */}
        <div className="kit-label mb-1.5">On the map</div>
        {onMap.length === 0 && <div className="kit-hint mb-3">No lights yet: add one below.</div>}
        <div className={`mb-4 grid gap-2 ${phone ? 'grid-cols-1' : 'grid-cols-2'}`} data-lights-on-map>
          {onMap.map(light => {
            const info = LIGHT_INFO[light.type]
            const max = lightsSpellMax(light.type, skyId, LIGHT_INTENSITY_MAX[light.type])
            const step = light.type === 'environment' ? 0.05 : LIGHT_INTENSITY_STEP[light.type]
            const pos = light.position || [30, 40, 20]
            const dist = Math.hypot(pos[0], pos[1], pos[2]) || 50
            const sunElev = Math.asin(Math.min(1, Math.max(-1, pos[1] / dist))) * 180 / Math.PI
            const sunAzim = ((Math.atan2(pos[0], pos[2]) * 180 / Math.PI) + 360) % 360
            const tgt = light.target || [0, -1, 0]
            const tLen = Math.hypot(tgt[0], tgt[1], tgt[2]) || 1
            const spotElev = Math.asin(Math.min(1, Math.max(-1, tgt[1] / tLen))) * 180 / Math.PI
            const spotAzim = ((Math.atan2(tgt[0], tgt[2]) * 180 / Math.PI) + 360) % 360
            return (
              <KitCard key={light.id} className="!p-2.5" data-light-card={light.type}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <WithTip type={light.type} beside={windowBox} className="flex min-w-0 items-center gap-2">
                    <LightPicture type={light.type} size={30} />
                    <span className="truncate text-[14px] font-bold" style={{ color: kit === 'parchment' ? (PARCHMENT_LIGHT_COLOR[light.type] ?? '#241508') : info?.color }}>{info?.name ?? light.type}</span>
                  </WithTip>
                  <KitButton variant="danger" onClick={() => removeWorldLight(light.id)} className="!px-2 !py-1 !text-[10.5px] font-black tracking-[0.12em]" data-light-remove>REMOVE</KitButton>
                </div>
                <div className="flex items-start gap-3">
                  {light.type !== 'environment' && (
                    <div className="flex shrink-0 gap-2">
                      <Swatch value={light.color} onChange={color => updateWorldLight(light.id, { color })} label={light.type === 'hemisphere' ? 'Sky' : 'Colour'} />
                      {light.type === 'hemisphere' && <Swatch value={light.groundColor || '#3a5f0b'} onChange={groundColor => updateWorldLight(light.id, { groundColor })} label="Ground" />}
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5 text-[12.5px]">
                    <KitSlider label="Brightness" value={light.intensity} min={0} max={max} step={step} onChange={v => updateWorldLight(light.id, { intensity: v })} format={v => v.toFixed(1)} />
                    {light.type === 'spot' && (
                      <KitSlider label="Cone" value={Math.round(light.angle ?? 45)} min={5} max={90} onChange={v => updateWorldLight(light.id, { angle: v })} format={v => `${v}°`} />
                    )}
                    {(light.type === 'directional' || light.type === 'spot') && (
                      <>
                        <KitSlider label={<span className="inline-flex items-center gap-1"><AzimuthPicture /> Azimuth</span>}
                          value={Math.round(light.type === 'spot' ? spotAzim : sunAzim)} min={0} max={360}
                          onChange={v => light.type === 'spot'
                            ? updateWorldLight(light.id, { target: aim(v, Math.round(spotElev), 1) })
                            : updateWorldLight(light.id, { position: aim(v, Math.round(sunElev), 50) })}
                          format={v => `${v}°`} />
                        <KitSlider label={<span className="inline-flex items-center gap-1"><ElevationPicture /> Elevation</span>}
                          value={Math.round(light.type === 'spot' ? spotElev : sunElev)} min={light.type === 'spot' ? -90 : 5} max={90}
                          onChange={v => light.type === 'spot'
                            ? updateWorldLight(light.id, { target: aim(Math.round(spotAzim), v, 1) })
                            : updateWorldLight(light.id, { position: aim(Math.round(sunAzim), v, 50) })}
                          format={v => `${v}°`} />
                      </>
                    )}
                  </div>
                </div>
              </KitCard>
            )
          })}
        </div>

        {/* You can add: the light types as tiles, each with its own picture. */}
        <div className="kit-label mb-1.5">You can add</div>
        <div className="grid grid-cols-3 gap-2" data-lights-add>
          {addable.map(type => (
            <WithTip key={type} type={type}>
              <button type="button" onClick={() => addWorldLight(type)} data-kit-style={kit}
                className="kit-tile flex w-full flex-col items-center gap-1 px-2.5 pb-4 pt-3 text-center" data-light-add={type}>
                <LightPicture type={type} size={phone ? 30 : 38} />
                <span className="text-[13px] font-bold max-[700px]:text-[12px]">{LIGHT_INFO[type]?.name}</span>
                <span className="line-clamp-2 px-1 text-[10.5px] leading-tight opacity-65 max-[700px]:hidden">{LIGHT_INFO[type]?.tagline}</span>
              </button>
            </WithTip>
          ))}
        </div>
      </div>

      {!phone && (
        <div
          className="absolute bottom-0 right-0 flex h-4 w-4 cursor-nwse-resize items-end justify-end opacity-50 hover:opacity-90"
          onPointerDown={beginPanelResize}
          onPointerMove={resizePanel}
          onPointerUp={endPanelResize}
          onPointerCancel={endPanelResize}
          aria-label="Resize lights panel"
          title="Drag to resize"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <path d="M0 10 L10 0 M3 10 L10 3 M6 10 L10 6" stroke="currentColor" strokeWidth="1" fill="none" />
          </svg>
        </div>
      )}
    </div>,
    document.body,
  )
}
