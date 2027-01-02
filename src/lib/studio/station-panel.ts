// ░▒▓ A STUDIO STATION'S PANEL — show worlds, step 2 (Anorak, 2 Dec 14:09; the owner 14:06: "my soul's wish is a table
// with like two arrows, an up and a down arrow, and I can just click"; "selecting objects has never worked"). The panel
// is a page element drawn in the world at the station (drei Html), so a mouse click or a tap hits it with no 3D picking.
// Architect's look (C:/7c_oasis/docs/missions/studio-panel-mock.html): a mode row, then the station's body: a count
// between two big arrows (no ceiling), a range (from, to), chips for a style, bars for a level. Its values are the
// station's own strings (Tyler's show files keep exactly these): shorts off | auto | on:count:N | on:range:A-B;
// captions off | auto | on:<style>; sfx off | auto | on:low | on:medium | on:max. Pure here; StationPanel3D draws it. ▓▒░

import { STUDIO_STATIONS } from './studio-ids'

export type PanelKind = 'count' | 'choice' | 'level'
export type PanelMode = 'off' | 'auto' | 'on' | 'count' | 'range'

/** Every Studio station is a panel (the owner, 4 Dec, via Anorak 10:13: one format per station, Style and Music too).
 *  A count (Shorts), a level drawn as bars (Sound effects, Pacing), every other a choice: off, auto, on, with its details
 *  as chips when it has any (a station without a detail is off / auto / on and still looks like the others). */
export const PANEL_KINDS: Readonly<Record<string, PanelKind>> = { shorts: 'count', sfx: 'level', pacing: 'level' }

export function panelKindFor(stationKey: string | null | undefined): PanelKind | null {
  if (!stationKey) return null
  if (PANEL_KINDS[stationKey]) return PANEL_KINDS[stationKey]
  return STUDIO_STATIONS.some(station => station.key === stationKey) ? 'choice' : null
}

/** A station whose values go beyond its stored options (a count with no ceiling): the three that were panels first,
 *  and Style, whose four levels (1 Jan 2027) a world saved before then does not list.
 *  The agent tool and the shows check every other station's value against its stored options, as before. */
const ANY_VALUE_KEYS = new Set(['shorts', 'captions', 'sfx', 'style'])
export function panelTakesAnyValue(stationKey: string | null | undefined): boolean {
  return Boolean(stationKey && ANY_VALUE_KEYS.has(stationKey))
}

/** How many choices stand in one row: three, and four of them two by two, so none is left alone on a second row. */
export function chipsPerRow(count: number): number {
  return count === 4 ? 2 : 3
}

/** The panel is centered on its selector at 1.30 m, tilted back 8 degrees. */
export const PANEL_LOCAL = { x: 0, y: 1.3, z: 0 } as const
export const PANEL_TILT_RAD = (8 * Math.PI) / 180
/** 560 px = 1.40 m: 400 px a metre (drei Html transform with distanceFactor 1). */
export const PANEL_WIDTH_PX = 560
export const PANEL_PX_PER_M = 400

export const SFX_LEVELS = ['low', 'medium', 'max'] as const
/** A level station's steps: its own details (Pacing: tight, natural, relaxed), else Sound effects' low, medium, max. */
export function levelSteps(details: readonly string[] = []): readonly string[] {
  return details.length ? details : SFX_LEVELS
}
export const SHORTS_DEFAULT_COUNT = 3
/** A count's sanity cap: no ceiling the owner would meet (he asked for none), only a typo's. */
export const COUNT_MAX = 999

export interface PanelState {
  mode: PanelMode
  /** count mode: shorts per video. */
  count: number
  /** range mode: from and to (1 <= from <= to). */
  from: number
  to: number
  /** choice or level: the chosen detail (a style, a level), or null for plain 'on'. */
  choice: string | null
}

const clampCount = (n: number) => Math.max(1, Math.min(COUNT_MAX, Math.round(Number.isFinite(n) ? n : 1)))

