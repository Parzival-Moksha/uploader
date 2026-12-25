import type { useOasisStore } from '@/store/oasisStore'
import { SKY_BACKGROUNDS, isWorldOnlySky } from '@/lib/sky-backgrounds'
import { GROUND_PRESETS } from '@/lib/forge/ground-textures'
import { PORTAL_GATE_VARIANT_DEFS, type PortalGateVariant } from '@/lib/portal-gates'
import { libraryTools, type LibraryPage, type vrSpellLibrary } from './vr-spell-library'
import { vrEditWorld } from './vr-wand'
import type { VrListRow } from './vr-list-page-draw'

export type Shelf = LibraryPage | 'mic' | 'words' | 'sky' | 'ground' | 'lights' | 'portals' | `to:${PortalGateVariant}`
type State = ReturnType<typeof useOasisStore.getState>
export type Site = { position: [number, number, number]; yaw: number; surfaceAt?: (x: number, z: number) => number }
type Choice = VrListRow & { next?: Shelf; run?: () => void; apply?: (site: Site) => void }
export type Page = { title: string; notice: string; rows: Choice[]; back?: Shelf }

export const shelves: { id: Shelf; name: string; icon: string; sub: string }[] = [
  { id: 'sky', name: 'Sky', icon: '☼', sub: 'Switch the sky above this world.' },
  { id: 'ground', name: 'Ground', icon: '▦', sub: 'Change the base texture beneath your feet.' },
  { id: 'words', name: 'Words in 3D', icon: 'T', sub: 'Dictate, review, then place your words.' },
  { id: 'lights', name: 'Lights', icon: '☀', sub: 'Place a light or adjust one already here.' },
  { id: 'portals', name: 'Portals', icon: '◯', sub: 'Choose a gate style and a destination.' },
  ...libraryTools,
  { id: 'mic', name: 'Record Mic', icon: '●', sub: 'Record a sound for a speaker.' },
]
export const shelfRows: VrListRow[] = shelves.map(({ id, ...row }) => ({ ...row, hit: 'shelf:' + id }))

/** Rebuild the choices at release. A stale hit must never execute a closure from a previous world. */
export function spellShelf(page: Shelf, s: State, world: string | null, hosted: boolean, words?: () => Page, library?: ReturnType<typeof vrSpellLibrary>, mic?: () => Page): Page {
  const title = shelves.find(item => item.id === page)?.name || 'Destination'
  if (!world || world !== vrEditWorld(s)) return { title, notice: 'Choose a world you can edit.', rows: [] }
  if (page === 'mic') return mic?.() ?? { title, notice: 'Recording unavailable.', rows: [] }
  if (page === 'words') return words?.() ?? { title, notice: 'Voice typing unavailable.', rows: [] }
  if (page === 'sky') return {
    title, notice: 'Choose the sky for this world.',
    rows: SKY_BACKGROUNDS.filter(sky => !isWorldOnlySky(sky.id)).map(sky => ({
      name: sky.name, icon: '☼', hit: 'pick:sky:' + sky.id, current: s.worldSkyBackground === sky.id,
      apply: () => s.setWorldSkyBackground(sky.id),
    })),
  }
  if (page === 'ground') {
    const presets = new Map([...GROUND_PRESETS, ...s.customGroundPresets].map(preset => [preset.id, preset]))
    return {
      title, notice: 'Change the base ground. Painted tiles stay in place.',
      rows: Array.from(presets.values(), preset => ({
        name: preset.name, icon: preset.icon, hit: 'pick:ground:' + preset.id, current: s.groundPresetId === preset.id,
        apply: () => s.setGroundPreset(preset.id),
      })),
    }
  }
  if (page === 'lights') {
    const types = ['point', 'spot', 'ambient', 'hemisphere', 'directional', 'environment'] as const
    const rows: Choice[] = types.map(type => ({
      name: 'Add ' + type + ' light', hit: 'pick:add:' + type, icon: '☀',
      sub: type === 'spot' || type === 'point' ? 'Three metres ahead, two metres above ground' : 'Lights the whole world',
      disabled: type === 'environment' && s.worldLights.some(light => light.type === type),
      apply: ({ position: [x, y, z] }) => {
        if (type === 'point' || type === 'spot') s.placeLightAt(type, [x, y + 2, z])
        else s.addWorldLight(type)
      },
    }))
    s.worldLights.forEach((light, i) => rows.push({
      hit: 'pick:toggle:' + light.id, name: light.type + ' light ' + (i + 1), icon: '☀',
      sub: light.color, tag: light.visible ? 'Turn off' : 'Turn on',
      apply: () => s.updateWorldLight(light.id, { visible: !light.visible }),
    }))
    return { title, notice: 'Add a light or switch an existing light on or off.', rows }
  }
  if (page !== 'portals' && !page.startsWith('to:')) {
    return library?.page(page as LibraryPage, s, hosted) ?? { title, notice: 'Library unavailable.', rows: [] }
  }
  if (s.isViewMode) return { title, notice: 'Open your own world to build a portal.', rows: [] }
  if (page === 'portals') return {
    title, notice: 'Choose a style for a one-way gate.',
    rows: PORTAL_GATE_VARIANT_DEFS.map(gate => ({
      hit: 'pick:gate:' + gate.id, icon: '◯', name: gate.label, sub: gate.desc, next: `to:${gate.id}`,
    })),
  }
  const variant = PORTAL_GATE_VARIANT_DEFS.find(gate => 'to:' + gate.id === page)
  const rows: Choice[] = []
  if (variant) for (const w of s.worldRegistry) {
    if (w.id === world || (hosted && w.canWrite !== true)) continue
    rows.push({
      hit: 'pick:' + variant.id + ':' + w.id, icon: w.icon || '◯', name: w.name,
      apply: ({ position, yaw }) => s.placePortalGateAt({
        variant: variant.id, targetWorldId: w.id, targetWorldName: w.name, label: w.name,
        direction: 'one-way', position, rotationY: yaw,
      }),
    })
  }
  return { title, notice: 'Place a one-way gate three metres ahead.', rows, back: 'portals' }
}
