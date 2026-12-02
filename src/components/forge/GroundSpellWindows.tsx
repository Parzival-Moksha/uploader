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
import { SpellTabFrame } from './spelltabs/SpellTabFrame'
import { KitButton, KitSlider, KitToggle } from '../ui-kit'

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

/** One of the two big tool cards: the chosen one filled with its colour, the other outlined, so they never look alike. */
function ToolCard({ id, label, icon, color, chosen, onPick, compact }: { id: string; label: string; icon: string; color: string; chosen: boolean; onPick: () => void; compact: boolean }) {
  return (
    <button
      type="button"
      data-ground-tool={id}
      aria-pressed={chosen}
      onClick={onPick}
      className={`flex flex-1 flex-col items-center justify-center rounded-lg border-2 font-black uppercase tracking-[0.14em] transition ${compact ? 'gap-0.5 py-1.5 text-[11px]' : 'gap-1 py-3 text-[13px]'}`}
      style={chosen
        ? { borderColor: color, background: `${color}33`, color: '#fff', boxShadow: `0 0 18px ${color}55` }
        : { borderColor: `${color}88`, background: 'transparent', color }}
    >
      <span className={compact ? 'text-lg leading-none' : 'text-2xl leading-none'} aria-hidden>{icon}</span>
      <span>{label}</span>
    </button>
  )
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
  const customGroundPresets = useOasisStore(s => s.customGroundPresets)
  const phone = useIsPhone()

  const presets = useMemo(() => [...GROUND_PRESETS, ...customGroundPresets].filter(p => p.id !== 'none'), [customGroundPresets])
  const chosen = paintMode ? presets.find(p => p.id === paintBrushPresetId) : undefined
  const painted = Object.keys(groundTiles).length
  const hint = !chosen
    ? 'Choose a texture first.'
    : groundTool === 'fullpaint'
      ? 'Click the ground: it fills from there.'
      : groundErase ? 'Click or drag on the ground to erase painted tiles.' : 'Click or drag on the ground to paint. Right-click erases.'

  return (
    <SpellTabFrame isOpen={open} title="Ground texture" spellId="ground-texture" accentColor="#34d399" onClose={() => setOpen(false)} layoutKey="ground-texture-v1" defaultLayout={groundLayout}>
      <div className="space-y-3" data-ground-window="texture">
        <div className="flex gap-2">
          <ToolCard id="paintbrush" label="Paintbrush" icon="🖌️" color="#22d3ee" chosen={groundTool === 'paintbrush'} onPick={() => setGroundTool('paintbrush')} compact={phone} />
          <ToolCard id="fullpaint" label="Full paint" icon="🪣" color="#fbbf24" chosen={groundTool === 'fullpaint'} onPick={() => setGroundTool('fullpaint')} compact={phone} />
        </div>

        <div data-ground-gallery className="overflow-y-auto pr-1" style={{ maxHeight: phone ? '28dvh' : 'min(40vh, 300px)' }}>
          <div className={`grid gap-2 ${phone ? 'grid-cols-3' : 'grid-cols-4'}`}>
            {presets.map(preset => {
              const picture = presetPicture(preset)
              const selected = chosen?.id === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.name}
                  data-ground-texture={preset.id}
                  aria-pressed={selected}
                  onClick={() => enterPaintMode(preset.id)}
                  className={`relative aspect-square overflow-hidden rounded-md border-2 transition hover:scale-[1.04] ${selected ? 'border-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.55)]' : 'border-white/10 hover:border-white/30'}`}
                  style={{ backgroundColor: preset.color, backgroundImage: picture ? `url(${picture})` : undefined, backgroundSize: 'cover', backgroundPosition: 'center' }}
                >
                  {!picture && <span className="text-xl">{preset.icon}</span>}
                  {selected && <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-300 text-[11px] font-black text-black">✓</span>}
                </button>
              )
            })}
          </div>
        </div>

        {groundTool === 'paintbrush' && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-bold opacity-80">Brush</span>
            {[1, 3, 5].map(size => (
              <KitButton key={size} variant={paintBrushSize === size ? 'primary' : 'plain'} data-ground-brush-size={size} aria-pressed={paintBrushSize === size} onClick={() => setPaintBrushSize(size)} className="min-w-[56px] !py-2 text-[13px]">
                {size}×{size}
              </KitButton>
            ))}
            <div className="ml-auto">
              <KitToggle checked={groundErase} onChange={setGroundErase} label="Erase" data-ground-erase={groundErase ? '1' : '0'} />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2" data-ground-scale={paintBrushStretch}>
          <span className="text-[12px] font-bold opacity-80" title="How many metres one picture of the texture covers">Texture scale</span>
          {[1, 2, 4, 8].map(scale => (
            <KitButton key={scale} variant={paintBrushStretch === scale ? 'primary' : 'plain'} aria-pressed={paintBrushStretch === scale} onClick={() => setPaintBrushStretch(scale)} className="min-w-[44px] text-[12px]">
              {scale}×
            </KitButton>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2">
          {!phone && <span className="kit-hint text-[11px]">{hint}</span>}
          {painted > 0 && (
            <KitButton variant="danger" data-ground-clear onClick={clearAllGroundTiles} className="ml-auto text-[12px]" title={`${painted} painted tiles`}>
              Clear painted ground
            </KitButton>
          )}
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
    <SpellTabFrame isOpen={open} title="Ground elevation" spellId="ground-elevation" accentColor="#fbbf24" onClose={() => setOpen(false)} layoutKey="ground-elevation-v1" defaultLayout={() => ({ ...groundLayout(), height: 380 })}>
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
        {!phone && <div className="kit-hint text-[11px]">Hold the left button on the ground to {direction === 'up' ? 'raise' : 'lower'} it; release to save.</div>}
      </div>
    </SpellTabFrame>
  )
}
