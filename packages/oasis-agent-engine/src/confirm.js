// ░▒▓ WIDENING CONFIRMATIONS — standing permission takes the owner's YES on a channel no agent can reach ▓▒░
// Anorak, 1 Dec (Merge Goat's MEDIUM-HIGH: a local caller could widen an agent without the owner): an allow-list for an
// agent and a raise of an existing agent's permission mode (to acceptEdits or bypass) apply only after the owner says
// YES on a channel agents can't write to:
//   - his Telegram chat (the engine reads it by chat id; a message is his only when Telegram says it came from him),
//     'YES <code>', the code good for ten minutes and one use (several in one message count, each on its own);
//   - with no Telegram (every stranger's install): a native dialog raised by the engine process itself (Windows: a
//     PowerShell message box; macOS: osascript; Linux: zenity or kdialog when one is installed, else no channel and
//     the widening is refused).
//   - on his own Oasis page (a request given with `page`: a build list, 10 Dec; the owner: 'why a Telegram message? isn't
//     it good enough that I'm talking to you here?'): a Yes and a No on the agent and in Mindcraft, answered only through
//     his page's socket (index.js answerAsk, fromOwnersPage: the same rule as an agent's mode). It stays until he answers.
// And notices (B): every 'Always allow' answered on a card, every mode raise, every agent summoned in bypass, one line
// each, grouped when several come within a minute, to his Telegram, else as lines in the page that only his click
// there hides.
//
// What this does not close (docs/security.md): agents run as his user. An agent already in bypass can do what he can,
// including clicking a dialog or editing the roster; these confirmations guard agents in default mode from being
// widened by another agent's command.
import { spawn } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';

export const CODE_TTL_MS = 10 * 60_000;
export const NOTICE_GROUP_MS = Number(process.env.OASIS_NOTICE_GROUP_MS) || 60_000; // the name is for tests: nobody waits a minute there
/** A request on his page he never answered leaves after this long. */
export const ASK_TTL_MS = 7 * 24 * 3600_000;

/** The modes that widen when an existing agent is switched up to them. */
// auto: Claude Code's classifier approves commands it thinks safe, with no card: wider than accepting edits.
// The other runtimes' own ids too: Gemini's accept-edits, Hermes's accept_edits and dont_ask ("Asks nothing"), Codex's.
const RANK = { plan: 0, 'read-only': 1, default: 1, dontAsk: 1, acceptEdits: 2, 'accept-edits': 2, accept_edits: 2, agent: 2.5, auto: 2.5, bypassPermissions: 3, dont_ask: 3, 'agent-full-access': 3 };
// Claude's dontAsk refuses what it would ask about; Hermes takes the same name as its own "Asks nothing".
// So do OpenCode and Pi, and Grok asks nothing in its "auto" too (move-mode.js landsIn).
const FREE = { hermes: ['dontAsk'], opencode: ['dontAsk'], pi: ['dontAsk'], grok: ['dontAsk', 'auto'] };
const rank = (mode, runtime) => (FREE[runtime]?.includes(mode) ? RANK.dont_ask : RANK[mode]);
/** Does this mode ask for nothing at all? The confirmation says so in those words. */
export const asksNothing = (mode, runtime) => rank(mode, runtime) === 3;
/**
 * Does going from `from` to `to` widen? (null/unknown = default.) Anything above default counts, auto included
 * (Anorak 2 Dec 10:23: 'auto' slipping past Strict was a plain bug).
 */
export function isModeRaise(from, to, runtime) {
  const next = rank(to, runtime);
  if (next === undefined) return false;
  return next > (rank(from, runtime) ?? 1) && next > 1;
}

/**
 * The CLI's permission_suggestions of an 'Always allow' as the agent's own allow rules (Claude Code syntax) and a mode
 * to switch to, if any. addDirectories and the rest are not kept (they would need other start flags). -> { rules, mode, skipped }
 */
export function suggestionsToRules(suggestions) {
  const rules = [];
  let mode = null;
  const skipped = [];
  for (const s of Array.isArray(suggestions) ? suggestions : []) {
    if (s?.type === 'addRules' && s.behavior === 'allow' && Array.isArray(s.rules)) {
      for (const r of s.rules) if (r && typeof r.toolName === 'string' && r.toolName) rules.push(r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName);
    } else if (s?.type === 'setMode' && typeof s.mode === 'string') mode = s.mode;
    else if (s?.type) skipped.push(s.type);
  }
  return { rules: [...new Set(rules)], mode, skipped };
}

