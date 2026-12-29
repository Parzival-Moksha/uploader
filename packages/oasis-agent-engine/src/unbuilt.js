// A saved agent that cannot be built again. The start used to die on one, and the list on disk then held only those before
// it (Hacker, 26 Dec): now a stand-in stands in its place, says why, runs nothing, and carries its saved entry word for
// word through every save, so a repair of the file, or of the engine, brings the agent back.
import crypto from 'node:crypto';
import os from 'node:os';
import { Agent } from './agent.js';
import { STATUS } from './normalize.js';

const text = (v) => (typeof v === 'string' && v.trim() ? v : null);

/** What may be asked about a stand-in: that it goes for good (kill), and what only reads. Everything else is refused with its reason. */
const READS = new Set(['kill', 'history', 'olderHistory', 'getCharacter', 'moveOffers', 'inbox', 'wakeStatus']);

export class UnbuiltAgent extends Agent {
  /** entry: what stood in the file, whatever it is. ids, sessions: those already taken by agents that came back. */
  constructor(entry, why, hub, { ids = new Set(), sessions = new Set(), at = 0 } = {}) {
    const e = entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : {};
    const own = text(e.id) && !ids.has(e.id) ? e.id : null;
    const session = own && text(e.sessionId) && !sessions.has(e.sessionId) ? e.sessionId : null;
    super({
      id: own || `agent-saved-${crypto.createHash('sha256').update(`${at} ${JSON.stringify(entry)}`).digest('hex').slice(0, 10)}`,
      name: (text(e.name) || 'An agent without a name').slice(0, 80), cwd: text(e.cwd) || os.homedir(),
      ...(session ? { sessionId: session, ...(text(e.identity) ? { identity: e.identity } : {}) } : {}),
    }, hub);
    this.unbuilt = String(why || 'unknown reason').slice(0, 300);
    this.saved = entry;
    this.savedRuntime = text(e.runtime);
    this.status = STATUS.ERROR;
    this.statusReason = `could not start: ${this.unbuilt}`;
  }

  snapshot() { return { ...super.snapshot(), ...(this.savedRuntime ? { runtime: this.savedRuntime } : {}), unbuilt: true }; }

  rosterEntry() { return this.saved; }

  refusal() { return `${this.name} could not start: ${this.unbuilt}. What was saved of it is kept as it is`; }

  start() {}
  rest() {}
  kill() {}
  setStatus() {}
  persist() {}
  oweCarryOn() {}
  async send() { throw new Error(this.refusal()); }
  async flushLeftovers() { return { resumed: false, delivered: 0 }; }
}

/** Why this command is not for this agent, or null. */
export const unbuiltRefusal = (agent, cmd) => (agent?.unbuilt && !READS.has(cmd) ? agent.refusal() : null);

/**
 * Why an agent saved with this app cannot come back here, or null. apps: those this engine can run besides Claude. After a
 * step back to an older engine, one it does not know came back as a Claude agent and the next save dropped its app (Merge
 * Goat, 26 Dec). No app named is Claude, as ever.
 */
export function unknownApp(runtime, apps) {
  if (runtime == null || runtime === '' || runtime === 'claude' || (typeof runtime === 'string' && Object.hasOwn(apps, runtime))) return null;
  return `this engine does not know the app ${JSON.stringify(runtime).replace(/\s+/g, ' ').slice(0, 60)}`;
}

/**
 * One saved entry back as an agent: make(entry) builds it. One that cannot be built, or that could not be shown or saved
 * afterwards, becomes a stand-in; so does one without an id or a folder, with a name that is no text, and a second one with the same id.
 */
export function agentFromSaved(entry, make, hub, { agents, at = 0 } = {}) {
  const standIn = (why) => new UnbuiltAgent(entry, why, hub, { ids: new Set(agents.keys()), sessions: new Set([...agents.values()].map((a) => a.sessionId).filter(Boolean)), at });
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return standIn('its saved entry is no agent');
  if (!text(entry.id)) return standIn('its saved entry has no id');
  if (agents.has(entry.id)) return standIn('another saved agent has the same id');
  // Finding an agent by name reads everybody's: one that is no text would cost those behind it in the list (none at all does no harm).
  if (entry.name != null && typeof entry.name !== 'string') return standIn('its saved name is no text');
  if (!text(entry.cwd)) return standIn('its saved entry names no folder');
  try {
    const agent = make(entry);
    JSON.stringify([agent.rosterEntry(), agent.snapshot()]);
    return agent;
  } catch (e) { return standIn(e?.message || String(e)); }
}
