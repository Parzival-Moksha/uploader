// Who else has a session open (session-holders.js; 24 Dec: the engine took its own leftover note for a stranger and let
// Tyler go, one minute after an account change).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { OwnProcesses, SessionHolders } from './session-holders.js';

const S = 'session-1';
const T = 1_798_000_000_000;
const child = (pid) => Object.assign(new EventEmitter(), { pid });
const note = (pid, startedAt = T, more = {}) => ({ pid, sessionId: S, startedAt, statusUpdatedAt: startedAt, entrypoint: 'sdk-cli', ...more });

function setup({ entries, programs = {}, clock = { t: T }, claude = () => true }) {
  const own = new OwnProcesses({ now: () => clock.t });
  const reads = [];
  const logs = [];
  const holders = new SessionHolders({
    entries: () => entries, own, log: (m) => logs.push(m), looksLikeClaude: claude,
    read: async (pid) => { reads.push(pid); const p = programs[pid]; return p === 'unreadable' || !p ? null : { pid, ...p }; },
    alive: (pid) => Boolean(programs[pid]),
  });
  return { own, holders, reads, logs, clock };
}

test('a process the engine started is no stranger: running, being replaced, or just ended', async () => {
  const programs = { 10: { name: 'claude.exe', created: T - 1000 } };
  const { own, holders, clock } = setup({ entries: [note(10)], programs });
  const old = child(10);
  own.started(old);
  own.started(child(11)); // its replacement on the new account
  assert.deepEqual(await holders.strangers(S), []);
  clock.t = T + 60_000;
  old.emit('exit', 0);
  assert.deepEqual(await holders.strangers(S), []);
});

test('its note left behind, the number given to another program: still no stranger', async () => {
  for (const name of ['chrome.exe', 'node.exe', 'claude.exe']) {
    const { own, holders, clock } = setup({ entries: [note(10)], programs: { 10: { name, created: T + 90_000 } } });
    const old = child(10);
    own.started(old);
    clock.t = T + 60_000;
    old.emit('exit', 0);
    assert.deepEqual(await holders.strangers(S), [], name);
  }
});

test('a leftover of an earlier engine run is told by the program\'s start, looked at once', async () => {
  const { holders, reads, logs } = setup({ entries: [note(10)], programs: { 10: { name: 'node.exe', created: T + 5000 } } });
  assert.deepEqual(await holders.strangers(S), []);
  assert.deepEqual(await holders.strangers(S), []);
  assert.deepEqual(holders.candidates(S), []);
  assert.deepEqual(reads, [10]);
  assert.equal(logs.length, 1);
});

test('a session opened in a terminal is a stranger, also on a number that was the engine\'s before', async () => {
  const programs = { 20: { name: 'claude.exe', created: T + 100_000 } };
  const open = note(20, T + 101_000, { entrypoint: 'cli' });
  const { own, holders, clock } = setup({ entries: [open], programs });
  assert.deepEqual(await holders.strangers(S), [open]);
  const old = child(20);
  own.started(old);
  clock.t = T + 60_000;
  old.emit('exit', 0);
  assert.deepEqual(await holders.strangers(S), [open]);
});

test('a real stranger beside a leftover note is still found; another session is none of this one\'s business', async () => {
  const real = note(20, T + 1000);
  const { holders } = setup({ entries: [note(10), { ...note(30), sessionId: 'other' }, real], programs: { 10: { name: 'node.exe', created: T + 5000 }, 20: { name: 'claude.exe', created: T }, 30: { name: 'claude.exe', created: T } } });
  assert.deepEqual(await holders.strangers(S), [real]);
});

test('a program that cannot be read: a few rounds before an agent is let go, at once for a summon', async () => {
  const e = note(20);
  const { holders } = setup({ entries: [e], programs: { 20: 'unreadable' } });
  assert.deepEqual(await holders.strangers(S), []);
  assert.deepEqual(await holders.strangers(S), []);
  assert.deepEqual(await holders.strangers(S), [{ ...e, unchecked: true }]);
  const summon = setup({ entries: [e], programs: { 20: 'unreadable' } });
  assert.deepEqual(await summon.holders.strangers(S, { sure: true }), [{ ...e, unchecked: true }]);
  const other = setup({ entries: [e], programs: { 20: 'unreadable' }, claude: () => false });
  assert.deepEqual(await other.holders.strangers(S, { sure: true }), []);
});

test('it ended while it was looked at: nobody holds it', async () => {
  const { holders } = setup({ entries: [note(20)], programs: {} });
  assert.deepEqual(await holders.strangers(S, { sure: true }), []);
});
