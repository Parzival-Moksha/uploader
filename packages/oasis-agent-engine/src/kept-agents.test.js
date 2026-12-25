// An agent the engine let go of stays the same agent (kept-agents.js; 24 Dec: Tyler).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dropKeptAgent, keepAgent, keptAgent, keptAgentsFileFor, returnProblem, specForReturn } from './kept-agents.js';
import { resolveOrigin, originWords } from './origin.js';

const agent = (entry = {}, identity = 'ident-1') => ({
  sessionId: 'thread-2', identity, cwd: path.resolve('work'),
  rosterEntry: () => ({ id: 'agent-1a2b', name: 'Tyler', cwd: 'C:\\work', sessionId: 'thread-2', ...(identity ? { identity } : {}), model: 'claude-opus-5-6', permissionMode: 'bypassPermissions', effort: 'high', voiceChoice: 'lolo', stretches: [{ sessionId: 'ident-1' }], pid: 42, turnOpenAt: 5, parked: { until: 1 }, bookedMove: { runtime: 'grok' }, schedule: { every: '6h' }, ...entry }),
});
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-kept-agents-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return keptAgentsFileFor(path.join(dir, 'agent-engine.local.json'));
}

test('what it was is kept and comes back on a plain summon; what belonged to that moment is not', (t) => {
  const file = scratch(t);
  assert.equal(path.basename(file), 'agent-engine.kept-agents.local.json');
  keepAgent(file, agent(), { waiting: [{ uuid: 'u1', text: 'hello' }, { uuid: 'u2', text: 'carry on', resume: true }] });
  const kept = keptAgent(file, 'thread-2');
  assert.deepEqual(kept.waiting.map((e) => e.uuid), ['u1']);
  const spec = specForReturn(kept, { name: undefined, model: undefined, permissionMode: undefined, chrome: undefined });
  assert.deepEqual(spec, { id: 'agent-1a2b', name: 'Tyler', identity: 'ident-1', model: 'claude-opus-5-6', permissionMode: 'bypassPermissions', effort: 'high', voiceChoice: 'lolo', stretches: [{ sessionId: 'ident-1' }] });
  dropKeptAgent(file, 'thread-2');
  assert.equal(keptAgent(file, 'thread-2'), null);
});

test('an agent of a build, or on another app, is not kept', (t) => {
  const file = scratch(t);
  assert.equal(keepAgent(file, agent({ building: { title: 'x' } })), false);
  assert.equal(keepAgent(file, agent({ runtime: 'grok' })), false);
  assert.equal(keptAgent(file, 'thread-2'), null);
});

test('an agent on its first thread keeps that as its identity', (t) => {
  const file = scratch(t);
  keepAgent(file, agent({}, null));
  assert.equal(keptAgent(file, 'thread-2').spec.identity, 'thread-2');
});

test('what the summon names wins, except for the limits of a locked agent or one on its allowed list', (t) => {
  const file = scratch(t);
  keepAgent(file, agent());
  assert.equal(specForReturn(keptAgent(file, 'thread-2'), { model: 'claude-sonnet-5-6', permissionMode: 'default' }).permissionMode, 'default');
  for (const limit of [{ locked: true }, { allowedOnly: true }]) {
    keepAgent(file, agent({ ...limit, permissionMode: 'default', allowedTools: ['Read'] }));
    const spec = specForReturn(keptAgent(file, 'thread-2'), { model: 'claude-sonnet-5-6', permissionMode: 'bypassPermissions', allowedTools: ['Bash'], worldTools: true });
    assert.equal(spec.permissionMode, 'default');
    assert.deepEqual(spec.allowedTools, ['Read']);
    assert.equal(spec.worldTools, undefined);
    assert.equal(spec.model, 'claude-sonnet-5-6');
  }
});

test('an agent with limits comes back only in its own folder: its rules are relative to it', (t) => {
  const file = scratch(t);
  keepAgent(file, agent());
  assert.equal(returnProblem(keptAgent(file, 'thread-2'), path.resolve('elsewhere')), null);
  for (const limit of [{ locked: true }, { allowedOnly: true }]) {
    keepAgent(file, agent(limit));
    const kept = keptAgent(file, 'thread-2');
    assert.equal(returnProblem(kept, path.resolve('work')), null);
    assert.match(returnProblem(kept, path.resolve('work', 'sub')), /limits belong to its folder/);
    assert.match(returnProblem({ ...kept, cwd: null }, path.resolve('work')), /limits belong to its folder/);
  }
});

test('its id is not taken twice, and odd names or files find nothing', (t) => {
  const file = scratch(t);
  assert.equal(keptAgent(file, 'thread-2'), null);
  keepAgent(file, agent());
  assert.equal(specForReturn(keptAgent(file, 'thread-2'), {}, { idTaken: () => true }).id, undefined);
  assert.equal(keptAgent(file, '__proto__'), null);
  assert.equal(keptAgent(file, 'thread-2', Date.now() + 31 * 24 * 3600_000), null);
  fs.writeFileSync(file, 'not json');
  assert.equal(keptAgent(file, 'thread-2'), null);
});

test('a line of the engine is never signed as the owner', () => {
  for (const source of ['engine', 'scratch sweep']) assert.equal(originWords(resolveOrigin({ source })), 'the Oasis engine');
  assert.equal(resolveOrigin({ ctx: { via: 'http' }, source: 'engine' }).kind, 'unverified');
});
