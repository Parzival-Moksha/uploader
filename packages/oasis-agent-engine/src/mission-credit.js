// ░▒▓ MISSION CREDIT — which mission an agent works on, and the ledger of who spent what on which ▓▒░
// The owner (7 Dec 2026): "accounting for tokens, accounting for worked time". Design: docs/research/2026-12-07_mission-credit-ledger.md
// (Morrow; Citizens read it). Two small parts:
//   MissionState: the mission each agent is on now, by agent id (never by name), kept in a small file so an engine restart
//     does not drop it. It is set by the mission a message carries (the page, say.mjs --mission), inherited from the
//     sending agent through the chain ('chain'), or declared by the agent itself (me.mjs mission: 'said'). Since 14 Dec
//     (the owner's yes, mindcraft-direct-work-credit) a mission is no longer sticky: each message the agent takes in
//     decides (take(), creditIntent()), and an order or an agent's message with no link to a mission is Direct work
//     (mission null). A mission whose file is gone or finished credits no new work.
//   Ledger: one JSON line per credited span in data/work-ledger/YYYY-MM-DD.jsonl (local day of the span's end), append
//     only. Sums are reads, never recounts.
import fs from 'node:fs';
import path from 'node:path';

/** The mission id: the file's stem ("2026-12-07_fuel-until-tuesday.md" -> "2026-12-07_fuel-until-tuesday"). */
export function missionStem(file) {
  // A full path is fine (me.mjs mission C:/7c_oasis/docs/questions/x.md): only its last part is the id (Citizens' note).
  const base = String(file || '').trim().split(/[\\/]/).pop() || '';
  return base.replace(/\.md$/i, '');
}
const OK_STEM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;
export const validStem = (s) => typeof s === 'string' && OK_STEM.test(s);
/** Changes of mission kept per agent for the mid-turn split. */
const MAX_CHANGES = 32;
/** How long an agent's question to another stays open for the answer to count as a reply (MissionState.noteAsked). */
const ASKED_MS = 24 * 3600 * 1000;
const ASKED_MAX = 1000;
/** A change this close after a turn's start counts from its start (MissionState.between). */
const START_EDGE_MS = 250;

/**
 * The mid-turn split (Morrow, 8 Dec): a span whose mission changed partway becomes one line per piece. Time and
 * inference are shared by each piece's part of the wall time, the remainder going to the last so the sums stay exact.
 * Tokens follow the turn's own API calls when known (`calls`: [{ t, in, out, cacheRead, cacheWrite }] from Claude's
 * stream, each counted in the piece where it ended): the turn's totals are shared in the calls' proportions, exact when
 * the calls add up to them. A field with no calls to go by is shared by wall time, and then the tokens are marked
 * estimated (`tokensEstimated`). `line`: the span as AgentHours books it; `pieces`: MissionState.between(). Each piece
 * ends at its own time, so a turn across midnight books each part on its own day.
 * @param {Record<string, any>} line
 * @param {Array<{ mission: string | null, how: string, from: number, to: number }>} pieces
 * @param {Array<Record<string, number>> | null} [calls]
 * @returns {Array<Record<string, any>>}
 */
