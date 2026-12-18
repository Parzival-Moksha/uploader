// The modes an agent can have on the runtime it moves to, in plain words (the owner's menu, 9 Dec 20:46: 21 Claude agents
// are in auto, plan or dontAsk, which Antigravity, Grok and Codex have no equivalent of, so the engine refused every move
// with "mode has no equivalent"). The engine never picks a mode for him: when the agent's mode does not carry over, the
// Runtime menu offers these and he clicks one. Must agree with the engine's runtimeModeFor (hermes.js); the test
// runtime-modes.test.ts runs both over every pair.

export type MoveModeChoice = { mode: string; words: string }

const ASKS: MoveModeChoice = { mode: 'default', words: 'Asks before every write' }
const NOTHING: MoveModeChoice = { mode: 'bypassPermissions', words: 'Asks nothing' }

/** Per runtime: the modes a moved agent can start in. The mode names are the ones the engine's move takes. */
export const MOVE_MODE_CHOICES: Record<string, readonly MoveModeChoice[]> = {
  // Antigravity shows 'asks nothing' first: his answer of 10 Dec 00:08 ("give anti-gravity agents full liberty"); the pick stays his click.
  gemini: [NOTHING, ASKS],
  grok: [ASKS, { mode: 'accept_edits', words: 'Writes freely, asks before commands' }, { mode: 'auto', words: "Auto: asks nothing (Grok starts with --always-approve, like Don't ask)" }, { mode: 'dont_ask', words: "Don't ask: asks nothing" }],
  codex: [
    { mode: 'read-only', words: 'Reads only, changes nothing' },
    { mode: 'agent', words: 'Asks only for what looks unsafe' },
    { mode: 'agent-full-access', words: 'Asks nothing' },
  ],
  hermes: [
    ASKS,
    { mode: 'accept_edits', words: 'Writes freely, asks before commands' },
    { mode: 'dont_ask', words: 'Asks nothing' },
  ],
  pi: [ASKS],
  // OpenCode launched plain does not ask (its own opencode.json decides, and by default edits and commands just run):
  // only "asks nothing" is offered, so no menu promises an asking that does not happen.
  opencode: [NOTHING],
}

/** The engine's own rule for "this mode carries over to that runtime", mirrored. An agent with no mode carries over. */
export function modeCarriesOver(runtime: string, mode: string | null | undefined): boolean {
  if (!mode || runtime === 'claude') return true
  const own = MOVE_MODE_CHOICES[runtime]?.some(c => c.mode === mode)
  if (own) return true
  if (runtime === 'codex') return ['default', 'acceptEdits', 'plan', 'bypassPermissions'].includes(mode)
  if (runtime === 'grok') return ['default', 'acceptEdits', 'bypassPermissions', 'auto', 'dontAsk'].includes(mode)
  if (runtime === 'gemini') return ['default', 'acceptEdits', 'bypassPermissions'].includes(mode)
  if (runtime === 'opencode') return ['bypassPermissions', 'dontAsk', 'dont_ask'].includes(mode)
  if (runtime === 'hermes') return ['manual', 'acceptEdits', 'dontAsk'].includes(mode)
  return false
}

/** The choices to show for a move: none when the agent's mode carries over or the runtime has nothing to choose. */
export function modePickFor(runtime: string, mode: string | null | undefined): readonly MoveModeChoice[] {
  if (modeCarriesOver(runtime, mode)) return []
  return MOVE_MODE_CHOICES[runtime] || []
}

const KEY = 'oasis.move-mode.'

/** His saved "use this for every move to this runtime", or null (his own setting, kept on this browser). */
export function savedMoveMode(runtime: string, storage?: Pick<Storage, 'getItem'> | null): string | null {
  try {
    // The storage is acquired inside the try: a browser that blocks it throws on the getter itself (SecurityError).
    const store = storage !== undefined ? storage : (typeof window === 'undefined' ? null : window.localStorage)
    const v = store?.getItem(KEY + runtime)
    return v && MOVE_MODE_CHOICES[runtime]?.some(c => c.mode === v) ? v : null
  } catch { return null }
}
export function saveMoveMode(runtime: string, mode: string | null, storage?: Pick<Storage, 'setItem' | 'removeItem'> | null): void {
  try {
    const store = storage !== undefined ? storage : (typeof window === 'undefined' ? null : window.localStorage)
    if (mode) store?.setItem(KEY + runtime, mode); else store?.removeItem(KEY + runtime)
  } catch { /* private mode or blocked storage: not kept */ }
}

/** His "use my pick for every move to X" box belongs to the runtime it was ticked for: a pick for another runtime never saves. */
export const rememberApplies = (ticketFor: string | null, target: string): boolean => ticketFor === target
export const moveModeWords = (runtime: string, mode: string): string => MOVE_MODE_CHOICES[runtime]?.find(c => c.mode === mode)?.words || mode