/**
 * The codes of a message that holds nothing but 'YES 123456', once or several times (one per line, say), each code once;
 * else null. Any other word in it and it is no answer at all: 'YES 123456' and then 'no, wait' must allow nothing.
 * (The owner, 22 Dec, answered two requests in one message, and neither counted.)
 */
export function parseYes(text) {
  const t = String(text || '');
  if (!/^\s*yes\s+\d{6}(?:[\s,;.]+yes\s+\d{6})*[\s,;.]*$/i.test(t)) return null;
  return [...new Set(t.match(/\d{6}/g))];
}
/**
 * Does it look like an answer that parseYes does not take: YES, then a number of five digits or more ('YES 123 456' too)?
 * 'Yes 2' and 'yes, 10:30' are chat for the agent he answers, always (Merge Goat). sixDigits: it is a code's length.
 */
function nearYes(text) {
  const m = /^\s*yes[^a-z0-9]*(\d[\d\s]*)/i.exec(String(text || ''));
  const digits = m ? m[1].replace(/\s/g, '').length : 0;
  return digits >= 5 ? { sixDigits: digits === 6, onlyThat: !/\p{L}/u.test(String(text).replace(/yes/gi, '')) } : null;
}

export class Confirmations {
  /**
   * @param {{ telegram?: () => ({ say: (t: string) => any } | null), dialog?: (text: string) => Promise<boolean>,
   *           log?: (...a: any[]) => void, now?: () => number, page?: (lines: string[]) => void, onAsks?: () => void }} o
   * onAsks: the requests on his page changed (index.js keeps them and sends them out).
   */
  constructor(o = {}) {
    this.telegram = o.telegram || (() => null);
    this.dialog = o.dialog || nativeDialog;
    this.log = o.log || (() => {});
    this.now = o.now || Date.now;
    this.page = o.page || (() => {});
    /** code -> { what, lines, apply, expires } */
    this.pending = new Map();
    /** key (agent and kind) -> { until }: until when an ask is open (Infinity while a dialog is up) */
    this.open = new Map();
    /** id -> { id, key, agentId, what, lines, by, at, data, apply }: what waits for his Yes or No on his page. */
    this.asks = new Map();
    this.onAsks = o.onAsks || (() => {});
    this.notices = [];
    this.noticeTimer = null;
  }

  /**
   * Ask the owner to confirm a widening. `what`: one line naming the agent and the change; `lines`: the exact rules or
   * the mode; `apply`: what happens on his YES. -> { via: 'telegram' | 'dialog', expiresAt? } (the dialog answers by
   * itself; a refusal or no channel is logged and nothing is applied).
   * page: { agentId, by?, data?, at?, quiet? }: the request also stands on his page (asksOf) until he answers there or
   * here. Asked again after the key is free, the new one takes the old one's place under a new id, so a Yes always
   * belongs to the words he read. quiet: on the page only (put back after an engine restart).
   * first: how many of the lines his page shows before he opens the rest (null: all). Where nothing can be opened
   * (Telegram, the dialog) every line is there. told(answer): once, after his answer, wherever he gave it: { yes: true },
   * { yes: false }, or { yes: true, failed: why } when his Yes could not be applied.
   */
  request({ what, lines = [], first = null, apply, key = null, page = null, told = null }) {
    // One open ask per agent and kind (Merge Goat): nobody can pile asks up to tire him into a Yes.
    this.sweep();
    if (key && this.open.has(key)) throw new Error('the owner is already being asked about this, or just said no; wait for his answer');
    const ask = page ? this.addAsk({ what, lines, first, apply, key, page, told }) : null;
    if (page?.quiet) return { via: 'page' };
    const tg = this.telegram();
    if (tg) {
      let code;
      do { code = String(randomInt(0, 1_000_000)).padStart(6, '0'); } while (this.pending.has(code));
      const expires = this.now() + CODE_TTL_MS;
      this.pending.set(code, { what, lines, apply, expires, key, told, askId: ask?.id || null });
      if (key) this.open.set(key, { until: expires });
      tg.say(`${what}\n${lines.map((l) => `• ${l}`).join('\n')}\n\n${ask ? `Press Yes or No in the Oasis (it stands there until you do), or reply here: YES ${code}\n(The reply works for 10 minutes, once.)` : `To allow it, reply: YES ${code}\n(Good for 10 minutes, once. Ignore it to refuse.)`}`);
      this.log(`confirm: asked the owner on Telegram: ${what}`);
      return { via: 'telegram', expiresAt: expires };
    }
    const text = `${what}\n\n${lines.map((l) => `• ${l}`).join('\n')}\n\nAllow it?`;
    // Only this dialog's own hold on the key ends with it: his No on the page has set another one meanwhile (Merge Goat).
    const hold = { until: Infinity };
    if (key) this.open.set(key, hold);
    const free = (later) => { if (key && this.open.get(key) === hold) { if (later) hold.until = this.now() + CODE_TTL_MS; else this.open.delete(key); } };
    void Promise.resolve().then(() => this.dialog(text)).then((yes) => {
      free(ask && !yes); // a No here keeps it away for ten minutes, as a No on his page does
      if (ask && !this.asks.has(ask.id)) return; // answered on his page meanwhile
      if (ask) { this.dropAsk(ask.id); this.onAsks(); }
      if (yes) { this.log(`confirm: the owner allowed it in the dialog: ${what}`); void this.applied({ apply, told }).catch((e) => this.log(`confirm: applying failed: ${e.message}`)); }
      else { this.log(`confirm: not allowed (dialog): ${what}`); this.tell(told, { yes: false }); }
    }, (e) => {
      free(ask); // it stands on his page: nobody puts another in its place for ten minutes
      this.log(`confirm: no dialog (${e.message}); ${ask ? 'it waits on his page' : 'not applied'}: ${what}`);
    });
    return { via: 'dialog' };
  }

