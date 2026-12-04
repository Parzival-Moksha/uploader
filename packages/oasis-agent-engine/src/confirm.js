// ░▒▓ WIDENING CONFIRMATIONS — standing permission takes the owner's YES on a channel no agent can reach ▓▒░
// Anorak, 1 Dec (Merge Goat's MEDIUM-HIGH: a local caller could widen an agent without the owner): an allow-list for an
// agent and a raise of an existing agent's permission mode (to acceptEdits or bypass) apply only after the owner says
// YES on a channel agents can't write to:
//   - his Telegram chat (the engine reads it by chat id; a message is his only when Telegram says it came from him),
//     'YES <code>', the code good for ten minutes and one use;
//   - with no Telegram (every stranger's install): a native dialog raised by the engine process itself (Windows: a
//     PowerShell message box; macOS: osascript; Linux: zenity or kdialog when one is installed, else no channel and
//     the widening is refused).
// And notices (B): every 'Always allow' answered on a card, every mode raise, every agent summoned in bypass, one line
// each, grouped when several come within a minute, to his Telegram, else as lines in the page that only his click
// there hides.
//
// What this does not close (docs/security.md): agents run as his user. An agent already in bypass can do what he can,
// including clicking a dialog or editing the roster; these confirmations guard agents in default mode from being
// widened by another agent's command.
import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';

export const CODE_TTL_MS = 10 * 60_000;
export const NOTICE_GROUP_MS = 60_000;

/** The modes that widen when an existing agent is switched up to them. */
// auto: Claude Code's classifier approves commands it thinks safe, with no card: wider than accepting edits.
const RANK = { plan: 0, default: 1, dontAsk: 1, acceptEdits: 2, auto: 2.5, bypassPermissions: 3 };
/**
 * Does going from `from` to `to` widen? (null/unknown = default.) Anything above default counts, auto included
 * (Anorak 2 Dec 10:23: 'auto' slipping past Strict was a plain bug).
 */
export function isModeRaise(from, to) {
  if (!(to in RANK)) return false;
  return RANK[to] > (RANK[from] ?? 1) && RANK[to] > 1;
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

/** 'YES 123456' (or 'yes 123456'), else null. */
export function parseYes(text) {
  const m = /^\s*yes\s+(\d{6})\s*$/i.exec(String(text || ''));
  return m ? m[1] : null;
}

export class Confirmations {
  /**
   * @param {{ telegram?: () => ({ say: (t: string) => any } | null), dialog?: (text: string) => Promise<boolean>,
   *           log?: (...a: any[]) => void, now?: () => number, page?: (lines: string[]) => void }} o
   */
  constructor(o = {}) {
    this.telegram = o.telegram || (() => null);
    this.dialog = o.dialog || nativeDialog;
    this.log = o.log || (() => {});
    this.now = o.now || Date.now;
    this.page = o.page || (() => {});
    /** code -> { what, lines, apply, expires } */
    this.pending = new Map();
    /** key (agent and kind) -> until when an ask is open (Infinity while a dialog is up) */
    this.open = new Map();
    this.notices = [];
    this.noticeTimer = null;
  }

  /**
   * Ask the owner to confirm a widening. `what`: one line naming the agent and the change; `lines`: the exact rules or
   * the mode; `apply`: what happens on his YES. -> { via: 'telegram' | 'dialog', expiresAt? } (the dialog answers by
   * itself; a refusal or no channel is logged and nothing is applied).
   */
  request({ what, lines = [], apply, key = null }) {
    // One open ask per agent and kind (Merge Goat): nobody can pile asks up to tire him into a Yes.
    this.sweep();
    if (key && this.open.has(key)) throw new Error('the owner is already being asked about this; wait for his answer');
    const tg = this.telegram();
    if (tg) {
      let code;
      do { code = String(randomInt(0, 1_000_000)).padStart(6, '0'); } while (this.pending.has(code));
      const expires = this.now() + CODE_TTL_MS;
      this.pending.set(code, { what, lines, apply, expires, key });
      if (key) this.open.set(key, expires);
      tg.say(`${what}\n${lines.map((l) => `• ${l}`).join('\n')}\n\nTo allow it, reply: YES ${code}\n(Good for 10 minutes, once. Ignore it to refuse.)`);
      this.log(`confirm: asked the owner on Telegram: ${what}`);
      return { via: 'telegram', expiresAt: expires };
    }
    const text = `${what}\n\n${lines.map((l) => `• ${l}`).join('\n')}\n\nAllow it?`;
    if (key) this.open.set(key, Infinity);
    void this.dialog(text).finally(() => { if (key) this.open.delete(key); }).then((yes) => {
      if (yes) { this.log(`confirm: the owner allowed it in the dialog: ${what}`); void Promise.resolve().then(apply).catch((e) => this.log(`confirm: applying failed: ${e.message}`)); }
      else this.log(`confirm: not allowed (dialog): ${what}`);
    }).catch((e) => this.log(`confirm: no dialog (${e.message}); not applied: ${what}`));
    return { via: 'dialog' };
  }

  /** His Telegram reply. -> true when it was a YES for a pending code (applied or expired), false for anything else. */
  answer(text) {
    const code = parseYes(text);
    if (!code) return false;
    this.sweep();
    const p = this.pending.get(code);
    const tg = this.telegram();
    if (!p) { tg?.say(`No pending request with code ${code} (expired, used, or never sent).`); return true; }
    this.pending.delete(code);
    if (p.key) this.open.delete(p.key);
    try {
      const r = p.apply();
      void Promise.resolve(r).then(() => tg?.say(`Done: ${p.what}`)).catch((e) => tg?.say(`Could not apply it: ${e.message}`));
    } catch (e) { tg?.say(`Could not apply it: ${e.message}`); }
    this.log(`confirm: the owner said YES on Telegram: ${p.what}`);
    return true;
  }

  sweep() {
    const t = this.now();
    for (const [c, p] of this.pending) if (p.expires <= t) this.pending.delete(c);
    for (const [k, until] of this.open) if (until <= t) this.open.delete(k);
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