/** The panel's reading of a station value (anything it does not know reads as auto). */
export function readPanel(kind: PanelKind, raw: unknown, details: readonly string[] = []): PanelState {
  const base: PanelState = { mode: 'auto', count: SHORTS_DEFAULT_COUNT, from: 2, to: 5, choice: null }
  const value = typeof raw === 'string' ? raw : ''
  if (value === 'off') return { ...base, mode: 'off' }
  if (value === 'auto' || !value.startsWith('on')) return base
  if (kind === 'count') {
    const count = /^on:count:(\d+)$/.exec(value)
    if (count) return { ...base, mode: 'count', count: clampCount(Number(count[1])) }
    const range = /^on:range:(\d+)-(\d+)$/.exec(value)
    if (range) {
      const a = clampCount(Number(range[1])), b = clampCount(Number(range[2]))
      return { ...base, mode: 'range', from: Math.min(a, b), to: Math.max(a, b) }
    }
    return { ...base, mode: 'count' } // plain 'on' (before counts): the default count
  }
  const choice = value.startsWith('on:') ? value.slice(3) : null
  if (kind === 'level') {
    const steps = levelSteps(details)
    // A level in milliseconds keeps a number of its own (Pacing's on:250: the station's pattern took it).
    if (choice && /^\d+$/.test(choice)) return { ...base, mode: 'on', choice }
    return { ...base, mode: 'on', choice: choice && steps.includes(choice) ? choice : steps[Math.floor(steps.length / 2)] }
  }
  return { ...base, mode: 'on', choice }
}

/** The station value for a panel state. */
export function writePanel(kind: PanelKind, s: PanelState): string {
  if (s.mode === 'off' || s.mode === 'auto') return s.mode
  if (kind === 'count') {
    if (s.mode === 'range') { const a = clampCount(s.from), b = clampCount(s.to); return `on:range:${Math.min(a, b)}-${Math.max(a, b)}` }
    return `on:count:${clampCount(s.count)}`
  }
  return s.choice ? `on:${s.choice}` : 'on'
}

/** The mode row's buttons (a level has none: its bars and AUTO apart, Architect). `noAuto`: a station without auto
 *  (Upload: nothing goes out unless he says). */
export function modesFor(kind: PanelKind, noAuto = false): PanelMode[] {
  if (kind === 'count') return ['off', 'auto', 'count', 'range']
  if (kind === 'choice') return noAuto ? ['off', 'on'] : ['off', 'auto', 'on']
  return []
}

/**
 * Every value a station can hold, in order: off, its 'on' values, auto last (the owner, 4 Dec: "I hit left and right
 * and it only cycles through off, auto, Tyler decides and medium, but not the other ones"). Sound effects: off, low,
 * medium, max, auto; a choice: off, each detail (or plain on), auto; Shorts: off, its count, its range, auto.
 */
export function panelSteps(kind: PanelKind, s: PanelState, details: readonly string[] = [], noAuto = false): string[] {
  const tail = noAuto ? [] : ['auto']
  if (kind === 'count') return ['off', `on:count:${clampCount(s.count)}`, `on:range:${Math.min(s.from, s.to)}-${Math.max(s.from, s.to)}`, ...tail]
  if (kind === 'level') return ['off', ...levelSteps(details).map(d => `on:${d}`), ...tail]
  return ['off', ...(details.length ? details.map(d => `on:${d}`) : ['on']), ...tail]
}

/**
 * The arrow keys while the panel is open, all four the same way through panelSteps (right or up: the next value, left
 * or down: the one before, round at the ends). Shorts apart: up and down change its number (count or range's top);
 * at off or auto they do nothing (left and right walk its modes).
 */
export function keyStep(kind: PanelKind, s: PanelState, key: 'up' | 'down' | 'left' | 'right', details: readonly string[] = [], noAuto = false): PanelState {
  if (kind === 'count' && (key === 'up' || key === 'down')) {
    const dir = key === 'up' ? 1 : -1
    if (s.mode === 'range') return stepRange(s, 'to', dir)
    if (s.mode === 'count') return dir === -1 && s.count === 1 ? s : stepCount(s, dir)
    return s
  }
  const steps = panelSteps(kind, s, details, noAuto)
  const dir = key === 'right' || key === 'up' ? 1 : -1
  const at = steps.indexOf(writePanel(kind, s))
  const next = at < 0 ? (dir === 1 ? 0 : steps.length - 1) : (at + dir + steps.length) % steps.length
  return readPanel(kind, steps[next], details)
}

/** A mode pressed: keeps what the station had in that mode (its count, range or style) where it can. */
export function withMode(kind: PanelKind, s: PanelState, mode: PanelMode, details: readonly string[] = []): PanelState {
  if (mode === 'on' && kind === 'choice' && !s.choice) return { ...s, mode, choice: details[0] ?? null }
  if (mode === 'on' && kind === 'level' && !s.choice) return { ...s, mode, choice: 'medium' }
  return { ...s, mode }
}

