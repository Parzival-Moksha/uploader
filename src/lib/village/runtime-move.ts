// The runtime move a Settings panel has in flight, kept per agent and per request, and kept OUTSIDE the panel (Merge Kid's
// HOLDs on da825f43 and d52e4f2a): Ada's click never disables Bo, Ada's answer never shows in Bo's panel, leaving Settings
// for the chat and coming back finds the move still in flight (a second pick is refused, not sent as a competing move), a
// booked move is the engine's own booking (agent.bookedMove) and never a line kept here, and a move the page stopped
// waiting for is reconciled against the runtime the engine reports before anything claims it failed. Every line shown is
// checked against the runtime the engine reports for that agent now, so a stale "is on Gemini now" never outlives a move back.

export interface MoveSwitching { seq: number; runtime: string; from: string; label: string; readyText: string; plainText: string; failText?: string; /** The engine answered the command: what is left is its session opening (read from its snapshot). */ acked?: boolean }
export interface MoveResult { seq: number; runtime: string; from: string; kind: 'ready' | 'failed' | 'unsure'; text: string; readyText: string; plainText: string; failText?: string; /** It is on the new runtime, but its session did not open. */ onTarget?: boolean }
export interface RuntimeMoveState {
  switching: Record<string, MoveSwitching | undefined>
  result: Record<string, MoveResult | undefined>
  /** A take-back in flight, per agent. */
  cancelling: Record<string, true | undefined>
  /** The runtime the engine last reported for each agent. */
  seen: Record<string, string | undefined>
  /** What the engine's snapshot says its session is doing: opening, broke, or fine. */
  phases: Record<string, MovePhase | undefined>
  /** The agent's own status line at the last observation, kept with it so a failure can say why whatever order things arrive in. */
  reasons: Record<string, string | undefined>
  seq: number
  /** The newest request started for each agent: an older one answering late says nothing. */
  latest: Record<string, number | undefined>
}

export type MovePhase = 'opening' | 'error' | 'ok'

/**
 * What the engine's snapshot says its session is doing, read for a move (Hipster, 17 Dec). Not ready: a setup line
 * ("opening the X session", "Getting X ready for the Oasis, once: ..."), a working agent with no turn running, and, on a
 * runtime that runs a process of its own, an agent with no live process yet. Broke: an error, or a process that stopped or
 * exited. Everything else is fine.
 */
export function movePhase(agent: { status?: string | null; statusReason?: string | null; alive?: boolean | null; turnSince?: number | null }, runtime: string): MovePhase {
  const reason = agent.statusReason || ''
  if (agent.status === 'error') return 'error'
  if (runtime !== 'claude' && /^(stopped|exited)$/i.test(reason)) return 'error'
  if (/^opening the .* session/i.test(reason) || /^getting .* ready for the oasis/i.test(reason)) return 'opening'
  if (agent.status === 'working' && !agent.turnSince) return 'opening'
  if (runtime !== 'claude' && agent.alive === false) return 'opening'
  return 'ok'
}

const failWith = (failText: string | undefined, reason: string | undefined) => `${failText || 'Its session did not open.'}${reason ? ` Its status says: ${reason}` : ''}`

/** An answered move that never shows up on the new runtime stops spinning after this long, counted from the answer. */
export const STALL_MS = 45000

export const EMPTY_MOVE_STATE: RuntimeMoveState = { switching: {}, result: {}, cancelling: {}, seen: {}, phases: {}, reasons: {}, seq: 0, latest: {} }

export type MoveAction =
  | { type: 'start'; agentId: string; seq: number; runtime: string; from: string; label: string; readyText: string; plainText: string; failText?: string }
  | { type: 'done'; agentId: string; seq: number; outcome: 'ready' | 'booked' | 'failed' | 'unsure'; text: string }
  /** The engine's snapshot of the agent arrived: this is the runtime it runs on now. */
  | { type: 'observe'; agentId: string; runtime: string; phase?: MovePhase; /** The agent's own status line, for a failure. */ reason?: string }
  /** The engine answered, yet the agent never showed on the new runtime: say so instead of spinning for good. */
  | { type: 'stall'; agentId: string; seq: number; text: string }
  | { type: 'cancel'; agentId: string; on: boolean }
  | { type: 'clear'; agentId: string }