  /**
   * His Telegram reply. -> true when it was an answer (each code applied, or he is told why not), false for anything else:
   * that goes on as chat. One that starts like an answer and is none is never dropped in silence (Anorakdev, 22 Dec): he
   * hears that nothing was allowed; with other words in it, those go on as chat too.
   */
  answer(text) {
    this.sweep();
    const codes = parseYes(text);
    if (codes) {
      const unknown = codes.filter((code) => !this.answerCode(code));
      if (unknown.length) {
        this.log(`confirm: a YES on Telegram with ${unknown.length === 1 ? 'a code' : `${unknown.length} codes`} nothing waits for`);
        this.telegram()?.say(`No pending request with code ${unknown.join(' or ')} (expired, used, or never sent).${this.standing()}`);
      }
      return true;
    }
    const near = nearYes(text);
    // Another long number ('yes, 20261222') is chat, unless something waits for a Yes just now.
    if (!near || !(near.sixDigits || this.pending.size || this.asks.size)) return false;
    this.log('confirm: a message on Telegram started like a YES and was none: nothing allowed');
    this.telegram()?.say(`Nothing was allowed by that message. I only take YES and the six digits, one or several of them, with nothing else in the message.${this.standing()}`);
    return near.onlyThat;
  }

  /** What still waits for him on his page, for a reply that allowed nothing. */
  standing() {
    const open = [...this.asks.values()];
    return open.length ? `\nStill waiting for your Yes or No in the Oasis:\n${open.map((a) => `• ${a.what}`).join('\n')}` : '';
  }

  /** One code of his reply. -> false when nothing waits for it. */
  answerCode(code) {
    const p = this.pending.get(code);
    const tg = this.telegram();
    if (!p) return false;
    this.pending.delete(code);
    if (p.key) this.open.delete(p.key);
    if (p.askId && this.asks.delete(p.askId)) this.onAsks();
    void this.applied(p).then(() => tg?.say(`Done: ${p.what}`), (e) => tg?.say(`Could not apply it: ${e.message}`));
    this.log(`confirm: the owner said YES on Telegram: ${p.what}`);
    return true;
  }

  /** Apply what he said Yes to, then tell whoever asked how it went. Throws what the applying threw. */
  async applied({ apply, told }) {
    try { await apply(); } catch (e) { this.tell(told, { yes: true, failed: e.message }); throw e; }
    this.tell(told, { yes: true });
  }

  /** Telling the asker never breaks his answer. */
  tell(told, answer) {
    if (!told) return;
    try { told(answer); } catch (e) { this.log(`confirm: could not tell who asked: ${e.message}`); }
  }

  addAsk({ what, lines, first, apply, key, page, told }) {
    for (const [id, a] of this.asks) if (key && a.key === key) this.dropAsk(id);
    const ask = { id: `ask-${randomBytes(9).toString('hex')}`, key, agentId: page.agentId || null, what, lines, first, told, by: page.by || null, at: page.at || this.now(), data: page.data || null, apply };
    this.asks.set(ask.id, ask);
    this.onAsks();
    return ask;
  }

