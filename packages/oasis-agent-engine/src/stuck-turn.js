// ░▒▓ STUCK-TURN WATCHDOG — a turn that stays open with nothing happening is told to Anorak, once ▓▒░
// The owner, 21 Dec 13:27 (via Anorak): "i want u to be pinged if the watcher detects 15+min hang".
// What happened (Pirate, Antigravity, 21 Dec): at 00:39:54 a PowerShell Invoke-WebRequest without -UseBasicParsing
// went to the background as a task; Pirate's reply was done at 00:40:44, but the task never exited, so Antigravity kept
// the prompt open for 9 h 47 min until a hand Interrupt at 10:27:46, and two of the owner's messages waited all night.
//
// Zero tokens, all engine-side: it reads the events the engine already emits and the agents' own state once a minute.
//   activity   any turn event (text, tool start or end, helper progress) and every line the runtime writes during the
//              turn (Claude's stream, ACP's session/update: thoughts and terminal output too); see touch()
//   alert when a turn runs and
//     - nothing happened for 15 min (a turn waiting on the owner's permission answer is not hung), or
//     - nothing happened for 5 min, its reply text came after a tool that is still open, and a message of the owner's
//       waits (Pirate's shape), or
//     - a message of the owner's has waited 60 min, even during a queued or running heavy job.
//   With no turn running, an owner's message waiting 60 min is told too (a turn that never starts).
// One alert per stuck turn (per waiting message when no turn runs), never repeated. Nothing is interrupted: Anorak looks
// and decides. OASIS_STUCK_TURN_WATCH=0 turns it off; it runs on the real engine (4530) or with =1.

import { fromWords, readOriginLine } from './origin.js';
import { heavyJobs, heavyOwners } from './heavy-jobs.js';

export const SILENT_MS = 15 * 60_000;
export const SILENT_AFTER_REPLY_MS = 5 * 60_000;
export const OWNER_WAIT_MS = 60 * 60_000;

/** Turn events that count as something happening (status lines do not: a queued message changes the status). */
const ACTIVE_KINDS = new Set(['text', 'text.delta', 'tool.start', 'tool.end', 'subagent.start', 'subagent.progress', 'subagent.end', 'todo', 'thinking']);

