// ░▒▓ THE STUDIO'S SHOWS — show worlds, step 2 (Anorak, 2 Dec 14:09; Tyler's files: C:/cb_video/claude/shows/README.md).
// One Studio and a switch at the door, not five copied worlds (copies drift as the markdown did). Five shows come
// built in (colours: Architect's mock); the owner adds more from the switch (2 Dec 18:10: "would be nice to be able
// to add", Reactions first): a name of lowercase letters and dashes, which is also its file's name in the shows folder,
// so no caller ever names a path. Safe on the page and the server. ▓▒░

export const SHOWS = [
  { key: 'moonshots', label: 'MOONSHOTS', color: '#f59e0b' },
  { key: 'innermost', label: 'INNERMOST', color: '#a78bfa' },
  { key: 'daily-pill', label: 'DAILY PILL', color: '#2dd4bf' },
  { key: 'films', label: 'FILMS', color: '#f43f5e' },
  { key: 'default', label: 'DEFAULT', color: '#94a3b8' },
] as const

/** A show's key: a built-in one or one he added (its name: lowercase letters and dashes). */
export type ShowKey = string

/** The switch at the door: a select whose value is the show (Wizard places it). */
export const SHOW_SWITCH_ID = 'studio-show-switch'
export const DEFAULT_SHOW: ShowKey = 'default'

/** A show's name: 1 to 32 lowercase letters and dashes, starting and ending with a letter (it is its file's name). */
export const SHOW_NAME = /^[a-z](?:[a-z-]{0,30}[a-z])?$/
/** Names the shows folder uses for itself. */
const RESERVED = new Set(['history'])

export function isShowName(raw: unknown): raw is ShowKey {
  return typeof raw === 'string' && SHOW_NAME.test(raw) && !RESERVED.has(raw) && !raw.includes('--')
}

export function isBuiltInShow(raw: unknown): boolean {
  return typeof raw === 'string' && SHOWS.some(s => s.key === raw)
}

/** A show key the page may hold (built in or added): any valid name; whether its file exists is the server's to say. */
export function isShow(raw: unknown): raw is ShowKey {
  return isShowName(raw)
}

export function showOf(raw: unknown): ShowKey {
  return isShow(raw) ? raw : DEFAULT_SHOW
}

/** Colours for added shows, after the five built in (the validated dark categorical palette). */
const ADDED_COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#60a5fa', '#34d399', '#f472b6']

export function showColor(raw: unknown): string {
  const built = SHOWS.find(s => s.key === raw)
  if (built) return built.color
  if (typeof raw !== 'string' || !raw) return '#94a3b8'
  let h = 0
  for (let i = 0; i < raw.length; i++) h = (h * 31 + raw.charCodeAt(i)) >>> 0
  return ADDED_COLORS[h % ADDED_COLORS.length]
}

export function showLabel(raw: unknown): string {
  const built = SHOWS.find(s => s.key === raw)
  if (built) return built.label
  return typeof raw === 'string' && isShowName(raw) ? raw.replace(/-/g, ' ').toUpperCase() : 'DEFAULT'
}

/** One show as the page holds it: every station's value (its own, else default's), and which it sets itself. */
export interface ShowSettings { label: string; stations: Record<string, string>; own: string[] }