export function splitSpan(line, pieces, calls = null) {
  const parts = (pieces || []).filter((p) => p.to > p.from);
  if (parts.length < 2) return [{ ...line, ...(parts[0] ? { mission: parts[0].mission, how: parts[0].how } : {}) }];
  const wall = parts.reduce((s, p) => s + (p.to - p.from), 0);
  const share = (total, f, left, last) => (last ? left : Math.max(0, Math.min(left, Math.round(total * f))));
  // The calls' tokens per piece and per field, and each field's sum over the calls.
  const fields = line.tokens ? Object.keys(line.tokens).filter((k) => typeof line.tokens[k] === 'number') : [];
  const perPiece = parts.map(() => Object.fromEntries(fields.map((k) => [k, 0])));
  const callSum = Object.fromEntries(fields.map((k) => [k, 0]));
  const known = Array.isArray(calls) && calls.length > 0 && fields.length > 0;
  if (known) {
    for (const c of calls) {
      let i = parts.findIndex((p) => c.t <= p.to);
      if (i < 0) i = parts.length - 1;
      for (const k of fields) if (typeof c[k] === 'number') { perPiece[i][k] += c[k]; callSum[k] += c[k]; }
    }
  }
  const byCalls = (k) => known && callSum[k] > 0;
  // Exact when every field is zero, or follows calls that add up to it.
  const exact = fields.every((k) => line.tokens[k] === 0 || (byCalls(k) && callSum[k] === line.tokens[k]));
  let msLeft = line.ms;
  let inferLeft = line.inferMs ?? null;
  const tokLeft = line.tokens ? { ...line.tokens } : null;
  return parts.map((p, i) => {
    const last = i === parts.length - 1;
    const f = (p.to - p.from) / wall;
    const ms = share(line.ms, f, msLeft, last); msLeft -= ms;
    let inferMs = null;
    if (inferLeft != null) { inferMs = share(line.inferMs, f, inferLeft, last); inferLeft -= inferMs; }
    let tokens = null;
    if (tokLeft) {
      tokens = {};
      for (const [k, v] of Object.entries(line.tokens)) {
        if (typeof v !== 'number') { tokens[k] = v; continue; }
        tokens[k] = share(v, byCalls(k) ? perPiece[i][k] / callSum[k] : f, tokLeft[k], last); tokLeft[k] -= tokens[k];
      }
    }
    return { ...line, end: p.to, ms, ...(inferMs != null ? { inferMs } : {}), tokens, ...(tokens && !exact ? { tokensEstimated: true } : {}), part: `${i + 1}/${parts.length}`, mission: p.mission, how: p.how };
  });
}

