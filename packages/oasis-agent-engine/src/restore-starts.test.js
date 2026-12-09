import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Journal } from './journal.js';
import { RestoreStarts, RESTORE_START_GAP_MS, stillHoldsRestoreSession } from './restore-starts.js';

test('paces 47 restore starts and puts the owner’s preferred agent first', async () => {
  let time = 0;
  const queue = new RestoreStarts({ now: () => time, wait: async (ms) => { time += ms; } });
  const attempts = [];
  const jobs = Array.from({ length: 47 }, (_, i) => queue.add(String(i), () => attempts.push({ i, time })));
  queue.prefer('46');
  await Promise.all([queue.run(() => false), ...jobs]);
  assert.equal(attempts[0].i, 46);
  assert.equal(attempts[46].time, 46 * RESTORE_START_GAP_MS);
  for (let i = 1; i < attempts.length; i++) assert.equal(attempts[i].time - attempts[i - 1].time, 250);
});

test('an owner message can move its pending agent ahead while replay continues', async () => {
  let finishReplay;
  const replay = new Promise((resolve) => { finishReplay = resolve; });
  let time = 0;
  const queue = new RestoreStarts({ now: () => time, wait: async (ms) => { time += ms; queue.prefer('owner-target'); } });
  const attempts = [];
  const first = queue.add('first', () => { attempts.push('first'); return { replay }; });
  const second = queue.add('ordinary', () => attempts.push('ordinary'));
  const third = queue.add('owner-target', () => attempts.push('owner-target'));
  await queue.run(() => false);
  assert.deepEqual(attempts, ['first', 'owner-target', 'ordinary']);
  const result = await first;
  assert.equal(result.replay, replay);
  finishReplay();
  await Promise.all([result.replay, second, third]);
});

test('a failed attempt does not stop the queue, and shutdown drops pending starts', async () => {
  let stopping = false;
  let time = 0;
  const queue = new RestoreStarts({ now: () => time, wait: async (ms) => { time += ms; } });
  const first = assert.rejects(queue.add('failed', () => { throw new Error('test failure'); }), /test failure/);
  const second = queue.add('stops', () => { stopping = true; });
  const third = queue.add('pending', () => assert.fail('spawn after shutdown'));
  await queue.run(() => stopping);
  await Promise.all([first, second]);
  assert.equal(await third, null);
});

test('a preferred agent waiting for an old process leaves the launch slots available', async () => {
  let reportHeld;
  const preflight = new Promise((resolve) => { reportHeld = resolve; });
  let time = 0;
  const queue = new RestoreStarts({ now: () => time, wait: async (ms) => { time += ms; } });
  const launched = [];
  const held = queue.add('held', holder => holder, () => preflight);
  const first = queue.add('first', () => launched.push(time));
  const second = queue.add('second', () => launched.push(time));
  queue.prefer('held');
  const running = queue.run(() => false);
  await Promise.all([first, second]);
  assert.deepEqual(launched, [0, 250]);
  const holder = { pid: 123 };
  reportHeld(holder);
  assert.equal(await held, holder);
  await running;
  const released = queue.add('held', () => launched.push(time));
  await Promise.all([released, queue.run(() => false)]);
  assert.deepEqual(launched, [0, 250, 500]);
});

test('registered session changes and a reused holder PID release the original session', () => {
  const holder = { pid: 123, sessionId: 'original', created: 123000 };
  assert.equal(stillHoldsRestoreSession(holder, { sessionId: 'original' }, { created: 123000 }), true);
  assert.equal(stillHoldsRestoreSession(holder, { sessionId: 'original' }, { created: 456000 }), false);
  assert.equal(stillHoldsRestoreSession(holder, { sessionId: 'another' }, null), false);
  assert.equal(stillHoldsRestoreSession(holder, null, null), true);
  assert.equal(stillHoldsRestoreSession({ ...holder, created: null }, { sessionId: 'original' }, { name: 'notepad.exe' }), false);
  assert.equal(stillHoldsRestoreSession({ ...holder, created: null }, { sessionId: 'original' }, { name: 'claude.exe' }), true);
  const registeredAt = 1_797_000_000_000;
  assert.equal(stillHoldsRestoreSession({ ...holder, created: null, registeredAt }, null, { created: registeredAt + 1 }), false);
});

test('the last owner target survives a planned restart alongside queued messages', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-restore-starts-'));
  const file = path.join(tmp, 'journal.json');
  try {
    const journal = new Journal(file);
    journal.load();
    assert.equal(journal.data.lastOwnerAgentId, null);
    journal.noteOwnerAgent('owner-target');
    journal.queue('owner-target', { uuid: 'message-1', text: 'a queued message' });
    journal.stop();
    const restarted = new Journal(file);
    restarted.load();
    assert.equal(restarted.data.lastOwnerAgentId, 'owner-target');
    assert.equal(restarted.queuedFor('owner-target')[0].uuid, 'message-1');
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmdirSync(tmp);
  }
});