  /** Off his page, and its Telegram code with it. */
  dropAsk(id) {
    this.asks.delete(id);
    for (const [c, p] of this.pending) if (p.askId === id) this.pending.delete(c);
  }

  /** What waits for him on this agent, as his page shows it. */
  asksOf(agentId) {
    return [...this.asks.values()].filter((a) => a.agentId === agentId).map(({ id, what, lines, first, at }) => ({ id, what, lines, ...(Number.isInteger(first) && first < lines.length ? { first } : {}), at }));
  }

  /** The agent is gone: so is what it asked for. */
  dropAgent(agentId) {
    const mine = [...this.asks.values()].filter((a) => a.agentId === agentId);
    for (const a of mine) this.dropAsk(a.id);
    if (mine.length) this.onAsks();
  }

  /**
   * His Yes or No on his page (the caller has checked that it is his page). One answer per request. A No keeps the same
   * ask away for ten minutes, so nobody can put it straight back.
   */
  async answerPage(id, yes) {
    this.sweep();
    const ask = this.asks.get(id);
    if (!ask) throw new Error('this request is not open any more: it was answered, or asked again in other words');
    this.dropAsk(id);
    this.onAsks();
    if (!yes) {
      if (ask.key) this.open.set(ask.key, { until: this.now() + CODE_TTL_MS });
      this.log(`confirm: the owner said no, in the Oasis: ${ask.what}`);
      this.tell(ask.told, { yes: false });
      return { yes: false };
    }
    if (ask.key) this.open.delete(ask.key);
    this.log(`confirm: the owner said YES, in the Oasis: ${ask.what}`);
    await this.applied(ask);
    return { yes: true };
  }

  sweep() {
    const t = this.now();
    const old = [...this.asks.values()].filter((a) => a.at + ASK_TTL_MS <= t);
    for (const a of old) this.dropAsk(a.id);
    if (old.length) this.onAsks();
    for (const [c, p] of this.pending) if (p.expires <= t) this.pending.delete(c);
    for (const [k, { until }] of this.open) if (until <= t) this.open.delete(k);
  }

  /** A widening that happened (B): grouped for a minute, then one message (or the page's lines). */
  notice(line) {
    this.notices.push(line);
    if (this.noticeTimer) return;
    this.noticeTimer = setTimeout(() => this.flushNotices(), NOTICE_GROUP_MS);
    this.noticeTimer.unref?.();
  }

  flushNotices() {
    this.noticeTimer = null;
    const lines = this.notices.splice(0);
    if (!lines.length) return;
    const tg = this.telegram();
    if (tg) tg.say(`Permissions widened in the Oasis:\n${lines.map((l) => `• ${l}`).join('\n')}`);
    else this.page(lines);
  }
}

/** A Yes/No dialog raised by this process. -> true on Yes. OASIS_CONFIRM_DIALOG=yes|no answers it for tests (spare engines). */
export function nativeDialog(text) {
  const fake = process.env.OASIS_CONFIRM_DIALOG;
  if (fake === 'yes' || fake === 'no') return Promise.resolve(fake === 'yes');
  if (fake === 'off') return Promise.reject(new Error('dialogs are off in this engine'));
  const run = (cmd, args, yes) => new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', reject);
    p.on('exit', (code) => resolve(yes(out, code)));
  });
  if (process.platform === 'win32') {
    const b64 = Buffer.from(text, 'utf8').toString('base64');
    const ps = `Add-Type -AssemblyName PresentationFramework; $t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}')); [System.Windows.MessageBox]::Show($t,'Oasis: allow this?','YesNo','Warning','No','DefaultDesktopOnly')`;
    return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], (out) => /^Yes\s*$/m.test(out));
  }
  if (process.platform === 'darwin') {
    const esc = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return run('osascript', ['-e', `display dialog "${esc}" with title "Oasis: allow this?" buttons {"No", "Yes"} default button "No" with icon caution`], (out) => /button returned:Yes/.test(out));
  }
  return run('zenity', ['--question', '--title=Oasis: allow this?', `--text=${text}`], (_o, code) => code === 0)
    .catch(() => run('kdialog', ['--title', 'Oasis: allow this?', '--yesno', text], (_o, code) => code === 0));
}