export class MissionState {
  /**
   * @param {{ file?: string | null, fileStatus?: ((stem: string) => 'live' | 'done' | 'missing') | null }} o
   * fileStatus: what the mission's file says (mission-wake.js missionFileStatus); without it every mission is live.
   */
  constructor(o = {}) {
    this.file = o.file || null;
    this.fileStatus = typeof o.fileStatus === 'function' ? o.fileStatus : null;
    /** `${from}>${to}` -> { mission, at }: the mission an agent was on when it last wrote to another (in memory). */
    this.asked = new Map();
    /** agentId -> { mission, how, at } */
    this.byAgent = new Map();
    /**
     * agentId -> the last changes of its mission, oldest first: { at, mission (null = none), how, prev } with prev the
     * value before it. In memory only, for the mid-turn split: a turn ends minutes after it began, never across a restart.
     */
    this.changes = new Map();
    if (this.file) this.load();
  }
  /** Note a change of an agent's mission (only a different mission is a change; a new `how` is not). */
  noteChange(agentId, prev, next, at) {
    if ((prev?.mission ?? null) === (next?.mission ?? null)) return;
    let list = this.changes.get(agentId);
    if (!list) this.changes.set(agentId, (list = []));
    list.push({ at, mission: next?.mission ?? null, how: next?.how ?? 'none', prev: prev ? { mission: prev.mission, how: prev.how } : null });
    list.sort((a, b) => a.at - b.at);
    if (list.length > MAX_CHANGES) list.splice(0, list.length - MAX_CHANGES);
  }
  /** The mission an agent was on at time `t` ({ mission, how } or null), from its changes; with none known, the one now. */
  at(agentId, t) {
    const list = this.changes.get(agentId) || [];
    if (!list.length) return this.get(agentId);
    let last = null;
    for (const c of list) {
      if (c.at > t) return last ? (last.mission ? { mission: last.mission, how: last.how } : null) : c.prev;
      last = c;
    }
    return last.mission ? { mission: last.mission, how: last.how } : null;
  }
  /**
   * The missions in force from `from` to `to`, oldest first: [{ mission, how, from, to }] (mission null = none). One
   * piece when nothing changed in between; a change at either edge does not cut.
   */
  between(agentId, from, to) {
    // A message taken in when its turn starts can be noted a moment after the turn's own start (the CLI starts the next
    // turn before the engine has read the last one's end): a change within its first quarter second is the turn's own.
    const edge = Math.min(START_EDGE_MS, Math.max(0, (to - from) / 2));
    const inside = (this.changes.get(agentId) || []).filter((c) => c.at > from + edge && c.at < to);
    const piece = (v, a, b) => ({ mission: v?.mission ?? null, how: v?.mission ? (v.how || 'none') : 'none', from: a, to: b });
    if (!inside.length) return [piece(this.at(agentId, to), from, to)];
    const out = [];
    let cur = this.at(agentId, from + edge);
    let start = from;
    for (const c of inside) {
      out.push(piece(cur, start, c.at));
      cur = c.mission ? { mission: c.mission, how: c.how } : null;
      start = c.at;
    }
    out.push(piece(cur, start, to));
    // A → A (a change and its undo inside one turn) is one piece.
    return out.reduce((acc, p) => { const prev = acc[acc.length - 1]; if (prev && prev.mission === p.mission) prev.to = p.to; else acc.push(p); return acc; }, []);
  }
  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      let dropped = 0;
      for (const [id, v] of Object.entries(raw || {})) {
        if (!v || !validStem(v.mission)) continue;
        // A restart does not bring back a mission that is finished or gone (14 Dec): its next work would book there.
        if (!this.live(v.mission)) { dropped += 1; continue; }
        this.byAgent.set(id, { mission: v.mission, how: v.how || 'said', at: v.at || 0 });
      }
      if (dropped) this.save();
    } catch { /* none yet */ }
  }
  /** 'live' | 'done' | 'missing' for a stem; 'live' when nobody can tell. Never throws. */
  statusOf(stem) {
    if (!this.fileStatus) return 'live';
    try { const v = this.fileStatus(stem); return v === 'done' || v === 'missing' ? v : 'live'; } catch { return 'live'; }
  }
  live(stem) { return validStem(stem) && this.statusOf(stem) === 'live'; }
  save() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.byAgent)));
      fs.renameSync(tmp, this.file);
    } catch { /* the ledger works from memory meanwhile */ }
  }
  get(agentId) { return this.byAgent.get(agentId) || null; }
  /**
   * Set (a stem) or clear ('none' / null). how: 'message' | 'chain' | 'said'. Returns the stored value. `noteAt`: when the
   * change is noted for the mid-turn split, if not `at` (a put-back keeps its old `at` but happens now).
   */
  set(agentId, mission, how = 'said', at = Date.now(), noteAt = at) {
    if (!agentId) return null;
    const prev = this.get(agentId);
    if ((mission === null || mission === 'none') && !prev) return null;
    if (mission === null || mission === 'none') { this.byAgent.delete(agentId); this.noteChange(agentId, prev, null, noteAt); this.save(); return null; }
    const stem = missionStem(mission);
    if (!validStem(stem)) return null;
    const v = { mission: stem, how, at };
    this.byAgent.set(agentId, v);
    this.noteChange(agentId, prev, v, noteAt);
    this.save();
    return v;
  }
  /**
   * The agent took a message in (the CLI echoed it, or its turn ended with it; agent.js takeMessage): what it was sent
   * as (creditIntent) decides what the work from here counts on (the owner's yes of 14 Dec, mindcraft-direct-work-credit).
   * - It carries a mission: that one ('message'), if its file is there; a link to no file is Direct. 'none' is Direct.
   * - From the owner with no link: a new order, Direct.
   * - From an agent with no link: on the target's own mission, or a reply to what the target asked it on its mission
   *   (noteAsked), a continuation (no change); else the sender's mission
   *   as it was when it wrote, one hop ('chain', marked as inferred) when the sender said it or was sent it and it is
   *   still live; else Direct. (The old brake, an agent on its own mission is not moved, is gone: that brake is what
   *   kept a stale mission collecting a review it never asked for.)
   * - A named sender's notice (a watcher) continues what the agent is on.
   * A mission whose file is finished or gone never stays on through any of these. `noteAt`: when the change takes
   * effect for the mid-turn split (the start of the turn that takes it, or the moment a running turn took it in).
   * Returns the stored value.
   */
  /**
   * An agent on a mission writes to another (index.js send): the answer that comes back is a reply on that mission, even
   * from an agent that is on Direct or on another mission by then (Merge Goat on 85ed3d98: a HOLD from a reviewer that
   * juggles many senders must not move the author's fix work to Direct). `carried`: the mission the message carries.
   */
  noteAsked(fromId, toId, carried, at = Date.now()) {
    if (!fromId || !toId || fromId === toId) return;
    const link = typeof carried === 'string' && carried && carried !== 'none' ? missionStem(carried) : null;
    const m = link && validStem(link) ? link : this.get(fromId)?.mission;
    const key = `${fromId}>${toId}`;
    this.asked.delete(key);
    if (!m) return;
    this.asked.set(key, { mission: m, at });
    if (this.asked.size > ASKED_MAX) this.asked.delete(this.asked.keys().next().value);
  }
  take(agentId, intent, at = Date.now(), noteAt = at) {
    if (!agentId || !intent || typeof intent !== 'object') return this.get(agentId);
    const now = this.get(agentId);
    const mine = now && this.live(now.mission) ? now : null;
    const direct = () => this.set(agentId, null, 'none', at, noteAt);
    if (typeof intent.carried === 'string' && intent.carried) {
      if (intent.carried === 'none') return direct();
      const stem = missionStem(intent.carried);
      if (!validStem(stem) || this.statusOf(stem) === 'missing') return direct();
      return this.set(agentId, stem, 'message', at, noteAt);
    }
    if (intent.from === 'agent') {
      const s = intent.sender && validStem(intent.sender.mission) ? intent.sender : null;
      if (s && mine && s.mission === mine.mission) return mine;
      // A reply to what it asked on its own mission continues it, whatever the replier is on now.
      const asked = intent.id ? this.asked.get(`${agentId}>${intent.id}`) : null;
      if (mine && asked && asked.mission === mine.mission && at - asked.at <= ASKED_MS) return mine;
      if (s && s.how !== 'chain' && this.live(s.mission)) return this.set(agentId, s.mission, 'chain', at, noteAt);
      return direct();
    }
    if (intent.from === 'sender') return mine || direct();
    return direct();
  }
}

