// "Claude may reach my Brave (the wallets' browser)": the owner's switch in Settings > Agents (Anorak, 4 Dec 2026;
// the Hacker). The Claude browser extension sits in Brave's Default profile beside his wallets (MetaMask, Phantom) and
// in Chrome's (no wallets). ONE native-messaging host serves both browsers, registered for each under HKCU; any
// `claude --chrome` session (his own, the upload scripts', an agent's) can reach either browser through it.
//
// ON (the default, today's behaviour): nothing here reads, writes or re-checks Brave's registration at all.
// OFF (only his own page flips it): the key's exact value is saved to the state file, then Brave's registration is
// removed, so the extension in Brave can reach no Claude session; Chrome and all publishing are untouched.
// Back ON: exactly the saved value is put back. While OFF the engine looks at its start whether Claude Code restored
// the registration on an update and says so on the page; it never silently removes it again (his page offers "off
// again").

import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

export const BRAVE_HOST_KEY = 'HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\com.anthropic.claude_code_browser_extension';

/** Windows registry through reg.exe (no admin: HKCU). Only the key's default value. */
export function regTool(key = BRAVE_HOST_KEY) {
  const run = (args) => execFileSync('reg', args, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  return {
    read() {
      let out;
      try { out = run(['query', key, '/ve']); } catch { return null; }   // no such key
      const m = /\(.*?\)\s+REG_\w+\s+(.*)$/m.exec(out);
      return m ? m[1].trim() : '';
    },
    remove() { run(['delete', key, '/f']); },
    write(value) { run(['add', key, '/ve', '/t', 'REG_SZ', '/d', value, '/f']); },
  };
}

function readState(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function writeState(file, obj) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

/**
 * { file, reg?, platform? } -> { state(), setOff(), setOn(), offAgain() }.
 * state(): { on: true } with NO registry access while on; { on: false, restored } while off (restored: the
 * registration is back, put there by something else).
 */
export function braveLink({ file, reg = regTool(), platform = process.platform }) {
  const off = () => readState(file)?.on === false;
  return {
    state() {
      if (!off()) return { on: true };
      return { on: false, restored: reg.read() !== null };
    },
    setOff() {
      if (platform !== 'win32') throw new Error('only on Windows');
      if (off()) return this.state();
      const saved = reg.read();                       // null: Brave had no registration to begin with
      writeState(file, { on: false, saved, at: new Date().toISOString() });
      if (saved !== null) reg.remove();
      return this.state();
    },
    setOn() {
      const s = readState(file);
      if (!s || s.on !== false) return { on: true };
      if (typeof s.saved === 'string' && reg.read() === null) reg.write(s.saved);
      fs.rmSync(file, { force: true });
      return { on: true };
    },
    /** While off, after an update restored it: remove it again, keeping the value saved first. */
    offAgain() {
      const s = readState(file);
      if (!s || s.on !== false) return { on: true };
      if (reg.read() !== null) reg.remove();
      return this.state();
    },
  };
}
