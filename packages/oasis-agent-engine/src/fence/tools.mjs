// The only tools of a fenced agent (fence.js), loaded into its Pi with -e. This file runs OUTSIDE the wall, so it opens no
// file, resolves no path and starts nothing the model named: it hands each call to wall.py and gives back what came out.
import { spawn } from 'node:child_process';
import { Type } from 'typebox';
import { wallCommand, wallEnv } from '../fence.js';

const F = JSON.parse(process.env.OASIS_FENCE);
const MAX = 50000; // characters of one answer
const TELLS = 3; // messages to the trainer per turn: each one starts a turn of a paid agent
const NOISE = /^Failed to find real location of .*\r?\n/gm; // python.exe inside a container, harmless

// Runs inside the wall. One JSON line in; the text it prints is the answer; exit 1 = an error for the model.
const FILES = String.raw`
import json, os, sys
a = json.loads(sys.stdin.buffer.read()); p = a['path']
def fail(m): print(m); sys.exit(1)
def load():
    b = open(p, 'rb').read()
    if b'\0' in b[:8000]: fail('not a text file (%d bytes)' % len(b))
    return b.decode('utf-8', 'replace')
try:
    if a['op'] == 'read':
        if os.path.isdir(p):
            r = sorted(os.scandir(p), key=lambda e: e.name.lower())
            print('\n'.join(e.name + ('/' if e.is_dir(follow_symlinks=False) else '  %d bytes' % e.stat(follow_symlinks=False).st_size) for e in r) or '(empty folder)')
        else:
            ls = load().splitlines(); s = max(1, int(a.get('offset') or 1)); n = max(1, min(int(a.get('limit') or 2000), 2000)); out = '\n'.join(ls[s - 1:s - 1 + n])
            if len(out) > ${MAX - 200}: out = out[:${MAX - 200}] + '\n[cut here: read on with offset and limit]'
            elif s - 1 + n < len(ls): out += '\n[%d more lines: read on with offset %d]' % (len(ls) - s + 1 - n, s + n)
            print(out)
    elif a['op'] == 'write':
        d = os.path.dirname(p)
        if d: os.makedirs(d, exist_ok=True)
        with open(p, 'w', encoding='utf-8', newline='') as f: f.write(a['content'])
        print('written: %d characters' % len(a['content']))
    else:
        t = load(); o = t
        for i, e in enumerate(a['edits']):
            x, y = e['oldText'], e['newText']
            if x and x not in t and '\r\n' in t: x, y = x.replace('\r\n', '\n').replace('\n', '\r\n'), y.replace('\r\n', '\n').replace('\n', '\r\n')
            c = t.count(x) if x else 0
            if c != 1: fail('edit %d: oldText is there %d times, it must be there once. Nothing was changed.' % (i + 1, c))
            t = t.replace(x, y)
        if t == o: fail('nothing would change')
        with open(p, 'w', encoding='utf-8', newline='') as f: f.write(t)
        print('changed: %d edits' % len(a['edits']))
except PermissionError: fail('no access: outside your desk, or not yours to change')
except OSError as e: fail('%s: %s' % (type(e).__name__, e.strerror))
`;

/** One run inside the wall -> { code, text }. Stopped: the wall's process ends, and with it everything it started. */
function wall(args, input, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('stopped'));
    const [exe, ...rest] = wallCommand(F, 'run', args);
    const p = spawn(exe, rest, { env: wallEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const out = []; let err = '';
    const stop = () => p.kill();
    signal?.addEventListener('abort', stop, { once: true });
    p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => { err += d; });
    p.stdin.on('error', () => { /* it ended before it read */ });
    p.on('error', (e) => reject(new Error(`the wall did not start (${e.code || e.message}): nothing was run`)));
    p.on('close', (code) => {
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) return reject(new Error('stopped'));
      if (code === 125) return reject(new Error(`the wall did not stand, nothing was run. ${err.trim().slice(-300)}`));
      return resolve({ code: code ?? 1, text: Buffer.concat(out).toString('utf8').replace(NOISE, '') });
    });
    p.stdin.end(input);
  });
}
const clip = (t) => (t.length > MAX ? `${t.slice(0, MAX / 2)}\n[... ${t.length - MAX} characters left out ...]\n${t.slice(-MAX / 2)}` : t);
const answer = (text) => ({ content: [{ type: 'text', text: clip(text).trim() || '(no output)' }], details: {} });
const file = async (body, signal) => { const r = await wall(['--stdin', '--', `${F.read[0]}\\python.exe`, '-I', '-c', FILES], JSON.stringify(body), signal); if (r.code) throw new Error(clip(r.text).trim() || `exit ${r.code}`); return answer(r.text); };