/**
 * What a message means for its target's credit, fixed when it is sent and kept with it (in the journal, so a restart
 * keeps it) until the target takes it in (MissionState.take). Plain data. `senderState`: the sending agent's mission
 * now ({ mission, how } or null). Returns null (no change: the schedule, the engine's own notices, an unverified post)
 * or { carried } | { from: 'owner' | 'sender' } | { from: 'agent', sender }.
 * @param {{ kind?: string, id?: string, [k: string]: unknown } | null | undefined} origin
 * @param {string | null | undefined} carried
 * @param {{ mission: string, how?: string, at?: number } | null} [senderState]
 */
export function creditIntent(origin, carried, senderState = null) {
  const kind = origin?.kind;
  if (kind !== 'owner' && kind !== 'agent' && kind !== 'sender') return null;
  const link = typeof carried === 'string' && carried.trim() ? carried.trim() : null;
  if (link) return { carried: link === 'none' ? 'none' : missionStem(link), from: kind };
  if (kind === 'agent') return { from: 'agent', ...(origin?.id ? { id: String(origin.id) } : {}), sender: senderState && validStem(senderState.mission) ? { mission: senderState.mission, how: senderState.how || 'said' } : null };
  return { from: kind };
}

const two = (n) => String(n).padStart(2, '0');
export const localDayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

/** Priority of a mission (ease × impact × urgency ÷ 125) read from its file's `score:` line, else null. */
export function priorityFromFile(text) {
  const head = String(text || '').replace(/^﻿/, '').split(/\r?\n\r?\n/)[0] || '';
  const m = /^score:\s*(.*)$/im.exec(head);
  if (!m) return null;
  const n = {};
  for (const x of m[1].matchAll(/(ease|impact|urgency)\s*(\d)/g)) n[x[1]] = Number(x[2]);
  return n.ease && n.impact && n.urgency ? Math.round((n.ease * n.impact * n.urgency) / 125 * 100) / 100 : null;
}
/** The multiplier the owner set: ten times the priority, never under 1. */
export const multiplierOf = (priority) => Math.max(1, Math.round((Number.isFinite(priority) ? Math.max(0, priority) : 0) * 10 * 100) / 100);

// ─── An agent lowers its own valor (me.mjs valor; the owner's spec of 7 Dec: "agents may set their own valor lower
// when they messed up"). The book is data/mission-valor.local.json, which the page server writes for the owner's slider
// (src/lib/village/mission-valor.ts holds the same rules; a twin test keeps them equal). The engine writes only an
// agent's own lowering, read fresh and renamed into place, so the window for a race with the page is a few ms.
export const VALOR_MAX = 3;
export const VALOR_DEFAULT = 1;
const VALOR_LOG_MAX = 2000;
/** 0..3 in steps of 0.1; anything else is the default (mission-xp.ts clampValor). */
export function clampValor(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return VALOR_DEFAULT;
  const stepped = Math.round(Math.min(VALOR_MAX, Math.max(0, value)) / 0.1) * 0.1;
  return Math.round(stepped * 10) / 10;
}
const emptyValorBook = () => ({ v: 1, current: {}, log: [] });
/** The value in force for this target on this mission (default 1). */
export function bookValor(book, stem, target) {
  const v = book?.current?.[missionStem(stem)]?.[target];
  return typeof v === 'number' ? v : VALOR_DEFAULT;
}
/**
 * An agent's own change: only lower than it is now (mission-valor.ts applyValor, by === target). Returns { book } or
 * { error } (nothing changes).
 */
