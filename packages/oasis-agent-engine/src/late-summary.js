// The real summary of a move, when no model could write it at the move (the owner's plans were used up, 24 Dec: Hipster).
// The agent goes at once with excerpts taken by code (move-summary.js). The two questions for the model are kept as they
// were at that moment, so the answer covers only the thread before the move; once a Claude account has room again, they are
// asked, and the answer rides on the next message the agent gets anyway. Anorakdev's conditions (24 Dec):
//   - it says what it covers and that what happened since counts more: background, never an order, so nothing is done twice
//   - the rules of the hand-over note hold: his words first, private matters and secrets out
//   - it is an [Oasis move: …] note like the hand-over itself: folded on the page, never the owner's word
//   - one per move, dropped 12 hours after it, or when the agent moves on or starts a new thread
//   - asked only when the account has room and nobody waits for one
// Tested: late-summary.test.js, scripts/late-summary-smoke.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { HIS_MAX_OUT_CHARS, SUMMARY_MAX_OUT_CHARS, hisForm, runClaudeSummary, structured } from './move-summary.js';
import { lateNote } from './runtime-note.js';

export const LATE_MS = 12 * 3600_000;
export const LATE_RETRY_MS = 15 * 60_000;
export const LATE_TRIES = 3;

/** An agent's two fields, from the roster and back: late (still to be written) and lateNote (written, not yet handed over). */
export function lateFields(spec) {
  const good = (o) => (o && typeof o === 'object' && typeof o.at === 'number' ? o : null);
  return { late: good(spec.late), lateNote: good(spec.lateNote) && typeof spec.lateNote.text === 'string' ? spec.lateNote : null };
}
/** data/agent-engine.local.json -> data/agent-engine.late-summary.<agent>.local.json (never in git, as the roster). */
export function lateFileFor(rosterFile, id) {
  const base = path.basename(rosterFile).replace(/(\.local)?(\.json)?$/i, '');
  return path.join(path.dirname(rosterFile), `${base}.late-summary.${String(id).replace(/[^\w-]/g, '')}.local.json`);
}
export const lateForRoster = (agent) => ({ ...(agent.late ? { late: agent.late } : {}), ...(agent.lateNote ? { lateNote: agent.lateNote } : {}) });

/** The note for the message that goes out now, once, or null. */
export function takeLateNote(agent, now = Date.now()) {
  const n = agent.lateNote;
  if (!n) return null;
  agent.lateNote = null;
  agent.persist?.();
  return now - n.at < LATE_MS ? n.text : null;
}

export class LateSummaries {
  /**
   * file(id): where an agent's questions wait (beside the roster). agents(): the driven ones. account(): the
   * environment of a Claude account with room, or null. on(): his Settings switch. clean: secrets out of a text.
   */
  constructor({ file, agents, account, on = () => true, clean = (t) => t, run = runClaudeSummary, now = Date.now, log = () => {} }) {
    Object.assign(this, { file, agents, account, on, clean, run, now, log });
    this.writing = false;
  }

  /** Right after a move. questions: move-summary.js `late`. */
  keep(agent, questions, { from, to }) {
    this.drop(agent);
    this.forget(agent.id); // what its last move left, on the object it was then
    if (!questions?.his && !questions?.rest) return;
    const file = this.file(agent.id);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(questions));
    fs.renameSync(tmp, file);
    agent.late = { at: this.now(), from, to, tries: 0 };
    agent.persist?.();
  }

  drop(agent) {
    if (!agent.late && !agent.lateNote) return;
    agent.late = null;
    agent.lateNote = null;
    this.forget(agent.id);
    agent.persist?.();
  }

  forget(id) { try { fs.rmSync(this.file(id), { force: true }); } catch { /* the next move writes over it */ } }

  /** The 12 hours are over, or he switched it off. Also while every account is out: that is when these wait (Hacker, 25 Dec). */
  dropOld() {
    const t = this.now();
    for (const a of this.agents()) if ((a.late && (t - a.late.at >= LATE_MS || !this.on())) || (a.lateNote && t - a.lateNote.at >= LATE_MS)) this.drop(a);
  }

  /** At the start, once the agents are back: files nobody waits for (it stopped between the file and the roster). */
  sweep() {
    const all = this.file('');
    const prefix = path.basename(all).replace(/\.local\.json$/, '');
    const kept = new Set(this.agents().filter((a) => a.late).map((a) => path.basename(this.file(a.id))));
    try {
      for (const f of fs.readdirSync(path.dirname(all))) if (f.startsWith(prefix) && /\.local\.json(\.\d+\.tmp)?$/.test(f) && !kept.has(f)) fs.rmSync(path.join(path.dirname(all), f), { force: true });
    } catch (e) { this.log(`late summary: old files stay (${e.code || e.message})`); }
  }

  /** Now and then: write one that is due. Never two at once. */
  async tick() {
    this.dropOld();
    if (this.writing) return;
    const t = this.now();
    const due = this.agents().filter((a) => a.late && !(a.late.nextAt > t)).sort((x, y) => x.late.at - y.late.at)[0];
    if (!due) return;
    const env = this.account();
    if (!env) return;
    this.writing = true;
    try { await this.write(due, due.late, env); } finally { this.writing = false; }
  }

  async write(agent, late, env) {
    let questions = null;
    try { questions = JSON.parse(fs.readFileSync(this.file(agent.id), 'utf8')); } catch { /* gone */ }
    if (!questions) { agent.late = null; agent.persist?.(); return; }
    const ask = (q, form, max) => (q ? Promise.resolve().then(() => this.run(q.prompt, { env, form })).then((text) => (text ? { text: text.length > max ? `${text.slice(0, max - 1)}…` : text, coverage: q.coverage } : null), () => null) : null);
    const [his, rest] = await Promise.all([ask(questions.his, hisForm, HIS_MAX_OUT_CHARS), ask(questions.rest, structured, SUMMARY_MAX_OUT_CHARS)]);
    // It moved on, started a new thread or left while the model wrote: this summary is of another thread now.
    if (agent.late !== late || !this.agents().includes(agent)) return;
    const whole = Boolean(his) === Boolean(questions.his) && Boolean(rest) === Boolean(questions.rest);
    const tries = late.tries + 1;
    if (!whole && tries < LATE_TRIES) { agent.late = { ...late, tries, nextAt: this.now() + LATE_RETRY_MS }; agent.persist?.(); return; }
    agent.late = null;
    this.forget(agent.id);
    if (his || rest) agent.lateNote = { at: late.at, text: this.clean(lateNote({ from: late.from, to: late.to, movedAt: late.at, writtenAt: this.now(), his, rest })).toWellFormed() };
    agent.persist?.();
    this.log(`[${agent.name}] the summary missing at its move is ${his || rest ? 'written: it goes along with the next message' : 'given up: no model wrote it'}`);
  }
}
