// ░▒▓ STUDIO v2 — how a station's off / on / auto reads at a glance (Debugger's select; Wizard's look) ▓▒░
// The owner, 1 Dec: eleven stations, each off / on / auto, auto by default; 'on' lets you choose the detail. Debugger's
// select carries value 'auto', 'off', 'on' or 'on:<detail>' (label 'On · <Detail>'); F or a click turns it. This says
// how it looks: auto softly pulsing, off dim, on lit with the detail's name. Pure.

export type StationMode = 'auto' | 'off' | 'on'

export interface StationLook {
  mode: StationMode
  /** What the lamp says: 'AUTO', 'OFF', 'ON', or 'ON · CLEAN' for a detail. */
  label: string
  /** 0 dim .. 1 full; auto is driven by pulse() over time. */
  brightness: number
}

export function stationLook(value: unknown, options: ReadonlyArray<{ value: string; label?: string }> = []): StationLook {
  // A missing or unknown value shows the station's first option (Upload has no auto: Off first; Debugger, 1 Dec).
  let v = typeof value === 'string' ? value : (options[0]?.value ?? 'auto')
  if (options.length > 0 && v !== 'on' && !options.some(o => o.value === v)) v = options[0].value
  if (v === 'off') return { mode: 'off', label: 'OFF', brightness: 0.12 }
  if (v === 'on' || v.startsWith('on:')) {
    const option = options.find(o => o.value === v)
    const detail = v.startsWith('on:') ? (option?.label?.replace(/^on\s*·\s*/i, '') || v.slice(3)) : ''
    return { mode: 'on', label: detail ? `ON · ${detail.toUpperCase()}` : 'ON', brightness: 1 }
  }
  return { mode: 'auto', label: 'AUTO', brightness: 0.6 }
}

/** Auto's soft pulse: between 0.35 and 0.8, one breath every ~2.4 s. */
export function autoPulse(seconds: number): number {
  return 0.575 + 0.225 * Math.sin((seconds * 2 * Math.PI) / 2.4)
}
