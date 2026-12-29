// heavy-job.ps1 writes the wrapper PID in the ticket filename and its OASIS_AGENT_ID
// on line two. Once running, both move to heavy.lock.json. Never infer ownership from
// the free-form job title, the working directory or a substring of an agent's name.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pidAlive } from './sessions.js';
import { askPowerShell } from './powershell.js';

function lockDirs() {
  if (process.env.HEAVY_JOB_LOCKDIR) return [process.env.HEAVY_JOB_LOCKDIR];
  return process.platform === 'win32' ? ['C:/oasis-scratch/.locks', 'C:/oasis-scratch/.locks-gpu', 'C:/oasis-scratch/.locks-fast'] : [];
}

// Only inspect processes for otherwise overdue agents. A dead wrapper's PID can have
// been reassigned, even since boot. Ask once for start times, never for command lines.
async function startedAt(pids) {
  const { out } = await askPowerShell(
    `Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { if ($_.StartTime) { "$($_.Id) $(([DateTimeOffset]$_.StartTime).ToUnixTimeMilliseconds())" } }`,
    { timeoutMs: 3000 },
  );
  return new Map(out.trim().split(/\r?\n/).map(line => line.split(' ').map(Number)));
}

export function heavyJobs(due, dirs = lockDirs()) {
  const records = [];
  const boot = Date.now() - os.uptime() * 1000 - 5000;
  for (const dir of dirs) {
    // Count the holder, then tickets in filename order (priority first). Only
    // keep the part of this line up to the last agent the watchdog needs.
    const pending = [];
    let hasAfter = false;
    const add = (file, agent, pid, running) => {
      if (!Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff || !pidAlive(pid)) return;
      const written = fs.statSync(file).mtimeMs;
      if (written < boot) return;
      pending.push({ agent, pid, written, dir, running, hasAfter });
      if (due.has(agent)) records.push(...pending.splice(0));
    };
    try {
      const file = path.join(dir, 'heavy.lock.json');
      const holder = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      add(file, holder.agent, holder.pid, true);
    } catch { /* absent or incomplete */ }
    const queue = path.join(dir, 'queue');
    let names = [];
    try { names = fs.readdirSync(queue); } catch { /* no queue */ }
    for (const name of names.sort()) {
      const ticket = /^(?:0-)?\d{17}-(\d+)$/.exec(name);
      if (!ticket) continue;
      try {
        const file = path.join(queue, name);
        const [, line, after] = fs.readFileSync(file, 'utf8').split(/\r?\n/, 3);
        // A wrapper may defer to later work. Describe ticket order, never run
        // a ticket's PowerShell pattern in the engine to predict start order.
        if (after?.startsWith('after=') && after.length > 6) hasAfter = true;
        add(file, line?.startsWith('agent=') ? line.slice(6).trim() : null, Number(ticket[1]), false);
      } catch { /* already left the queue */ }
    }
  }
  return records;
}

export async function heavyOwners(records, starts = process.platform === 'win32' ? startedAt : null) {
  const owners = new Map();
  const counts = new Map();
  const born = starts && await starts([...new Set(records.map(r => r.pid))]);
  for (const { agent, pid, written, dir, running, hasAfter } of records) {
    if (born && !(born.get(pid) <= written)) continue;
    if (!pidAlive(pid)) continue;
    const ahead = counts.get(dir) || 0;
    counts.set(dir, ahead + 1);
    if (agent && (running || !owners.has(agent))) owners.set(agent, { running, ahead, hasAfter });
  }
  return owners;
}
