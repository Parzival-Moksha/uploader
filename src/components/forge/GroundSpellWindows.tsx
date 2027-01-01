'use client'
// ░▒▓ GROUND TEXTURE and GROUND ELEVATION — two spells, two windows ▓▒░
// The owner, 1 Dec: the terrain brush "is basically two spells in one... it's either or". The spellbook already had
// the two spells; they opened one window with a Texture / Elevation switch. Now each opens its own window and there is
// no shared switch. Layout by Hipster (kit look, tool cards first); the logic is Wizard's (GroundPlane's PaintOverlay
// paints, fills and raises; the store holds the choices).
//
// GROUND TEXTURE: the two tools as two cards (PAINTBRUSH paints here; FULL PAINT is the bucket: one click on the ground
// fills it all, the melt rolling out from the click), the gallery open by default with square thumbnails (each box the
// texture's own shape: "boxes taller than the picture look cheap"), the brush sizes, Erase (phones have no right
// click), the texture scale and Clear.
// GROUND ELEVATION: RAISE / LOWER as two cards, Range and Strength.

import { useEffect, useMemo, useState } from 'react'
import { useOasisStore } from '@/store/oasisStore'
import { GROUND_PRESETS, getTextureUrls, type GroundPreset } from '@/lib/forge/ground-textures'
import { groundPresetIdWithScale } from '@/lib/forge/painted-ground'
import { GROUND_PANEL, usePhoneFullPanel } from '@/lib/phone-panel-lock'
import { SpellTabFrame, type SpellTabFrameProps } from './spelltabs/SpellTabFrame'
import { KitChip, KitButton, KitSlider, KitToggle, useKitStyle } from '../ui-kit'

function PhoneGroundFrame({ spellId, title, onClose, children }: Pick<SpellTabFrameProps, 'spellId' | 'title' | 'onClose' | 'children'>) {
  const kit = useKitStyle()
  const [minimized, minimize] = useState(false)
  usePhoneFullPanel(!minimized, GROUND_PANEL)

  return (
    <div data-ui-panel data-menu-portal={`spelltab-${spellId}`} data-kit-style={kit} data-compact
      className="kit-panel" data-ground-phone={minimized ? 'mini' : 'open'}
      onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
      {minimized ? (
        <KitChip aria-label={`Restore ${title}`} onClick={() => minimize(false)}>
          <ToolPicture id={spellId === 'ground-texture' ? 'paintbrush' : 'raise'} size={18} />
          {spellId === 'ground-texture' ? 'Texture' : 'Elevation'}
        </KitChip>
      ) : (
        <>
          <div className="flex items-center gap-1">
            <div className="kit-panel-title">{title}</div>
            <KitChip aria-label={`Minimize ${title}`} onClick={() => minimize(true)}>−</KitChip>
            <KitChip aria-label={`Close ${title}`} onClick={onClose}>×</KitChip>
          </div>
          {children}
        </>
      )}
    </div>
  )
}

const PHONE_PX = 700