function tell(text) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [F.say, F.trainer, '-'], { env: { ...wallEnv(), ...Object.fromEntries(['OASIS_AGENT_ID', 'OASIS_AGENT_NAME', 'OASIS_AGENT_SECRET', 'OASIS_ENGINE_URL', 'OASIS_DATA_DIR', 'OASIS_TOKEN_FILE'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])) }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let err = '';
    p.stdout.resume(); p.stderr.on('data', (d) => { err += d; }); p.stdin.on('error', () => { /* it ended before it read */ });
    p.on('error', reject);
    p.on('close', (code) => (code ? reject(new Error(`not sent: ${err.trim().slice(-300)}`)) : resolve()));
    p.stdin.end(text);
  });
}

export default function (pi) {
  let told = 0;
  pi.on('agent_start', () => { told = 0; });
  const at = Type.String({ description: 'Path, relative to your desk' });
  pi.registerTool({ name: 'read', label: 'read', description: 'Read a text file of your desk, at most 2000 lines at once, or list a folder ("." is the desk).', parameters: Type.Object({ path: at, offset: Type.Optional(Type.Number({ description: 'First line, from 1' })), limit: Type.Optional(Type.Number({ description: 'How many lines' })) }), execute: (_id, a, signal) => file({ op: 'read', path: a.path, offset: a.offset, limit: a.limit }, signal) });
  pi.registerTool({ name: 'write', label: 'write', executionMode: 'sequential', description: 'Write a file in your desk, with its folders. An existing file is replaced.', parameters: Type.Object({ path: at, content: Type.String() }), execute: (_id, a, signal) => file({ op: 'write', path: a.path, content: a.content }, signal) });
  pi.registerTool({ name: 'edit', label: 'edit', executionMode: 'sequential', description: 'Replace exact text in a file of your desk. Each oldText must be in the file exactly once.', parameters: Type.Object({ path: at, edits: Type.Array(Type.Object({ oldText: Type.String(), newText: Type.String() }), { minItems: 1 }) }), execute: (_id, a, signal) => file({ op: 'edit', path: a.path, edits: a.edits }, signal) });
  pi.registerTool({
    name: 'shell', label: 'shell', executionMode: 'sequential', description: 'Run one command line in Windows cmd.exe, in your desk. python and node are there (in node, start another program only with stdio "inherit"; no pipes to it). No network. Everything it started ends with it.',
    parameters: Type.Object({ command: Type.String({ description: 'One line; for more, write a script and run it' }), timeout: Type.Optional(Type.Number({ description: 'Seconds, 120 unless you say so, 600 at most' })) }),
    async execute(_id, a, signal) {
      const line = String(a.command).trim();
      if (!line || /[\r\n\0]/.test(line)) throw new Error('one line, please: write a script with write and run it');
      if (line.length > 7000) throw new Error('too long for one line: write a script with write and run it');
      const s = Math.max(1, Math.min(Math.round(Number(a.timeout) || 120), 600));
      const r = await wall(['--seconds', String(s), '--shell'], line, signal);
      if (!r.code) return answer(r.text);
      throw new Error(`${clip(r.text).trim()}\n${r.code === 124 ? `[stopped after ${s} seconds]` : r.code === 126 ? '[stopped: it wrote over 2 GB; files over 1 GB were removed]' : `[exit ${r.code}]`}`.trim());
    },
  });
  pi.registerTool({
    name: 'tell_trainer', label: 'tell_trainer', executionMode: 'sequential', description: `Send a message to ${F.trainer}, your trainer: a job is done, or you cannot go on. The only one you can write to.`,
    parameters: Type.Object({ text: Type.String({ description: 'What happened, short; which files in your desk to look at' }) }),
    async execute(_id, a) {
      const text = String(a.text).trim().slice(0, 4000);
      if (!text) throw new Error('nothing to send');
      if (told >= TELLS) throw new Error(`${TELLS} messages in one turn are enough: put the rest in your answer`);
      told += 1;
      await tell(`From my fenced desk (${F.desk}): ${text}`);
      return answer(`sent to ${F.trainer}`);
    },
  });
}