const without = <T,>(map: Record<string, T | undefined>, key: string): Record<string, T | undefined> => {
  const next = { ...map }
  delete next[key]
  return next
}

export function runtimeMoveReducer(state: RuntimeMoveState, action: MoveAction): RuntimeMoveState {
  switch (action.type) {
    case 'start':
      return {
        ...state,
        seq: Math.max(state.seq, action.seq),
        latest: { ...state.latest, [action.agentId]: action.seq },
        switching: { ...state.switching, [action.agentId]: { seq: action.seq, runtime: action.runtime, from: action.from, label: action.label, readyText: action.readyText, plainText: action.plainText, failText: action.failText } },
        result: without(state.result, action.agentId),
      }
    case 'done': {
      const mine = state.switching[action.agentId]
      if (!mine || mine.seq !== action.seq) return state // an older request answering late
      // booked: the engine's booking is the line (agent.bookedMove); nothing is kept here.
      if (action.outcome === 'booked') return { ...state, switching: without(state.switching, action.agentId), result: without(state.result, action.agentId) }
      // The engine took the command. That is not "ready": the spinner stays until the snapshot shows the agent on the new
      // runtime with its session open (Hipster, 17 Dec).
      let next: RuntimeMoveState
      if (action.outcome === 'ready') next = { ...state, switching: { ...state.switching, [action.agentId]: { ...mine, acked: true } } }
      else next = { ...state, switching: without(state.switching, action.agentId), result: { ...state.result, [action.agentId]: { seq: action.seq, runtime: mine.runtime, from: mine.from, kind: action.outcome, text: action.text, readyText: mine.readyText, plainText: mine.plainText, failText: mine.failText } } }
      const seen = state.seen[action.agentId]
      return seen === undefined ? next : runtimeMoveReducer(next, { type: 'observe', agentId: action.agentId, runtime: seen, phase: state.phases[action.agentId] || 'ok', reason: state.reasons[action.agentId] })
    }
    case 'stall': {
      const mine = state.switching[action.agentId]
      if (!mine || mine.seq !== action.seq) return state
      // The no-show deadline only applies while the target has never appeared: one that is on the new runtime and still opening
      // keeps its spinner (the engine gives the session its own initialize window, then reports an error).
      if (state.seen[action.agentId] === mine.runtime && state.phases[action.agentId] === 'opening') return state
      return { ...state, switching: without(state.switching, action.agentId), result: { ...state.result, [action.agentId]: { seq: mine.seq, runtime: mine.runtime, from: mine.from, kind: 'unsure', text: action.text, readyText: mine.readyText, plainText: mine.plainText, failText: mine.failText } } }
    }
    case 'observe': {
      const phase: MovePhase = action.phase || 'ok'
      const seen = { ...state.seen, [action.agentId]: action.runtime }
      const phases = { ...state.phases, [action.agentId]: phase }
      const reasons = { ...state.reasons, [action.agentId]: action.reason }
      const base = { ...state, seen, phases, reasons }
      const mine = state.switching[action.agentId]
      if (mine) {
        // Landed, answered, and its session open: ready. Its session still opening: keep the spinner. A command the engine
        // has not answered yet: wait for the answer (a refusal may still come).
        if (!(mine.acked && mine.runtime === action.runtime) || phase === 'opening') return base
        const line: MoveResult = phase === 'error'
          ? { seq: mine.seq, runtime: mine.runtime, from: mine.from, kind: 'failed', onTarget: true, text: failWith(mine.failText, action.reason), readyText: mine.readyText, plainText: mine.plainText, failText: mine.failText }
          : { seq: mine.seq, runtime: mine.runtime, from: mine.from, kind: 'ready', text: mine.readyText, readyText: mine.readyText, plainText: mine.plainText, failText: mine.failText }
        return { ...base, switching: without(state.switching, action.agentId), result: { ...state.result, [action.agentId]: line } }
      }
      const old = state.result[action.agentId]
      if (!old) return base
      const put = (r: MoveResult): RuntimeMoveState => ({ ...base, result: { ...state.result, [action.agentId]: r } })
      // A late landing: only an uncertain transport outcome ("no answer yet") turns ready, in words that claim only what the
      // engine confirmed (it is on that runtime; its mode is not claimed). An explicit refusal never becomes ready.
      if (old.kind === 'unsure' && old.runtime === action.runtime) {
        if (phase === 'opening') return base
        return put(phase === 'error' ? { ...old, kind: 'failed', onTarget: true, text: failWith(old.failText, action.reason) } : { ...old, kind: 'ready', text: old.plainText })
      }
      // Ready, then an ordinary error on that same runtime: it did open, so the line is cleared (the agent's own status
      // reports the error); it is not relabelled "did not open".
      if (old.kind === 'ready' && old.runtime === action.runtime && phase === 'error') return { ...base, result: without(state.result, action.agentId) }
      if (old.onTarget && old.runtime === action.runtime && phase !== 'error') return { ...base, result: without(state.result, action.agentId) }
      // Departure: the agent is not where the line says (a ready line for a runtime it left, a refusal that says where it
      // stays once it is elsewhere). The line is dropped for good, not only hidden: a later return must not revive it.
      const stands = old.onTarget ? old.runtime === action.runtime : old.kind === 'ready' ? old.runtime === action.runtime : old.from === action.runtime || (old.kind === 'unsure' && old.runtime === action.runtime)
      return stands ? base : { ...base, result: without(state.result, action.agentId) }
    }
    case 'cancel':
      return { ...state, cancelling: action.on ? { ...state.cancelling, [action.agentId]: true } : without(state.cancelling, action.agentId) }
    case 'clear':
      return { ...state, switching: without(state.switching, action.agentId), result: without(state.result, action.agentId), cancelling: without(state.cancelling, action.agentId) }
  }
}