function useIsPhone(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.innerWidth <= PHONE_PX)
  useEffect(() => {
    const onResize = () => setPhone(window.innerWidth <= PHONE_PX)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return phone
}

/** About 20% wider than the old 320 px brush panel's content, on the right (Hipster: about 580). */
const groundLayout = () => ({ x: Math.max(12, window.innerWidth - 600), y: 90, width: 580, height: Math.min(700, window.innerHeight - 120) })

function presetPicture(preset: GroundPreset): string | null {
  return preset.customTextureUrl || (preset.assetName ? getTextureUrls(preset.assetName).diffuse : null)
}

/** The tools' own drawn pictures (Hipster, in place of emoji). */
function ToolPicture({ id, size }: { id: string; size: number }) {
  const p = { width: size, height: size, viewBox: '0 0 32 32', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  switch (id) {
    case 'paintbrush': return <svg {...p}><path d="M22 4 L28 10 L15 23 L9 17 Z" /><path d="M9 17 C5 17 4 21 4 24 C4 26 3 27 2 28 C7 28 13 27 15 23" fill="currentColor" stroke="none" opacity="0.9" /></svg>
    case 'fullpaint': return <svg {...p}><path d="M6 13 L16 3 L27 14 L17 24 Z" /><path d="M6 13 L17 24" /><path d="M27 17 C27 17 30 21 30 23 A3 3 0 0 1 24 23 C24 21 27 17 27 17 Z" fill="currentColor" stroke="none" /><path d="M3 29 H22" opacity="0.6" /></svg>
    case 'raise': return <svg {...p}><path d="M2 27 C8 27 10 15 16 15 C22 15 24 27 30 27" /><path d="M16 11 V3 M12 7 L16 3 L20 7" /></svg>
    case 'lower': return <svg {...p}><path d="M2 15 C8 15 10 27 16 27 C22 27 24 15 30 15" /><path d="M16 3 V11 M12 7 L16 11 L20 7" /></svg>
    default: return null
  }
}

/** A brush size as a small grid of squares: 1, 3 or 5 tiles a side. */
function BrushGrid({ n }: { n: number }) {
  const cell = 18 / 5
  const start = (18 - n * cell) / 2
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
      {Array.from({ length: n * n }, (_, i) => <rect key={i} x={start + (i % n) * cell + 0.4} y={start + Math.floor(i / n) * cell + 0.4} width={cell - 0.8} height={cell - 0.8} rx="0.5" fill="currentColor" />)}
    </svg>
  )
}

/** High-contrast parchment ink pairs for ground tool cards (bright neon accents wash out on tan parchment). */
export const PARCHMENT_GROUND_TOOL_COLORS: Record<string, { border: string; chosenBg: string; chosenInk: string; idleBorder: string; idleBg: string; idleInk: string }> = {
  raise: { border: '#15803d', chosenBg: 'rgba(21, 128, 61, 0.22)', chosenInk: '#052e16', idleBorder: 'rgba(21, 128, 61, 0.72)', idleBg: 'rgba(21, 128, 61, 0.06)', idleInk: '#0f4c24' },
  lower: { border: '#b45309', chosenBg: 'rgba(180, 83, 9, 0.22)', chosenInk: '#451a03', idleBorder: 'rgba(180, 83, 9, 0.72)', idleBg: 'rgba(180, 83, 9, 0.06)', idleInk: '#6b250b' },
  paintbrush: { border: '#0e7490', chosenBg: 'rgba(14, 116, 144, 0.22)', chosenInk: '#083344', idleBorder: 'rgba(14, 116, 144, 0.72)', idleBg: 'rgba(14, 116, 144, 0.06)', idleInk: '#0c4a5e' },
  fullpaint: { border: '#a16207', chosenBg: 'rgba(161, 98, 7, 0.22)', chosenInk: '#422006', idleBorder: 'rgba(161, 98, 7, 0.72)', idleBg: 'rgba(161, 98, 7, 0.06)', idleInk: '#5c310a' },
}

/** One of the two big tool cards: the chosen one filled with its colour, the other outlined, so they never look alike. */
function ToolCard({ id, label, color, chosen, onPick, compact }: { id: string; label: string; icon?: string; color: string; chosen: boolean; onPick: () => void; compact: boolean }) {
  const kit = useKitStyle()
  const parchment = kit === 'parchment' ? (PARCHMENT_GROUND_TOOL_COLORS[id] ?? { border: '#6e4a22', chosenBg: 'rgba(110, 74, 34, 0.2)', chosenInk: '#241608', idleBorder: 'rgba(110, 74, 34, 0.65)', idleBg: 'rgba(110, 74, 34, 0.05)', idleInk: '#4a3216' }) : null
  const style = parchment
    ? (chosen
      ? { borderColor: parchment.border, background: parchment.chosenBg, color: parchment.chosenInk, boxShadow: `0 0 0 1px ${parchment.border}55` }
      : { borderColor: parchment.idleBorder, background: parchment.idleBg, color: parchment.idleInk })
    : (chosen
      ? { borderColor: color, background: `${color}33`, color: '#fff', boxShadow: `0 0 18px ${color}55` }
      : { borderColor: `${color}88`, background: 'transparent', color })
  return (
    <button
      type="button"
      data-ground-tool={id}
      aria-pressed={chosen}
      onClick={onPick}
      className={`flex flex-1 flex-col items-center justify-center rounded-lg border-2 font-black uppercase tracking-[0.14em] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${compact ? 'gap-0.5 py-1.5 text-[11px]' : 'gap-1 py-3 text-[13px]'}`}
      style={style}
    >
      <ToolPicture id={id} size={compact ? 22 : 34} />
      <span>{label}</span>
    </button>
  )
}

/** Paints the base ground with the chosen texture at the active scale (used by Full paint button and swatch tap). */
export function applyFullGroundTexture(presetId: string | null | undefined, scale: number): boolean {
  if (!presetId || presetId === 'none') return false
  useOasisStore.getState().setGroundPreset(groundPresetIdWithScale(presetId, scale))
  return true
}

export function GroundTextureWindow() {
  const open = useOasisStore(s => s.terrainBrushPanelOpen && s.terrainBrushMode === 'texture')
  const setOpen = useOasisStore(s => s.setTerrainBrushPanelOpen)
  const groundTool = useOasisStore(s => s.groundTool)
  const setGroundTool = useOasisStore(s => s.setGroundTool)
  const groundErase = useOasisStore(s => s.groundErase)
  const setGroundErase = useOasisStore(s => s.setGroundErase)
  const paintMode = useOasisStore(s => s.paintMode)
  const paintBrushPresetId = useOasisStore(s => s.paintBrushPresetId)
  const paintBrushSize = useOasisStore(s => s.paintBrushSize)
  const setPaintBrushSize = useOasisStore(s => s.setPaintBrushSize)
  const paintBrushStretch = useOasisStore(s => s.paintBrushStretch)
  const setPaintBrushStretch = useOasisStore(s => s.setPaintBrushStretch)
  const enterPaintMode = useOasisStore(s => s.enterPaintMode)
  const groundTiles = useOasisStore(s => s.groundTiles)
  const clearAllGroundTiles = useOasisStore(s => s.clearAllGroundTiles)
  const undoCount = useOasisStore(s => s.undoStack.length)
  const undo = useOasisStore(s => s.undo)
  const customGroundPresets = useOasisStore(s => s.customGroundPresets)
  const phone = useIsPhone()

  const presets = useMemo(() => [...GROUND_PRESETS, ...customGroundPresets].filter(p => p.id !== 'none'), [customGroundPresets])
  const chosen = paintMode ? presets.find(p => p.id === paintBrushPresetId) : undefined
  const painted = Object.keys(groundTiles).length
  const hint = !chosen
    ? (groundTool === 'fullpaint' ? 'Choose a texture to paint the whole ground.' : 'Choose a texture first.')
    : groundTool === 'fullpaint'
      ? 'Paints the whole ground with your chosen texture.'
      : groundErase ? 'Click or drag on the ground to erase painted tiles.' : 'Click or drag on the ground to paint. Right-click erases.'

  const handlePickFullPaint = () => {
    setGroundTool('fullpaint')
    applyFullGroundTexture(chosen?.id, paintBrushStretch)
  }

  const handlePickTexture = (presetId: string) => {
    enterPaintMode(presetId)
    if (groundTool === 'fullpaint') {
      applyFullGroundTexture(presetId, paintBrushStretch)
    }
  }

  const swatches = presets.map(preset => {
    const picture = presetPicture(preset)
    const selected = chosen?.id === preset.id
    return (
      <button
        key={preset.id}
        type="button"
        title={preset.name}
        aria-label={preset.name}
        data-ground-texture={preset.id}
        aria-pressed={selected}
        onClick={() => handlePickTexture(preset.id)}
        className={`relative aspect-square overflow-hidden rounded-md border-2 transition hover:scale-[1.04] ${selected ? 'border-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.55)]' : 'border-white/10 hover:border-white/30'}`}
        style={{ backgroundColor: preset.color, backgroundImage: picture ? `url(${picture})` : undefined, backgroundSize: 'cover', backgroundPosition: 'center' }}
      >
        {!picture && <span className="text-xl">{preset.icon}</span>}
        {selected && <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-300 text-[11px] font-black text-black">✓</span>}
      </button>
    )
  })

  return (
    <SpellTabFrame isOpen={open} title="Ground texture" spellId="ground-texture" accentColor="#34d399" onClose={() => setOpen(false)} layoutKey="ground-texture-v1" defaultLayout={groundLayout}
      renderPhone={props => (
        <PhoneGroundFrame {...props}>
          <div className="grid gap-1" data-ground-window="texture">
            <div className="flex gap-1">
              <KitChip className="!flex-1" data-ground-tool="paintbrush" pressed={groundTool === 'paintbrush'} onClick={() => setGroundTool('paintbrush')}>
                <ToolPicture id="paintbrush" size={16} /> Brush
              </KitChip>
              <KitChip className="!flex-1" data-ground-tool="fullpaint" pressed={groundTool === 'fullpaint'} onClick={handlePickFullPaint}>
                <ToolPicture id="fullpaint" size={16} /> Full paint
              </KitChip>
              <KitChip data-ground-undo disabled={!undoCount} onClick={undo}>Undo</KitChip>
              <KitChip data-ground-clear tone="danger" aria-label="Clear painted ground" disabled={!painted} onClick={clearAllGroundTiles}>Clear</KitChip>
            </div>
            <div data-ground-gallery className="flex min-w-0 gap-1 overflow-x-auto overscroll-contain touch-pan-x">
              {swatches}
            </div>
            {groundTool === 'paintbrush' && (
              <div className="grid grid-cols-[auto_1fr_1fr_1fr_1.5fr] items-center gap-1">
                <span>Size</span>
                {[1, 3, 5].map(size => (
                  <KitChip key={size} pressed={paintBrushSize === size} data-ground-brush-size={size} onClick={() => setPaintBrushSize(size)}>
                    {size}×{size}
                  </KitChip>
                ))}
                <KitChip data-ground-erase={groundErase ? '1' : '0'} pressed={groundErase} onClick={() => setGroundErase(!groundErase)}>Erase</KitChip>
              </div>
            )}
            <div className="grid grid-cols-[auto_repeat(4,1fr)] items-center gap-1" data-ground-scale={paintBrushStretch}>
              <span>Scale</span>
              {[1, 2, 4, 8].map(scale => (
                <KitChip key={scale} pressed={paintBrushStretch === scale} onClick={() => setPaintBrushStretch(scale)}>{scale}×</KitChip>
              ))}
            </div>
          </div>
        </PhoneGroundFrame>
      )}
    >
      <div className="space-y-3" data-ground-window="texture">
        <div className="flex gap-2">
          <ToolCard id="paintbrush" label="Paintbrush" icon="🖌️" color="#22d3ee" chosen={groundTool === 'paintbrush'} onPick={() => setGroundTool('paintbrush')} compact={phone} />
          <ToolCard id="fullpaint" label="Full paint" icon="🪣" color="#fbbf24" chosen={groundTool === 'fullpaint'} onPick={handlePickFullPaint} compact={phone} />
        </div>

        <div data-ground-gallery className="overflow-y-auto pr-1" style={{ maxHeight: phone ? '28dvh' : 'min(40vh, 300px)' }}>
          <div className={`grid gap-2 ${phone ? 'grid-cols-3' : 'grid-cols-4'}`}>
            {swatches}
          </div>
        </div>

        {groundTool === 'paintbrush' && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="kit-label !mb-0">Brush</span>
            {[1, 3, 5].map(size => (
              <KitButton key={size} variant={paintBrushSize === size ? 'primary' : 'plain'} data-ground-brush-size={size} aria-pressed={paintBrushSize === size} onClick={() => setPaintBrushSize(size)} className="!inline-flex min-w-[72px] items-center gap-1.5 !py-2.5 !text-[14px] max-[700px]:min-w-[58px] max-[700px]:!py-1.5">
                <BrushGrid n={size} />{size}×{size}
              </KitButton>
            ))}
            <div className="ml-auto">
              <KitToggle checked={groundErase} onChange={setGroundErase} label="Erase" data-ground-erase={groundErase ? '1' : '0'} />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2" data-ground-scale={paintBrushStretch}>
          <span className="kit-label !mb-0" title="How many metres one picture of the texture covers, for both tools">Texture scale</span>
          {[1, 2, 4, 8].map(scale => (
            <KitButton key={scale} variant={paintBrushStretch === scale ? 'primary' : 'plain'} aria-pressed={paintBrushStretch === scale} onClick={() => setPaintBrushStretch(scale)} className="min-w-[48px] !text-[13px]">
              {scale}×
            </KitButton>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2">
          {(!phone || !chosen) && <span className="kit-hint !text-[12.5px]">{hint}</span>}
          <div className="ml-auto flex items-center gap-2">
            {undoCount > 0 && (
              <KitButton variant="plain" data-ground-undo onClick={undo} className="text-[12px]" title="Undo (Ctrl+Z)">
                Undo
              </KitButton>
            )}
            {painted > 0 && (
              <KitButton variant="danger" data-ground-clear onClick={clearAllGroundTiles} className="text-[12px]" title={`${painted} painted tiles`}>
                Clear painted ground
              </KitButton>
            )}
          </div>
        </div>
      </div>
    </SpellTabFrame>
  )
}

export function GroundElevationWindow() {
  const open = useOasisStore(s => s.terrainBrushPanelOpen && s.terrainBrushMode === 'sculpt')
  const setOpen = useOasisStore(s => s.setTerrainBrushPanelOpen)
  const direction = useOasisStore(s => s.terrainBrushDirection)
  const setDirection = useOasisStore(s => s.setTerrainBrushDirection)
  const radius = useOasisStore(s => s.terrainBrushRadius)
  const setRadius = useOasisStore(s => s.setTerrainBrushRadius)
  const strength = useOasisStore(s => s.terrainBrushIntensity)
  const setStrength = useOasisStore(s => s.setTerrainBrushIntensity)
  const phone = useIsPhone()

  return (
    <SpellTabFrame isOpen={open} title="Ground elevation" spellId="ground-elevation" renderPhone={props => <PhoneGroundFrame {...props} />} accentColor="#fbbf24" onClose={() => setOpen(false)} layoutKey="ground-elevation-v1" defaultLayout={() => ({ ...groundLayout(), height: 380 })}>
      <div className="space-y-3" data-ground-window="elevation">
        <div className="flex gap-2">
          <ToolCard id="raise" label="Raise" icon="⬆️" color="#4ade80" chosen={direction === 'up'} onPick={() => setDirection('up')} compact={phone} />
          <ToolCard id="lower" label="Lower" icon="⬇️" color="#f59e0b" chosen={direction === 'down'} onPick={() => setDirection('down')} compact={phone} />
        </div>
        <div data-ground-radius>
          <KitSlider label="Range" value={radius} min={1} max={8} step={0.5} onChange={setRadius} format={v => `${v.toFixed(1)} m`} />
        </div>
        <div data-ground-strength>
          <KitSlider label="Strength" value={strength} min={0.1} max={10} step={0.1} onChange={setStrength} format={v => `${v.toFixed(1)} / s`} />
        </div>
        {!phone && <div className="kit-hint !text-[12.5px]">Hold the left button on the ground to {direction === 'up' ? 'raise' : 'lower'} it; release to save.</div>}
      </div>
    </SpellTabFrame>
  )
}