/** The count's arrows: one up or down, never under 1, no ceiling (the owner: "what if I want more than 10 shorts?"). */
export function stepCount(s: PanelState, dir: 1 | -1): PanelState {
  return { ...s, mode: 'count', count: clampCount(s.count + dir) }
}

/** A range end's arrows: from never above to, to never under from. */
export function stepRange(s: PanelState, end: 'from' | 'to', dir: 1 | -1): PanelState {
  if (end === 'from') { const from = clampCount(s.from + dir); return { ...s, mode: 'range', from, to: Math.max(from, s.to) } }
  const to = clampCount(s.to + dir)
  return { ...s, mode: 'range', to, from: Math.min(s.from, to) }
}

/** The ▲ ▼ keys while the panel is open: the count, the level (off, low, medium, max) or the style, one step. */
export function arrowStep(kind: PanelKind, s: PanelState, dir: 1 | -1, details: readonly string[] = []): PanelState {
  if (kind === 'count') {
    if (s.mode === 'range') return stepRange(s, 'to', dir)
    if (s.mode !== 'count') return dir === 1 ? { ...s, mode: 'count' } : s
    if (dir === -1 && s.count === 1) return s
    return stepCount(s, dir)
  }
  const ladder = kind === 'level' ? ['off', ...SFX_LEVELS] : ['off', ...details]
  const at = s.mode === 'off' ? 0 : s.mode === 'on' && s.choice ? Math.max(0, ladder.indexOf(s.choice)) : s.mode === 'auto' ? -1 : 0
  // From auto: up is the first step (low, the first style), down is off.
  const next = Math.max(0, Math.min(ladder.length - 1, at < 0 ? (dir === 1 ? 1 : 0) : at + dir))
  return next === 0 ? { ...s, mode: 'off' } : { ...s, mode: 'on', choice: ladder[next] }
}

/** The ◀ ▶ keys while it is open: the previous or next mode (for a style: the previous or next chip). */
export function sideStep(kind: PanelKind, s: PanelState, dir: 1 | -1, details: readonly string[] = []): PanelState {
  if (kind === 'choice' && s.mode === 'on' && details.length) {
    const i = Math.max(0, s.choice ? details.indexOf(s.choice) : 0)
    return { ...s, choice: details[(i + dir + details.length) % details.length] }
  }
  const modes: PanelMode[] = kind === 'level' ? ['off', 'auto', 'on'] : modesFor(kind)
  const i = Math.max(0, modes.indexOf(s.mode))
  return withMode(kind, s, modes[(i + dir + modes.length) % modes.length], details)
}

/** F, the quick change (the owner keeps it): off, then auto, then on as it was last (its count, range, style or level). */
export function quickNext(kind: PanelKind, current: unknown, lastOn: string | null, details: readonly string[] = [], noAuto = false): string {
  const s = readPanel(kind, current, details)
  const on = () => {
    if (lastOn && readPanel(kind, lastOn, details).mode !== 'auto' && readPanel(kind, lastOn, details).mode !== 'off') return lastOn
    if (kind === 'count') return `on:count:${SHORTS_DEFAULT_COUNT}`
    if (kind === 'level') { const steps = levelSteps(details); return `on:${steps[Math.floor(steps.length / 2)]}` }
    return details[0] ? `on:${details[0]}` : 'on'
  }
  // Without auto (Upload): off and on only.
  if (noAuto) return s.mode === 'off' || s.mode === 'auto' ? on() : 'off'
  if (s.mode === 'off') return 'auto'
  if (s.mode === 'auto') return on()
  return 'off'
}

/** The one line under the mode row when there is nothing else to set (Architect: 'no shorts' / 'Tyler decides'). */
export function panelLine(stationKey: string, s: PanelState): string {
  // Filler words (Tyler, 268ea3e9): auto is the thorough hearing, a plain on the fast one.
  if (stationKey === 'fillers' && s.mode === 'auto') return 'thorough: two hearings'
  if (stationKey === 'fillers' && s.mode === 'on' && !s.choice) return 'fast'
  if (s.mode === 'auto') return 'Tyler decides'
  if (s.mode !== 'off') return ''
  if (stationKey === 'shorts') return 'no shorts'
  if (stationKey === 'captions') return 'no captions'
  if (stationKey === 'sfx') return 'no sound effects'
  return 'off'
}

/** A level in milliseconds (Pacing): its named steps' ms and the stepper's range. */
export interface MsLevel { steps: Readonly<Record<string, number>>; min: number; max: number; step: number }