export function applyAgentValor(book, { mission, agentId, valor, at, why }) {
  const stem = missionStem(mission);
  if (!validStem(stem)) return { error: 'mission is a file name' };
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return { error: 'valor is a number from 0 to 3' };
  if (!agentId) return { error: 'an agent may only set its own valor' };
  const v = clampValor(valor);
  const was = bookValor(book, stem, agentId);
  if (v >= was) return { error: 'an agent may only lower its own valor' };
  const b = book && typeof book === 'object' && book.current && Array.isArray(book.log) ? book : emptyValorBook();
  const next = { v: 1, current: { ...b.current, [stem]: { ...(b.current[stem] || {}), [agentId]: v } }, log: [...b.log, { at, mission: stem, by: agentId, target: agentId, valor: v, ...(why ? { why: String(why).slice(0, 200) } : {}) }] };
  if (next.log.length > VALOR_LOG_MAX) next.log.splice(0, next.log.length - VALOR_LOG_MAX);
  return { book: next, was, valor: v, mission: stem };
}
/** Read the book, apply an agent's lowering, write it back in one rename. Returns { mission, valor, was } or throws. */
export function lowerOwnValor(file, change) {
  let book = emptyValorBook();
  try { book = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e?.code !== 'ENOENT') throw new Error('the valor book cannot be read; nothing changed'); }
  // A book of another shape is refused like an unreadable one, never replaced: it may hold the owner's settings
  // (Merge Goat's nit on 5c75ef92).
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  if (!isObj(book) || !isObj(book.current) || !Array.isArray(book.log)) throw new Error('the valor book cannot be read; nothing changed');
  const r = applyAgentValor(book, change);
  if (r.error) throw new Error(r.error);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(r.book, null, 1));
  fs.renameSync(tmp, file);
  return { mission: r.mission, valor: r.valor, was: r.was };
}

export class Ledger {
  /**
   * @param {{ dir: string, questionsDir?: string | null, valorFile?: string | null, now?: () => number }} o
   */
  constructor(o) {
    this.dir = o.dir;
    this.questionsDir = o.questionsDir || null;
    this.valorFile = o.valorFile || null;
    this.now = o.now || (() => Date.now());
  }
  priorityOf(stem) {
    if (!stem || !this.questionsDir) return null;
    try { return priorityFromFile(fs.readFileSync(path.join(this.questionsDir, `${stem}.md`), 'utf8')); } catch { return null; }
  }
  /** The valor in force for this target on this mission (default 1). The book is written by the Oasis page server. */
  valorOf(stem, target) {
    if (!stem || !this.valorFile) return 1;
    try {
      const book = JSON.parse(fs.readFileSync(this.valorFile, 'utf8'));
      const v = book?.current?.[stem]?.[target];
      return typeof v === 'number' ? v : 1;
    } catch { return 1; }
  }
  /**
   * Append one credit line. `line`: { end, who, name, runtime, kind, mission, how, ms, inferMs?, inferEstimated?, tokens? }.
   * xp = minutes × multiplier × valor (agents have rate 1); no mission: multiplier 1, valor 1.
   */
  credit(line) {
    if (!(line.ms >= 0) || !line.who) return null;
    const stem = line.mission || null;
    const priority = this.priorityOf(stem);
    const mult = multiplierOf(priority);
    const valor = this.valorOf(stem, line.who);
    const xp = Math.round((line.ms / 60000) * mult * valor * 1000) / 1000;
    const out = { v: 1, end: line.end ?? this.now(), who: line.who, name: line.name || line.who, runtime: line.runtime || 'claude', kind: line.kind, mission: stem, how: stem ? (line.how || 'none') : 'none', ms: Math.round(line.ms), ...(line.inferMs != null ? { inferMs: Math.round(line.inferMs) } : {}), ...(line.inferEstimated ? { inferEstimated: true } : {}), tokens: line.tokens ?? null, ...(line.tokensEstimated ? { tokensEstimated: true } : {}), ...(typeof line.part === 'string' ? { part: line.part } : {}), mult, valor, xp };
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.appendFileSync(path.join(this.dir, `${localDayOf(out.end)}.jsonl`), `${JSON.stringify(out)}\n`);
    } catch { return null; }
    return out;
  }
}
