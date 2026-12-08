'use client'

// ═══════════════════════════════════════════════════════════════════════════════
// VFX TAB (Settings > VFX; it was World VFX, and Bolts joined it 2026-11-24) — sky and ground changes, conjuration and
// placement VFX, the Portal Transition lab, and the Bolt Lab at the end. Agent walk + embodied-action
// toggles moved to AgentsTab — that's where players look for them.
// ═══════════════════════════════════════════════════════════════════════════════

import { useOasisStore } from '@/store/oasisStore'
import type { PlacementVfxType } from '@/lib/forge/placement-types'
import { PortalTransitionSettingsPanel } from '../../PortalTransitionSettingsPanel'
import { SkyTransitionSettings } from '../SkyTransitionSettings'
import { BoltsTab } from './BoltsTab'

const CONJURE_VFX_OPTIONS = [
  { id: 'random' as const, label: 'Random', desc: 'Different effect each time', icon: '\u{1F3B2}' },
  { id: 'realitystorm' as const, label: 'Reality Storm', desc: 'Smoke, lightning, shards, morphing core', icon: '\u{1F4A5}' },
  { id: 'riftstorm' as const, label: 'Riftstorm', desc: 'Space tear, haze, violet arcs', icon: '⧉' },
  { id: 'cataclysm' as const, label: 'Cataclysm', desc: 'Explosive forge smoke and shockwaves', icon: '☄' },
  { id: 'arcane' as const, label: 'Arcane Circle', desc: 'Sacred geometry + light pillars', icon: '⛢' },
  { id: 'quantumassembly' as const, label: 'Quantum Assembly', desc: 'Cube wireframe morphs to sphere', icon: '⚛' },
  { id: 'primordialcauldron' as const, label: 'Primordial Cauldron', desc: 'Bubbling potion overflows', icon: '⚗' },
  { id: 'chronoforge' as const, label: 'Chrono-Forge', desc: 'Hourglass bends time itself', icon: '⌛' },
  { id: 'abyssalemergence' as const, label: 'Abyssal Emergence', desc: 'Dark tentacles from the void', icon: '\u{1F419}' },
]

const PLACEMENT_VFX_OPTIONS: Array<{ id: PlacementVfxType; label: string; desc: string; icon: string }> = [
  { id: 'random', label: 'Random', desc: 'Different spell each time', icon: '\u{1F3B2}' },
  { id: 'realitydetonation', label: 'Reality Detonation', desc: 'Blast, smoke, shards, lightning flash', icon: '\u{1F4A5}' },
  { id: 'dimensionalmaw', label: 'Dimensional Maw', desc: 'Vertical rift tears the object in', icon: '⧉' },
  { id: 'hexstorm', label: 'Hex Storm', desc: 'Impossible glyph rings and polyhedra', icon: '⚡' },
  { id: 'singularitydrop', label: 'Singularity Drop', desc: 'Black core impact with gravity smoke', icon: '●' },
  { id: 'groundslam', label: 'Ground Slam', desc: 'Shock ring, glowing cracks, rocks and dust', icon: '⛰' },
  { id: 'stonespikes', label: 'Stone Spikes', desc: 'Split ground, stone columns that crumble', icon: '▲' },
  { id: 'tidalnova', label: 'Tidal Nova', desc: 'Water slam, rolling wave, spray and foam', icon: '🌊' },
  { id: 'tornado', label: 'Tornado', desc: 'Twister touches down, spins up, blows apart', icon: '🌪' },
  { id: 'waterimpact', label: 'Water Impact', desc: 'Uneven splash, flung drops and foam', icon: '💧' },
  { id: 'skypillar', label: 'Sky Pillar', desc: 'Light slams down, shock ring, rising embers', icon: '☄' },
  { id: 'prismshatter', label: 'Prism Shatter', desc: 'Crystal pane cracks into rainbow shards', icon: '◈' },
  { id: 'inkbloom', label: 'Ink Bloom', desc: 'Ink tendrils with a gold rim, drained away', icon: '✒' },
  { id: 'fireflies', label: 'Fireflies', desc: 'Warm lights spiral in, gather and pop', icon: '✨' },
  { id: 'confettipop', label: 'Confetti Pop', desc: 'Cartoon pop, paper confetti and streamers', icon: '🎉' },
]