/** The ms a level value means now: its number, its named step's, or (auto, off) the middle step's. */
export function msOf(s: PanelState, ms: MsLevel): number {
  if (s.choice && /^\d+$/.test(s.choice)) return Number(s.choice)
  if (s.choice && ms.steps[s.choice] !== undefined) return ms.steps[s.choice]
  const named = Object.values(ms.steps)
  return named[Math.floor(named.length / 2)] ?? ms.min
}

/** The stepper: one step longer or shorter, within its range; a value that is a named step takes its name. */
export function msStep(s: PanelState, dir: 1 | -1, ms: MsLevel): PanelState {
  const next = Math.max(ms.min, Math.min(ms.max, msOf(s, ms) + dir * ms.step))
  const name = Object.keys(ms.steps).find(k => ms.steps[k] === next)
  return { ...s, mode: 'on', choice: name ?? String(next) }
}

/** The line under a level in milliseconds. */
export function msLine(s: PanelState, ms: MsLevel): string {
  if (s.mode === 'off') return 'pauses as the style leaves them'
  if (s.mode === 'auto') return `Tyler decides (${msOf(s, ms)} ms)`
  return `a pause lasts at most ${msOf(s, ms)} ms`
}

/** A station Tyler's job does not do yet says SOON big only when its line says so; any other line ('Not in Make Video
 *  yet.' on a machine that has the picture key: Tyler, 4 Dec, the owner asked three times) is what the panel shows. */
export function soonWord(statusLine: string): boolean {
  return /^soon\b/i.test(statusLine.trim())
}

/** The word over a choice's chips (a station's details are a style, a music bed, a look...). */
export function chipsWord(stationKey: string): string {
  if (stationKey === 'captions' || stationKey === 'style') return 'STYLE'
  if (stationKey === 'music') return 'MUSIC BED'
  if (stationKey === 'thumbnail') return 'LOOK'
  if (stationKey === 'upload') return 'VISIBILITY'
  return 'CHOOSE'
}

/** Words for a detail on a chip or a bar: 'full-schizo' -> 'FULL SCHIZO', 'calm-box' -> 'CALM BOX'. */
export function chipWord(detail: string): string {
  return detail.replace(/-/g, ' ').toUpperCase()
}

/** When the page panel shows (Architect, 2 Dec: both layers): near, in front and facing; the 3D plate otherwise. */
export const PANEL_NEAR_M = 6
export const PANEL_KEEP_M = 7
export const PANEL_NEAR_DEG = 75
export const PANEL_KEEP_DEG = 95

/** Whether the page panel shows: within PANEL_NEAR_M in front of it and facing it; once shown, a little further and turned more. */
export function panelShows(d: number, front: number, angleDeg: number, showing: boolean): boolean {
  if (front <= 0.1) return false
  return showing ? d <= PANEL_KEEP_M && angleDeg <= PANEL_KEEP_DEG : d <= PANEL_NEAR_M && angleDeg <= PANEL_NEAR_DEG
}

const titleWord = (d: string) => d.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')

/** Shorts in words: '3 shorts', '1 short', '2 to 5 shorts'. */
export function shortsWords(value: unknown): string {
  const s = readPanel('count', value)
  if (s.mode === 'range') return `${s.from} to ${s.to} shorts`
  return `${s.count} short${s.count === 1 ? '' : 's'}`
}

/**
 * The options the far 3D plate turns through (its wheel shows the current one big): Auto, Off, then the station's 'on'
 * forms. Shorts: its count or range as it is (or the default count), in words; a style or a level: one each. The value
 * the station holds is always among them, so the plate never shows another.
 */
export function farOptions(kind: PanelKind, value: unknown, details: readonly string[] = []): Array<{ value: string; label: string }> {
  const out: Array<{ value: string; label: string }> = [{ value: 'auto', label: 'Auto' }, { value: 'off', label: 'Off' }]
  if (kind === 'count') {
    const s = readPanel('count', value)
    const on = s.mode === 'count' || s.mode === 'range' ? writePanel('count', s) : `on:count:${SHORTS_DEFAULT_COUNT}`
    out.push({ value: on, label: `On · ${shortsWords(on)}` })
  } else {
    const list = kind === 'level' ? (SFX_LEVELS as readonly string[]) : details
    for (const d of list) out.push({ value: `on:${d}`, label: `On · ${titleWord(d)}` })
  }
  if (typeof value === 'string' && !out.some(o => o.value === value) && value.startsWith('on')) out.push({ value, label: value === 'on' ? 'On' : `On · ${titleWord(value.slice(3))}` })
  return out
}
