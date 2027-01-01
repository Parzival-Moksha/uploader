// What the Runtime menu offers for a move, in plain words. The engine works it out with the same function that makes the
// move (move-mode.js decideMove, asked with the moveOffers command), so the menu says before the press what will be true
// there: "Grok: asks nothing there". Another way of working is its own line in the same menu, so nothing pops up. Every
// pick carries what its line said (promised): a move that would land otherwise by then is not made.

export type MoveModeChoice = { mode: string; words: string }
/** One app, as the engine answers it for this agent now. refused: no move without a pick (pick: one can be made). */
export type MoveOffer = { mode?: string | null; lands?: string; words?: string; refused?: string; pick?: boolean; choices: Array<{ mode: string; lands: string; words: string }> }
export type MoveOffers = { strict: boolean; offers: Record<string, MoveOffer> }
export type MenuLine = { value: string; runtime: string; model?: string; mode?: string; lands?: string; words?: string; label: string; disabled?: boolean }
export const NEON_HIGH = 'gemini-4-neon-high'
export const NEON_LABEL = 'Gemini 4 Neon High'

/** Send the model with the move so the first queued turn uses the pick too. */
export function runtimeMoveArgs(agentId: string, line: MenuLine) {
  return { agentId, runtime: line.runtime, book: true, ...(line.model ? { model: line.model } : {}),
    ...(line.mode ? { mode: line.mode } : {}), ...(line.lands ? { promised: line.lands } : {}) }
}

/** Per app: the modes a moved agent can start in, for a pick he saved and for an engine that cannot say what a move does. */
export const MOVE_MODE_CHOICES: Record<string, readonly MoveModeChoice[]> = {
  gemini: [{ mode: 'default', words: 'asks first there' }, { mode: 'bypassPermissions', words: 'asks nothing there' }],
  grok: [{ mode: 'default', words: 'asks first there' }, { mode: 'dont_ask', words: 'asks nothing there' }],
  codex: [
    { mode: 'read-only', words: 'asks first there' },
    { mode: 'agent', words: 'asks there only for what looks unsafe' },
    { mode: 'agent-full-access', words: 'asks nothing there' },
  ],
  hermes: [
    { mode: 'default', words: 'asks first there' },
    { mode: 'accept_edits', words: 'writes freely there, asks before commands' },
    { mode: 'dont_ask', words: 'asks nothing there' },
  ],
  pi: [{ mode: 'bypassPermissions', words: 'asks nothing there' }],
  opencode: [{ mode: 'bypassPermissions', words: "asks there only if OpenCode's own settings say so" }],
}

/**
 * The lines of the menu. offers: the engine's answer; null while it is on its way; 'unknown' when this engine cannot say
 * (it is older than the page): then only a mode he picks is sent, and nothing claims to ask on its own word.
 * saved(app): his "use my pick for every move" there: its line stands first, marked; pressing it is still the pick. With
 * Strict permissions on, a saved "asks nothing" does not stand first.
 */
export function moveMenu(offers: MoveOffers | null | 'unknown', apps: ReadonlyArray<readonly [string, string]>, current: string, saved: (app: string) => string | null = () => null, neonHigh = false): MenuLine[] {
  const lines: MenuLine[] = []
  for (const [runtime, label] of apps) {
    if (runtime === current) { lines.push({ value: runtime, runtime, label }); continue }
    if (offers === null) { lines.push({ value: runtime, runtime, label, disabled: true }); continue }
    if (runtime === 'pi') { // its own form asks for the address first
      const o = offers === 'unknown' ? null : offers.offers.pi
      lines.push({ value: 'pi', runtime, label: `${label}: asks nothing there`, disabled: Boolean(o?.refused && !o.pick) })
      continue
    }
    const o = offers === 'unknown' ? null : offers.offers[runtime]
    if (!o) {
      const picks = MOVE_MODE_CHOICES[runtime]
      if (picks) for (const c of picks) lines.push({ value: `${runtime}:${c.mode}`, runtime, mode: c.mode, words: c.words, label: `${label}: ${c.mode === 'bypassPermissions' || /asks nothing/.test(c.words) ? c.words : `${c.words}, if it takes that`}` })
      else lines.push({ value: runtime, runtime, label: `${label}: the engine cannot say what it asks there` })
      continue
    }
    if (o.refused && !o.pick) { lines.push({ value: runtime, runtime, label: `${label}: not possible`, disabled: true }); continue }
    const own: MenuLine[] = o.refused ? [] : [{ value: runtime, runtime, lands: o.lands, words: o.words, label: `${label}: ${o.words}` }]
    for (const c of o.choices) own.push({ value: `${runtime}:${c.mode}`, runtime, mode: c.mode, lands: c.lands, words: c.words, label: `${label}: ${c.words}` })
    const kept = saved(runtime)
    // His saved mode has its own line, or it is what the plain move does already.
    const words = kept ? MOVE_MODE_CHOICES[runtime]?.find(c => c.mode === kept)?.words : null
    const at = kept ? own.findIndex(l => l.mode === kept || (!l.mode && l.words === words)) : -1
    if (at >= 0 && !(offers !== 'unknown' && offers.strict && own[at].lands === 'nothing')) own.unshift({ ...own[at], label: `${own.splice(at, 1)[0].label} (your pick)` })
    lines.push(...own)
    if (runtime === 'gemini' && neonHigh) {
      for (const line of own) lines.push({ ...line, value: `${line.value}:${NEON_HIGH}`, model: NEON_HIGH, label: `${NEON_LABEL} · ${line.words}` })
    }
  }
  return lines
}

const KEY = 'oasis.move-mode.'

/** His saved "use this for every move to this runtime", or null (his own setting, kept on this browser). */
export function savedMoveMode(runtime: string, storage?: Pick<Storage, 'getItem'> | null): string | null {
  try {
    // The storage is acquired inside the try: a browser that blocks it throws on the getter itself (SecurityError).
    const store = storage !== undefined ? storage : (typeof window === 'undefined' ? null : window.localStorage)
    const v = store?.getItem(KEY + runtime)
    const mode = runtime === 'grok' && v === 'auto' ? 'dont_ask' : v // two names for the same start, until 25 Dec
    return mode && MOVE_MODE_CHOICES[runtime]?.some(c => c.mode === mode) ? mode : null
  } catch { return null }
}
export function saveMoveMode(runtime: string, mode: string | null, storage?: Pick<Storage, 'setItem' | 'removeItem'> | null): void {
  try {
    const store = storage !== undefined ? storage : (typeof window === 'undefined' ? null : window.localStorage)
    if (mode) store?.setItem(KEY + runtime, mode); else store?.removeItem(KEY + runtime)
  } catch { /* private mode or blocked storage: not kept */ }
}

export const moveModeWords = (runtime: string, mode: string): string => MOVE_MODE_CHOICES[runtime]?.find(c => c.mode === mode)?.words || mode
/** The mode to keep for a line he picked: its own, or the app's mode that does what the plain move does. */
export const savableMode = (line: Pick<MenuLine, 'runtime' | 'mode' | 'words'>): string | null => line.mode || MOVE_MODE_CHOICES[line.runtime]?.find(c => c.words === line.words)?.mode || null
/** What he is told when "keep the way I pick" was ticked for a line that has no mode to keep. earlier: his saved pick there. */
export const keptNothing = (app: string, earlier: string | null): string => `This way of moving to ${app} cannot be kept for every move. ${earlier ? `Your saved pick stays: ${earlier}.` : 'Nothing was saved.'}`
/** The words for a line about the app itself: "set to: asks first". */
export const withoutThere = (words: string): string => words.replace(' there', '')
