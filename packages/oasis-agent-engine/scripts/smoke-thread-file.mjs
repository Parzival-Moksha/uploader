// Run from an isolated checkout: node packages/oasis-agent-engine/scripts/smoke-thread-file.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { ACP_RUNTIMES } from '../src/hermes.js';
import { attachThreadFile, threadFileMode } from '../src/thread-file.js';

/** Same kinds as the page's attachment-kind.ts, so the proof names the player the card already opens. */
function pageKind(file) {
  if (file.isImage) return 'image';
  const type = (file.mediaType || '').toLowerCase();
  if (type.startsWith('audio/')) return 'audio';
  if (type.startsWith('video/')) return 'video';
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (['mp3', 'wav', 'm4a', 'ogg', 'oga', 'opus', 'flac', 'aac'].includes(ext)) return 'audio';
  if (['mp4', 'm4v', 'mov', 'webm'].includes(ext)) return 'video';
  if (['md', 'markdown', 'mdx', 'txt'].includes(ext)) return 'text';
  return 'file';
}
import { readTextFile, sentPageOpener, serveAttachment, writeTextFile } from '../src/files.js';

const dir = await fs.mkdtemp(path.resolve('thread-file-fixtures-'));
const cwd = path.join(dir, 'project');
const outside = path.join(dir, 'project-neighbour');
const scratch = path.join(dir, 'gina-scratch');
await Promise.all([cwd, outside, scratch].map((folder) => fs.mkdir(folder)));
const agent = { id: 'gina-test', name: 'Gina', cwd, secret: 'gina-test-secret' };
const second = { id: 'other-test', name: 'Second', cwd: outside, secret: 'other-test-secret' };
const events = [];
const handle = (file, agentSecret, overrides = {}) => attachThreadFile(file, { via: 'http', agentSecret }, [agent, second], {
  eligible: (self) => !self.allowedOnly,
  scratchFolderFor: (name) => name === agent.name ? scratch : null,
  emit: (...args) => events.push(args),
  ...overrides,
});
const note = path.join(cwd, 'Wizard notes.md');
const picture = path.join(scratch, 'scene.png');
const video = path.join(cwd, 'clip.mp4');
const outsider = path.join(outside, 'outside.md');
const unsafeType = path.join(cwd, 'script.ps1');
const pageHtml = path.join(cwd, 'page.html');
const link = path.join(cwd, 'linked.md');
const junction = path.join(cwd, 'junction');
await Promise.all([
  fs.writeFile(note, '# Thread attachment\n'),
  fs.writeFile(picture, Buffer.from([137, 80, 78, 71])),
  fs.writeFile(video, '0123456789'),
  fs.writeFile(outsider, 'outside fixture'),
  fs.writeFile(unsafeType, 'Write-Output fixture\n'),
  fs.writeFile(pageHtml, '<h1>fixture</h1>'),
]);
await fs.link(outsider, link);
await fs.symlink(outside, junction, process.platform === 'win32' ? 'junction' : 'dir');
const hidden = path.join(cwd, '.env');
const nestedHidden = path.join(cwd, 'sub', '.secret.md');
await fs.mkdir(path.join(cwd, 'sub'));
await fs.writeFile(hidden, 'KEY=fixture\n');
await fs.writeFile(nestedHidden, '# no\n');