/**
 * What one agent's panel shows: only its own request and result, and only while the engine's runtime for it agrees with
 * what the line says (a ready line for Gemini is gone when the agent is back on Claude; a refusal that says it stays on
 * Claude is gone once it is not on Claude).
 */
export function moveView(state: RuntimeMoveState, agentId: string, observed?: string): { switching: MoveSwitching | null; result: MoveResult | null; cancelling: boolean } {
  const now = observed ?? state.seen[agentId]
  let result = state.result[agentId] || null
  if (result && now !== undefined) {
    if (result.kind === 'ready' && result.runtime !== now) result = null
    else if (result.kind === 'failed' && !(result.onTarget ? result.runtime === now : result.from === now)) result = null
    else if (result.kind === 'unsure' && result.from !== now && result.runtime !== now) result = null
  }
  return { switching: state.switching[agentId] || null, result, cancelling: Boolean(state.cancelling[agentId]) }
}

// A timeout, or the socket closing after the command went out: the engine may still have done it.
const UNCERTAIN = /did not answer|timed out|timeout| before \w+ finished/i

/** The page's answer from the engine's: a booking, a move, or an error read against the runtime the engine reports now. */
export function settleMove(result: { booked?: boolean } | null | undefined, error: unknown): 'ready' | 'booked' | 'failed' | 'unsure' {
  if (!error) return result?.booked ? 'booked' : 'ready'
  const text = error instanceof Error ? error.message : String(error)
  return UNCERTAIN.test(text) ? 'unsure' : 'failed'
}

// ─── the store: one per page, shared by every Settings mount ───────────────────────────────────────

export interface MoveStore {
  get(): RuntimeMoveState
  dispatch(action: MoveAction): void
  subscribe(listener: () => void): () => void
}

export function createMoveStore(): MoveStore {
  let state = EMPTY_MOVE_STATE
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    dispatch(action) {
      const next = runtimeMoveReducer(state, action)
      if (next === state) return
      state = next
      for (const l of [...listeners]) l()
    },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
  }
}

export const runtimeMoves: MoveStore = createMoveStore()

export interface BeginMove {
  agent: { id: string; name: string; runtime?: string | null }
  /** A replacement for a hand-over already in progress. */
  redirecting?: boolean
  /** The engine advertises owner redirects and turn-end bookings. */
  turnEnd?: boolean
  target: string
  label: string
  /** What the move lands in, for the words ("asks before every write"), or ''. */
  lands: string
  /** The label of the runtime it is on now, for a refusal ("stays on Claude"). */
  fromLabel: string
  call: () => Promise<{ booked?: boolean } | null | undefined>
  describe: (error: unknown) => string
  /** Says a line to him (a notice); the panel's line is the store's. */
  say: (text: string, kind: 'info' | 'error') => void
}