/** "9h 47m", "14m", "40s". */
export function span(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** Who a waiting message is from: what user.sent said, else its origin line; unknown is not counted as his. */
function fromOf(seen, uuid, text) {
  if (seen && seen.has(uuid)) return seen.get(uuid);
  const st = readOriginLine(text || '');
  return st ? fromWords(st.words) : null;
}

/**
 * The state of one agent the check needs, read from the agent itself (agent.js or hermes.js): pure, tested.
 * -> { turnRunning, turnSince, waitingOnOwner, waiting: [{ uuid, sentAt, owner }] }
 */
export function agentView(agent, seenFrom) {
  const waiting = [];
  for (const [uuid, p] of agent?.pendingUser || []) {
    if (!p || typeof p.sentAt !== 'number') continue;
    const from = fromOf(seenFrom, uuid, p.text);
    waiting.push({ uuid, sentAt: p.sentAt, owner: from?.kind === 'owner' });
  }
  const asks = agent?.permissions instanceof Map ? [...agent.permissions.values()].filter((r) => !r?.synthetic).length : 0;
  return { turnRunning: agent?.turnRunning === true, turnSince: typeof agent?.turnSince === 'number' ? agent.turnSince : null, waitingOnOwner: asks > 0, waiting };
}

/**
 * Is this agent stuck now? Pure: tested.
 * @param {{ turnRunning: boolean, turnSince: number|null, waitingOnOwner: boolean, waiting: {uuid: string, sentAt: number, owner: boolean}[] }} view
 * @param {{ lastActivityAt?: number, textAt?: number|null, openTools?: Map<string, {name: string, at: number}> }} turn
 * @returns {null | { key: string, rule: 'silent' | 'silent-after-reply' | 'owner-wait', turnAgeMs: number|null, silentMs: number|null, openTools: {name: string, ms: number}[], ownerWaiting: number, oldestOwnerMs: number|null, oldestOwnerAt: number|null, textAgoMs: number|null }}
 */
export function checkStuck(agentId, view, turn = {}, now = Date.now(), limits = {}) {
  const silentLimit = limits.silentMs ?? SILENT_MS;
  const afterReplyLimit = limits.afterReplyMs ?? SILENT_AFTER_REPLY_MS;
  const ownerLimit = limits.ownerWaitMs ?? OWNER_WAIT_MS;
  const owners = view.waiting.filter((w) => w.owner).sort((a, b) => a.sentAt - b.sentAt);
  const oldestOwnerMs = owners.length ? now - owners[0].sentAt : null;
  const tools = [...(turn.openTools || new Map()).values()];
  let rule = null;
  let silentMs = null;
  const running = view.turnRunning && typeof view.turnSince === 'number';
  if (running) {
    const last = Math.max(view.turnSince, turn.lastActivityAt || 0);
    silentMs = now - last;
    // A reply that came after a tool that is still open: the turn's work looks done, only the tool holds it.
    const replyAfterOpenTool = typeof turn.textAt === 'number' && turn.textAt >= view.turnSince && tools.some((t) => t.at <= turn.textAt);
    if (!view.waitingOnOwner && silentMs >= silentLimit) rule = 'silent';
    else if (!view.waitingOnOwner && silentMs >= afterReplyLimit && replyAfterOpenTool && owners.length) rule = 'silent-after-reply';
  }
  // This deadline takes precedence even when the silence limit was reached first.
  if (oldestOwnerMs !== null && oldestOwnerMs >= ownerLimit) rule = 'owner-wait';
  if (!rule) return null;
  // One alert per stuck turn; with no turn running, one per oldest waiting message of his.
  const key = running ? `${agentId}@${view.turnSince}` : `${agentId}#${owners[0].uuid}`;
  return {
    key,
    rule,
    turnAgeMs: running ? now - view.turnSince : null,
    silentMs,
    openTools: tools.map((t) => ({ name: t.name, ms: now - t.at })),
    ownerWaiting: owners.length,
    oldestOwnerMs,
    oldestOwnerAt: owners[0]?.sentAt ?? null,
    textAgoMs: running && typeof turn.textAt === 'number' && turn.textAt >= view.turnSince ? now - turn.textAt : null,
  };
}

const RULE_WORDS = {
  silent: (s) => `nothing has happened in it for ${span(s.silentMs)}`,
  'silent-after-reply': (s) => `its reply came after a tool that is still open, nothing has happened in ${span(s.silentMs)}, and a message of the owner's waits`,
  'owner-wait': (s) => `a message of the owner's has waited ${span(s.oldestOwnerMs)}`,
};

/** The alert as Anorak reads it: plain lines, no tokens spent. Pure: tested. */
export function alertText(agent, s, job) {
  const who = `${agent?.name || agent?.id || 'an agent'} (${agent?.runtime || 'claude'}${agent?.label && agent.label !== agent.runtime ? `, ${agent.label}` : ''})`;
  const lines = [`Stuck-turn watchdog: ${who}, agent id ${agent?.id || '?'}.`];
  if (job) {
    const name = agent.name || agent.id;
    const ahead = job.ahead === 1 ? '1 job' : `${job.ahead} jobs`;
    if (job.running) lines.push(`${name} has a heavy job running.`);
    else if (job.hasAfter) lines.push(`${name} waits in the heavy line with ${ahead} ahead by ticket order. Jobs can defer to others.`);
    else if (job.ahead) lines.push(`${name} waits in the heavy line behind ${ahead}.`);
    else lines.push(`${name} is first in the heavy line.`);
    lines.push(`The owner's message has been waiting since ${new Date(s.oldestOwnerAt).toTimeString().slice(0, 5)}.`);
  } else lines.push(`Why: ${RULE_WORDS[s.rule](s)}.`);
  if (s.turnAgeMs !== null) lines.push(`Turn open ${span(s.turnAgeMs)}; silent ${span(s.silentMs)}.`);
  else lines.push('No turn is running: the waiting message has not been taken up.');
  lines.push(s.openTools.length ? `Open tools: ${s.openTools.slice(0, 6).map((t) => `${t.name} (${span(t.ms)})`).join(', ')}${s.openTools.length > 6 ? `, and ${s.openTools.length - 6} more` : ''}.` : 'Open tools: none the engine saw.');
  if (s.textAgoMs !== null) lines.push(`Reply text streamed ${span(s.textAgoMs)} ago.`);
  lines.push(s.ownerWaiting ? `Owner messages waiting: ${s.ownerWaiting}, the oldest ${span(s.oldestOwnerMs)}.` : 'Owner messages waiting: none.');
  lines.push('Nothing was interrupted: look and decide (Interrupt is in its thread). This turn will not be reported again.');
  return lines.join('\n');
}

export class StuckTurnWatch {
  /**
   * @param {{ agents: () => Iterable<any>, notify: (agent: any, text: string, s: any) => void, log?: (m: string) => void,
   *           now?: () => number, everyMs?: number, limits?: object, lockDirs?: string[] }} o
   */
  constructor({ agents, notify, log = () => {}, now = Date.now, everyMs = 60_000, limits = {}, lockDirs }) {
    this.agents = agents;
    this.notify = notify;
    this.log = log;
    this.now = now;
    this.everyMs = everyMs;
    this.limits = limits;
    this.lockDirs = lockDirs;
    this.turns = new Map(); // agentId -> { lastActivityAt, textAt, openTools: Map<toolUseId, {name, at}> }
    this.seenFrom = new Map(); // uuid -> from, from user.sent
    this.told = new Map(); // alert key -> when
    this.timer = null;
  }

  turnOf(agentId) {
    let t = this.turns.get(agentId);
    if (!t) this.turns.set(agentId, (t = { lastActivityAt: 0, textAt: null, openTools: new Map() }));
    return t;
  }

  /** Something happened in this agent's runtime (a line on its stream, an ACP update). */
  touch(agentId, at = this.now()) {
    if (agentId) this.turnOf(agentId).lastActivityAt = at;
  }

  /** Every event the engine emits (index.js hub.emit). */
  onEvent(event) {
    if (!event || !event.agentId || event.history) return;
    const { agentId, kind } = event;
    const at = typeof event.ts === 'number' ? event.ts : this.now();
    if (kind === 'user.sent') {
      if (typeof event.uuid === 'string' && event.from) {
        this.seenFrom.set(event.uuid, event.from);
        if (this.seenFrom.size > 2000) this.seenFrom.delete(this.seenFrom.keys().next().value);
      }
      return;
    }
    if (kind === 'user.consumed') { this.seenFrom.delete(event.uuid); return; }
    if (kind === 'turn.end' || kind === 'exit' || kind === 'removed' || kind === 'thread') {
      const t = this.turns.get(agentId);
      if (t) { t.openTools.clear(); t.textAt = null; }
      if (kind === 'removed') this.turns.delete(agentId);
      return;
    }
    if (!ACTIVE_KINDS.has(kind)) return;
    const t = this.turnOf(agentId);
    t.lastActivityAt = at;
    if (kind === 'tool.start' && typeof event.toolUseId === 'string') {
      t.openTools.set(event.toolUseId, { name: String(event.name || 'tool').slice(0, 60), at });
      if (t.openTools.size > 200) t.openTools.delete(t.openTools.keys().next().value);
    } else if (kind === 'tool.end' && typeof event.toolUseId === 'string') {
      t.openTools.delete(event.toolUseId);
    } else if ((kind === 'text' || kind === 'text.delta') && !event.parentToolUseId) {
      t.textAt = at;
    }
  }

  overdue(agent, now) {
    try { return checkStuck(agent.id, agentView(agent, this.seenFrom), this.turns.get(agent.id) || {}, now, this.limits); }
    catch { return null; }
  }

  /** One pass: every agent, at most one alert per stuck turn. -> the alerts sent. */
  async check() {
    const now = this.now();
    const sent = [];
    const live = new Set();
    const due = new Map();
    for (const agent of this.agents()) {
      // Only the engine's own agents (a watched session in another window is not its to judge).
      if (!agent?.id || agent.kind !== 'owned') continue;
      const s = this.overdue(agent, now);
      if (!s) continue;
      live.add(s.key);
      if (this.told.has(s.key)) continue;
      due.set(agent.id, { agent, s });
    }
    // Waiting and running are both work. Don't touch the silence clock or mark an
    // alert as sent: a hang after the wrapper exits must be eligible immediately.
    const report = (agent, s, job = null) => {
      this.told.set(s.key, now);
      const text = alertText(agent, s, job);
      this.log(`stuck-turn: ${agent.name || agent.id}: ${s.rule}, turn ${s.turnAgeMs === null ? 'not running' : span(s.turnAgeMs)}, silent ${s.silentMs === null ? '-' : span(s.silentMs)}, owner waiting ${s.ownerWaiting}`);
      try { this.notify(agent, text, s); } catch (e) { this.log(`stuck-turn: alert not sent (${e.message})`); }
      sent.push(s);
    };
    const jobs = due.size ? heavyJobs(due, this.lockDirs) : [];
    const pending = new Set(jobs.map(job => job.agent));
    // A real hang elsewhere never waits for a Windows process lookup.
    for (const [id, { agent, s }] of due) if (!pending.has(id)) report(agent, s);
    if (pending.size) {
      const busy = await heavyOwners(jobs);
      for (const agent of this.agents()) {
        if (!pending.has(agent?.id) || !due.has(agent.id)) continue;
        // The lookup can yield to activity, a new turn or removal.
        const s = this.overdue(agent, now);
        if (!s || s.key !== due.get(agent.id).s.key || this.told.has(s.key)) continue;
        const job = busy.get(agent.id);
        if (!job || s.rule === 'owner-wait') report(agent, s, job);
      }
    }
    // A key no longer stuck (the turn ended, the message was taken) is forgotten after a day; the same turn never repeats
    // while it stays stuck.
    for (const [key, at] of this.told) if (!live.has(key) && now - at > 24 * 3600_000) this.told.delete(key);
    return sent;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.checking) return;
      this.checking = this.check().catch(e => this.log(`stuck-turn: ${e.message}`)).finally(() => { this.checking = null; });
    }, this.everyMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