assert.throws(() => handle(note, 'wrong'), /own Oasis agent/);
assert.throws(() => handle(note, second.secret), /own Oasis scratch folder/);
assert.throws(() => handle(note, agent.secret, { eligible: () => false }), /cannot attach/);
assert.throws(() => handle(outsider, agent.secret), /own Oasis scratch folder/);
assert.throws(() => handle(path.join(junction, 'outside.md'), agent.secret), /own Oasis scratch folder/);
assert.throws(() => handle(link, agent.secret), /own Oasis scratch folder/);
assert.throws(() => handle(unsafeType, agent.secret), /Markdown or text/);
assert.throws(() => handle(hidden, agent.secret), /starts with a dot/);
assert.throws(() => handle(nestedHidden, agent.secret), /starts with a dot/);
assert.equal(events.length, 0);

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET') {
    await serveAttachment(req.url.slice('/file/'.length), res, req);
    return;
  }
  try {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const { cmd, file, agent: claimedAgent } = JSON.parse(raw);
    assert.equal(cmd, 'attachThreadFile');
    assert.equal(claimedAgent, undefined);
    const data = handle(file, req.headers['x-oasis-agent-secret']);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, data }));
  } catch (error) {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: error.message }));
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
try {
  process.env.OASIS_DATA_DIR = dir;
  const { characterNote } = await import('../src/character.js');
  const card = { fields: { name: 'Gina' } };
  const rendered = characterNote(card, { tools: 'C:/Oasis/me.mjs', showFiles: 'shell' });
  assert.match(rendered, /node "C:\/Oasis\/me\.mjs" send "<file path>"/);
  assert.doesNotMatch(rendered, /SendUserFile/);
  assert.match(characterNote(card), /SendUserFile/);
  assert.doesNotMatch(characterNote(card, { showFiles: false }), /SendUserFile/);

  const script = fileURLToPath(new URL('./me.mjs', import.meta.url));
  const child = spawn(process.execPath, [script, 'send', path.basename(note)], {
    cwd,
    stdio: 'inherit',
    windowsHide: true,
    env: { OASIS_ENGINE_URL: base, OASIS_AGENT_SECRET: agent.secret, OASIS_AGENT_ID: second.id, OASIS_DATA_DIR: dir },
  });
  const [code] = await once(child, 'exit');
  assert.equal(code, 0);
  assert.deepEqual(events.map(([id, kind, event]) => [id, kind, event.name, event.threadOnly]), [
    [agent.id, 'tool.start', 'SendUserFile', true],
    [agent.id, 'tool.end', 'SendUserFile', true],
  ]);
  const [doc] = events.at(-1)[2].attachments;
  await assert.rejects(() => readTextFile(doc.id), /owner's Oasis page/);
  assert.equal((await readTextFile(doc.id, { ownerPage: true })).text, '# Thread attachment\n');
  await assert.rejects(() => writeTextFile(doc.id, 'no'), /owner's Oasis page/);
  const old = await readTextFile(doc.id, { ownerPage: true });
  await writeTextFile(doc.id, '# Owner edit\n', { ownerPage: true, expectedMtimeMs: old.mtimeMs });
  assert.equal(await fs.readFile(note, 'utf8'), '# Owner edit\n');
  handle(picture, agent.secret);
  const [image] = events.at(-1)[2].attachments;
  assert.equal(image.isImage, true);
  const shown = await fetch(`${base}/file/${image.id}`);
  assert.equal(shown.headers.get('content-type'), 'image/png');
  assert.equal((await shown.arrayBuffer()).byteLength, 4);
  handle(video, agent.secret);
  const [clip] = events.at(-1)[2].attachments;
  const partial = await fetch(`${base}/file/${clip.id}`, { headers: { Range: 'bytes=2-5' } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-type'), 'video/mp4');
  assert.equal(await partial.text(), '2345');

  handle(pageHtml, agent.secret);
  const [page] = events.at(-1)[2].attachments;
  assert.equal(page.isImage, false);
  assert.equal(page.mediaType, 'text/html');
  assert.equal(pageKind(page), 'file');
  assert.equal(sentPageOpener(page.id).path, await fs.realpath(pageHtml));
  const pageFetch = await fetch(`${base}/file/${page.id}`);
  assert.equal(pageFetch.status, 200);
  assert.equal(pageFetch.headers.get('content-type'), 'application/octet-stream');
  assert.match(pageFetch.headers.get('content-disposition') || '', /^attachment;/);
  assert.match(pageFetch.headers.get('content-security-policy') || '', /sandbox/);
  await pageFetch.text();

  await fs.rename(note, path.join(cwd, 'original.md'));
  await fs.writeFile(note, 'replacement');
  await assert.rejects(() => readTextFile(doc.id, { ownerPage: true }), /changed/);
  const replaced = await fetch(`${base}/file/${doc.id}`);
  assert.equal(replaced.status, 404);
  await replaced.text();

  const modeOf = (runtime, extra = {}) => threadFileMode({ kind: 'owned', runtime, ...extra }, ACP_RUNTIMES);
  for (const runtime of ['codex', 'grok', 'gemini', 'hermes', 'pi']) assert.equal(modeOf(runtime), 'shell', runtime);
  assert.equal(modeOf('claude'), 'native');
  assert.equal(modeOf('hermes', { remote: { host: 'elsewhere' } }), 'off');
  assert.equal(modeOf('pi', { allowedOnly: true }), 'off');
  assert.equal(threadFileMode({ kind: 'observer', runtime: 'codex' }, ACP_RUNTIMES), 'off');
  assert.throws(() => attachThreadFile(path.join(cwd, 'original.md'), { via: 'http', agentSecret: agent.secret }, [{ ...agent, kind: 'owned', runtime: 'claude' }], {
    eligible: (self) => threadFileMode(self, ACP_RUNTIMES) === 'shell',
    scratchFolderFor: (name) => name === agent.name ? scratch : null,
    emit: () => { throw new Error('claude must not emit'); },
  }), /cannot attach/);
  const indexSrc = await fs.readFile(fileURLToPath(new URL('../src/index.js', import.meta.url)), 'utf8');
  assert.match(indexSrc, /threadFileMode\(agent, ACP_RUNTIMES\)/);
  assert.match(indexSrc, /threadFileMode\(a, ACP_RUNTIMES\) === 'shell'/);

  const samples = 'C:/oasis-scratch/wizard/attachment-live-test-20261207';
  const live = [
    ['Wizard attachment test.md', 'text', null],
    ['Wizard image test.png', 'image', 'image/png'],
    ['Wizard video test.mp4', 'video', 'video/mp4'],
    ['Wizard audio test.wav', 'audio', 'audio/wav'],
  ];
  for (const [name, kind, type] of live) {
    const to = path.join(cwd, name);
    await fs.copyFile(path.join(samples, name), to);
    handle(to, agent.secret);
    const cardEvent = events.at(-1)[2];
    assert.equal(cardEvent.name, 'SendUserFile', name);
    const [file] = cardEvent.attachments;
    assert.equal(pageKind(file), kind, name);
    if (type) assert.equal(file.mediaType, type, name);
    const ranged = kind === 'audio' || kind === 'video';
    const bytes = await fetch(`${base}/file/${file.id}`, { headers: ranged ? { Range: 'bytes=0-3' } : {} });
    assert.equal(bytes.status, ranged ? 206 : 200, name);
    if (type) assert.equal(bytes.headers.get('content-type'), type, name);
    const body = Buffer.from(await bytes.arrayBuffer());
    if (name.endsWith('.wav')) assert.equal(body.toString('ascii'), 'RIFF');
    if (name.endsWith('.png')) assert.deepEqual([...body.subarray(0, 4)], [137, 80, 78, 71]);
    if (name.endsWith('.md')) assert.equal(body.toString('utf8'), await fs.readFile(to, 'utf8'));
  }

  for (const runtime of ['hermes', 'pi']) {
    const before = events.length;
    attachThreadFile(path.join(cwd, live[0][0]), { via: 'http', agentSecret: agent.secret }, [{ ...agent, kind: 'owned', runtime }], {
      eligible: (self) => threadFileMode(self, ACP_RUNTIMES) === 'shell',
      scratchFolderFor: (name) => name === agent.name ? scratch : null,
      emit: (...args) => events.push(args),
    });
    assert.equal(events.length, before + 2, runtime);
    assert.equal(events.at(-1)[2].name, 'SendUserFile', runtime);
  }

  console.log('PASS: CLI identity, scoped paths, thread attachment, Markdown editor, image HTTP, video ranges, four live samples, Codex Grok Gemini proved, Hermes Pi included, Claude native');
} finally {
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(dir, { recursive: true, force: true });
}
