// ░▒▓ WHAT THE FLOP SAVER HOLDS DOWN RIGHT NOW — for Settings > Graphics (Hipster, 15 Dec) ▓▒░
// docs/missions/flop-saver.md step 4: one section in Settings > Graphics, each setting showing whether the saver is holding it
// down at this moment ("held by the saver at tier 3"). The saver never changes what the owner chose (capGraphicsPrefs only lowers
// what is drawn), so the page reads the choice and the cap side by side: a setting is held when it is on and the cap says no.

import type { FlopCaps } from '@/lib/flop-saver'
import type { GraphicsPrefs } from '@/lib/graphics-prefs'
import { capGraphicsPrefs } from '@/lib/flop-saver'

export type FlopHeldId =
  | 'bloom' | 'vignette' | 'chromatic' | 'boltSmoke' | 'smoothUi'
  | 'shadows' | 'shadowQuality' | 'shadowRefresh' | 'groundSharpness' | 'viewDistance' | 'resolution'

/** The three post-effect switches and the bolt smoke, which live in the Oasis settings, not in the graphics prefs. */
export interface FlopHeldSettings {
  bloomEnabled: boolean
  vignetteEnabled: boolean
  chromaticEnabled: boolean
  boltSmoke?: boolean
}

/** Words for each, in the order the section lists them. */
export const FLOP_HELD_LABELS: Record<FlopHeldId, string> = {
  bloom: 'Bloom', vignette: 'Vignette', chromatic: 'Colour fringes', boltSmoke: 'Firebolt smoke', smoothUi: 'Smooth UI',
  shadows: 'Shadows', shadowQuality: 'Shadow quality', shadowRefresh: 'Shadow refresh', groundSharpness: 'Ground sharpness',
  viewDistance: 'View distance', resolution: 'Picture sharpness',
}

/**
 * Where the page is drawing. A label says "held by the saver" only when the saver is what stops the effect, so what the renderer
 * does regardless is passed in: a phone never draws sun shadows (SunShadows PHONE_NO_SHADOWS), and while a headset is on Scene draws
 * no post effects at all (PostProcessing returns null when VR is active). The saved controls stay available either way.
 */
export interface FlopHeldWhere { phone?: boolean; xr?: boolean }

export function flopHeld(settings: FlopHeldSettings, prefs: GraphicsPrefs, caps: FlopCaps, where: FlopHeldWhere = {}): Record<FlopHeldId, boolean> {
  const capped = capGraphicsPrefs(prefs, caps)
  // The shadow mode the renderer ends up with: nothing on a phone, else the saver's cap on the owner's choice.
  const shadowsDrawn = where.phone ? 'off' : capped.shadows
  return {
    bloom: !where.xr && settings.bloomEnabled && !caps.bloom,
    vignette: !where.xr && settings.vignetteEnabled && !caps.vignette,
    chromatic: !where.xr && settings.chromaticEnabled && !caps.chromatic,
    boltSmoke: settings.boltSmoke !== false && !caps.particles,
    smoothUi: prefs.smoothUi && !caps.smoothUi,
    shadows: !where.phone && capped.shadows !== prefs.shadows,
    // A quality or refresh choice only means something while shadows are actually drawn.
    shadowQuality: shadowsDrawn !== 'off' && capped.shadowQuality !== prefs.shadowQuality,
    shadowRefresh: shadowsDrawn !== 'off' && capped.shadowRefresh !== prefs.shadowRefresh,
    groundSharpness: capped.groundSharpness !== prefs.groundSharpness,
    viewDistance: caps.drawDistance !== null && prefs.viewDistance > caps.drawDistance,
    resolution: caps.resolution < 1,
  }
}

/** The labels of what is held, in section order; empty when everything is as chosen. */
export function flopHeldList(held: Record<FlopHeldId, boolean>): string[] {
  return (Object.keys(FLOP_HELD_LABELS) as FlopHeldId[]).filter(id => held[id]).map(id => FLOP_HELD_LABELS[id])
}

/** The line under the saver's choice: what it is doing now. */
export function flopStatusLine(level: number, held: Record<FlopHeldId, boolean>): string {
  const list = flopHeldList(held)
  if (level <= 0) return 'Everything is on as you set it.'
  const tier = `The saver is at tier ${level} of 5.`
  return list.length ? `${tier} Held down: ${list.join(', ')}.` : `${tier} Nothing you have switched on is held down.`
}
