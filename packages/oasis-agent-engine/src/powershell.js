// Asking PowerShell something and reading the answer whole (Windows).
//
// 27 Dec 2026: PowerShell writes to a pipe in the console's old code page (437). A curly quote in any command line came
// back as a plain one and an arrow as a control sign, so one such process made the whole JSON list unreadable, and the
// sweep, the runaway watch and the orphan check went on as if there were no list.
import { spawn } from 'node:child_process';

/**
 * Put before every question whose answer may hold more than plain letters: UTF-8, without a byte mark at the start.
 * In a try, as a program without a console may be refused it.
 */
export const UTF8_OUT = 'try { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false) } catch { }; ';

/**
 * One question to a short-lived PowerShell. -> { code, out }: `code` null when it did not start or was stopped after
 * `timeoutMs`. The pieces are put together as bytes before they are read as text: a sign can lie across two of them.
 */
export function askPowerShell(question, { timeoutMs = 30_000 } = {}) {
  return new Promise((resolve) => {
    let ps;
    try {
      ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', UTF8_OUT + question], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { return resolve({ code: null, out: '' }); }
    const pieces = [];
    ps.stdout.on('data', (d) => { pieces.push(d); });
    const timer = setTimeout(() => { try { ps.kill(); } catch { /* gone */ } }, timeoutMs);
    ps.on('close', (code) => { clearTimeout(timer); resolve({ code, out: Buffer.concat(pieces).toString('utf8') }); });
    ps.on('error', () => { clearTimeout(timer); resolve({ code: null, out: '' }); });
  });
}