/** Starts a move. Only engines that serialize redirects can accept another pick during a move. */
export function beginMove(store: MoveStore, b: BeginMove): boolean {
  const { agent } = b
  if ((!b.turnEnd && store.get().switching[agent.id]) || store.get().cancelling[agent.id]) return false
  const from = agent.runtime || 'claude'
  const seq = store.get().seq + 1
  const setTo = b.lands ? `, set to: ${b.lands}` : ''
  const plainText = `${agent.name} is on ${b.label} now. Same avatar and home, a fresh session; ready for its next message.`
  const readyText = `${agent.name} is on ${b.label} now${setTo}. Same avatar and home, a fresh session; ready for its next message.`
  const failText = `${agent.name} is on ${b.label}, but its session did not open. Check its status, or take it back to ${b.fromLabel}.`
  store.dispatch({ type: 'start', agentId: agent.id, seq, runtime: b.target, from, label: b.label, readyText, plainText, failText })
  // What is said to him (a notice) is said once, when the move is settled, and only by the newest request for this agent.
  // An uncertain result ("no answer yet") keeps the watch: when the snapshot later shows the agent landed, that is said too.
  const unwatch = store.subscribe(() => {
    const st = store.get()
    if (st.switching[agent.id]?.seq === seq) return
    const r = st.result[agent.id]
    if (st.latest[agent.id] !== seq || !r || r.seq !== seq) { unwatch(); return }
    if (r.kind === 'unsure') return
    unwatch()
    const seenNow = st.seen[agent.id]
    if (r.kind === 'ready' && (seenNow === undefined || seenNow === b.target)) b.say(r.text, 'info')
    else if (r.kind === 'failed' && (seenNow === undefined || (r.onTarget ? seenNow === b.target : seenNow === from))) b.say(r.text, 'error')
  })
  const finish = (result: { booked?: boolean } | null | undefined, error: unknown) => {
    const alreadyMoving = error && /is moving now: ask again/i.test(b.describe(error))
    const outcome = alreadyMoving ? 'unsure' : settleMove(result, error)
    const text = outcome === 'booked' ? (b.redirecting
      ? `You picked ${b.label} for ${agent.name}${b.lands ? ` (${b.lands})` : ''}.`
      : `${agent.name} moves to ${b.label} ${b.turnEnd ? 'when this turn ends' : 'at its next pause'}${setTo}.`)
      : outcome === 'ready' ? readyText
        : alreadyMoving ? `${agent.name} is already moving. Waiting for the engine to confirm the runtime.`
        : outcome === 'unsure' ? `No answer yet from the engine: ${agent.name} may still be moving to ${b.label}. This line updates when it has.`
          : b.turnEnd ? `Runtime switch failed: ${b.describe(error)}.`
          : `Runtime switch failed: ${b.describe(error)}. ${agent.name} stays on ${b.fromLabel}.`
    store.dispatch({ type: 'done', agentId: agent.id, seq, outcome, text })
    if (outcome === 'booked' && store.get().latest[agent.id] === seq) b.say(text, 'info')
    // The deadline belongs to the request, not to a mounted panel: leaving Settings and coming back does not restart it.
    if (outcome === 'ready') setTimeout(() => store.dispatch({ type: 'stall', agentId: agent.id, seq, text: `${agent.name} has not shown up on ${b.label} yet. This line updates when it does.` }), STALL_MS)
  }
  let started: Promise<{ booked?: boolean } | null | undefined>
  try { started = b.call() } catch (error) { started = Promise.reject(error) }
  started.then(result => finish(result, null), error => finish(null, error))
  return true
}

/** Takes a booking back: busy for this agent only. */
export function beginCancel(store: MoveStore, agentId: string, call: () => Promise<unknown>, onError: (error: unknown) => void): boolean {
  if (store.get().cancelling[agentId]) return false
  store.dispatch({ type: 'cancel', agentId, on: true })
  let started: Promise<unknown>
  try { started = call() } catch (error) { started = Promise.reject(error) }
  started.catch(onError).finally(() => store.dispatch({ type: 'cancel', agentId, on: false }))
  return true
}