export function WorldVfxTab() {
  const conjureVfxType = useOasisStore(s => s.conjureVfxType)
  const setConjureVfxType = useOasisStore(s => s.setConjureVfxType)
  const placementVfxType = useOasisStore(s => s.placementVfxType)
  const setPlacementVfxType = useOasisStore(s => s.setPlacementVfxType)
  const placementVfxDuration = useOasisStore(s => s.placementVfxDuration)
  const setPlacementVfxDuration = useOasisStore(s => s.setPlacementVfxDuration)
  const previewPlacementSpell = useOasisStore(s => s.previewPlacementSpell)
  const startConjurePreview = useOasisStore(s => s.startConjurePreview)

  return (
    <div className="space-y-4">
      <SkyTransitionSettings />
      <section>
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Conjuration Effect</div>
        <div className="grid grid-cols-2 gap-1.5">
          {CONJURE_VFX_OPTIONS.map(fx => (
            <button
              key={fx.id}
              onClick={() => { setConjureVfxType(fx.id); startConjurePreview(fx.id) }}
              className={`rounded-lg px-2 py-1.5 text-left transition-all duration-200 border ${
                conjureVfxType === fx.id
                  ? 'border-orange-500/50 bg-orange-500/10'
                  : 'border-gray-700/30 bg-black/40 hover:border-gray-600/50'
              }`}
            >
              <div className="flex items-center gap-1">
                <span className="text-sm">{fx.icon}</span>
                <span className={`text-[10px] font-medium ${conjureVfxType === fx.id ? 'text-orange-400' : 'text-gray-400'}`}>
                  {fx.label}
                </span>
              </div>
              <div className="text-[9px] text-gray-400 mt-0.5">{fx.desc}</div>
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Placement Spell Effect</div>
        <div className="grid grid-cols-2 gap-1.5">
          {PLACEMENT_VFX_OPTIONS.map(fx => (
            <button
              key={fx.id}
              onClick={() => { setPlacementVfxType(fx.id); previewPlacementSpell(fx.id) }}
              className={`rounded-lg px-2 py-1.5 text-left transition-all duration-200 border ${
                placementVfxType === fx.id
                  ? 'border-yellow-500/50 bg-yellow-500/10'
                  : 'border-gray-700/30 bg-black/40 hover:border-gray-600/50'
              }`}
            >
              <div className="flex items-center gap-1">
                <span className="text-sm">{fx.icon}</span>
                <span className={`text-[10px] font-medium ${placementVfxType === fx.id ? 'text-yellow-400' : 'text-gray-400'}`}>
                  {fx.label}
                </span>
              </div>
              <div className="text-[9px] text-gray-400 mt-0.5">{fx.desc}</div>
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-gray-500 uppercase tracking-wider font-mono">Spell Duration</span>
          <input
            type="range"
            min="0.5" max="4.5" step="0.1"
            value={placementVfxDuration}
            onChange={e => setPlacementVfxDuration(parseFloat(e.target.value))}
            className="flex-1 h-1 accent-yellow-500 cursor-pointer"
          />
          <span className="text-[10px] text-gray-500 font-mono w-8 text-right">{placementVfxDuration.toFixed(1)}s</span>
        </div>
      </section>

      <section>
        <PortalTransitionSettingsPanel />
      </section>

      {/* The Bolt Lab (it was its own tab, Bolts, until 2026-11-24). */}
      <section className="border-t border-white/10 pt-3" data-vfx-section="bolts">
        <BoltsTab />
      </section>
    </div>
  )
}
