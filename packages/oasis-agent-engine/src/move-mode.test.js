// node --test packages/oasis-agent-engine/src/move-mode.test.js
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { hermesCommand, runtimeModeFor } from './hermes.js';
import { OWNER_RULE_FILE, asksLine, carriedMode, keepsOwnerRule, modeItRan, wontAsk } from './move-mode.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-move-mode-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
const fits = (app) => (m) => app === 'claude' || runtimeModeFor(app, m).ok;
/** The mode an agent leaves with, for every app. */
const goes = (agent, to, strict = false) => carriedMode({ from: agent.runtime || 'claude', ran: modeItRan(agent), strict, fits: fits(to) });

test('bypass goes along only when Claude itself ran in it', () => {
  for (const to of ['codex', 'grok', 'gemini']) {
    assert.equal(goes({ permissionMode: null, effectivePermissionMode: 'bypassPermissions' }, to), 'bypassPermissions', to);
    assert.equal(goes({ permissionMode: 'bypassPermissions', effectivePermissionMode: 'bypassPermissions' }, to), 'bypassPermissions', to);
    // Set to bypass, but Claude's settings forbid it, or it has not said its mode yet.
    for (const said of ['default', 'plan', 'auto', null]) assert.equal(goes({ permissionMode: 'bypassPermissions', effectivePermissionMode: said }, to), 'default', `own bypass, said ${said} -> ${to}`);
    for (const said of [null, undefined, '', 'default', 'plan', 'acceptEdits', 'dontAsk', 'auto', 'something new']) {
      assert.equal(goes({ permissionMode: null, effectivePermissionMode: said }, to), 'default', `${said} -> ${to}`);
      assert.equal(goes({ permissionMode: said, effectivePermissionMode: null }, to), 'default', `own ${said} -> ${to}`);
    }
  }
  assert.equal(goes({ effectivePermissionMode: 'bypassPermissions' }, 'hermes'), 'default', 'Hermes has no bypass: it asks');
});

test('his own later mode goes before an older report', () => {
  assert.equal(goes({ permissionMode: 'default', effectivePermissionMode: 'bypassPermissions' }, 'gemini'), 'default');
});

test('Strict never lets a mode through that was only reported', () => {
  assert.equal(goes({ effectivePermissionMode: 'bypassPermissions' }, 'gemini', true), 'default');
  assert.equal(goes({ permissionMode: 'bypassPermissions', effectivePermissionMode: 'bypassPermissions' }, 'gemini', true), 'bypassPermissions');
});

test('a second move carries what it was moved with, and a standing bypass on Gemini is nobody\'s mode', () => {
  assert.equal(goes({ runtime: 'gemini', permissionMode: 'default', effectivePermissionMode: 'default' }, 'codex'), 'default');
  assert.equal(goes({ runtime: 'gemini', permissionMode: 'bypassPermissions', effectivePermissionMode: 'bypassPermissions' }, 'codex'), 'bypassPermissions');
  assert.equal(goes({ runtime: 'gemini', permissionMode: 'bypassPermissions', effectivePermissionMode: 'bypassPermissions', beforeStanding: { mode: null } }, 'codex'), 'default');
  assert.equal(goes({ runtime: 'codex', permissionMode: 'agent-full-access' }, 'claude'), 'bypassPermissions');
  assert.equal(goes({ runtime: 'codex', permissionMode: 'bypassPermissions', effectivePermissionMode: 'agent' }, 'gemini'), 'default', 'Codex did not take full access');
  assert.equal(goes({ runtime: 'gemini', permissionMode: 'bypassPermissions', effectivePermissionMode: null }, 'codex'), 'bypassPermissions', 'its program is gone, its launch was in bypass');
  assert.equal(goes({ runtime: 'codex', effectivePermissionMode: 'agent' }, 'claude'), 'default');
  assert.equal(goes({ runtime: 'grok', permissionMode: 'dontAsk' }, 'codex'), 'default');
});

test('every mode handed over has a name each app takes', () => {
  assert.equal(runtimeModeFor('codex', 'default').mode, 'read-only');
  assert.equal(runtimeModeFor('hermes', 'default').mode, 'default');
  for (const app of ['codex', 'grok', 'gemini', 'hermes']) assert.ok(runtimeModeFor(app, 'default').ok, app);
});

test('Grok that must ask is told so at its start, apart from any shared Grok', () => {
  const was = process.env.OASIS_GROK_BIN;
  process.env.OASIS_GROK_BIN = 'grok-stand-in';
  try {
    assert.deepEqual(hermesCommand({ runtime: 'grok', permissionMode: 'default', mustAsk: true }), ['grok-stand-in', '--permission-mode', 'default', 'agent', '--no-leader', 'stdio']);
    assert.deepEqual(hermesCommand({ runtime: 'grok', permissionMode: 'default' }), ['grok-stand-in', 'agent', 'stdio']);
  } finally { if (was === undefined) delete process.env.OASIS_GROK_BIN; else process.env.OASIS_GROK_BIN = was; }
});

test('the owner\'s rule: only { "on": true } is on', () => {
  const file = path.join(tmp, OWNER_RULE_FILE);
  assert.equal(keepsOwnerRule(file), false, 'missing');
  for (const odd of ['', '{', 'true', '1', 'null', '[]', '[true]', '"on"', '{}', '{"on":1}', '{"on":"true"}', '{"on":false}', '{"On":true}', '[{"on":true}]']) { put(file, odd); assert.equal(keepsOwnerRule(file), false, odd); }
  put(file, '{"on":true}');
  assert.equal(keepsOwnerRule(file), true);
  assert.equal(keepsOwnerRule(tmp), false, 'a folder');
});

test('Grok is not a place that asks while Claude\'s settings tell it otherwise', () => {
  const home = path.join(tmp, 'home'); const cwd = path.join(tmp, 'repo', 'a', 'b');
  fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(cwd, { recursive: true }); fs.mkdirSync(path.join(tmp, 'repo', '.git'));
  assert.equal(wontAsk('grok', { cwd, home }), null);
  const mine = path.join(home, '.claude', 'settings.json');
  for (const mode of ['auto', 'bypassPermissions', 'acceptEdits', 'dontAsk', 'new one']) { put(mine, JSON.stringify({ permissions: { defaultMode: mode } })); assert.match(wontAsk('grok', { cwd, home }), /without asking/, mode); }
  put(mine, JSON.stringify({ defaultMode: 'auto' })); assert.match(wontAsk('grok', { cwd, home }), /auto/);
  put(mine, '{ broken'); assert.match(wontAsk('grok', { cwd, home }), /cannot be read/);
  for (const mode of ['default', 'plan']) { put(mine, JSON.stringify({ permissions: { defaultMode: mode } })); assert.equal(wontAsk('grok', { cwd, home }), null); }
  put(path.join(tmp, 'repo', '.claude', 'settings.local.json'), '{"permissions":{"defaultMode":"bypassPermissions"}}');
  assert.match(wontAsk('grok', { cwd, home }), /bypassPermissions/, 'the folder\'s own');
  assert.equal(wontAsk('codex', { cwd, home }), null);
});

test('Hermes only when its own approvals are manual', () => {
  const hermesHome = path.join(tmp, 'hermes'); const conf = path.join(hermesHome, 'config.yaml'); const env = {};
  for (const [text, ok] of [['model: x\n', true], ['approvals:\n  mode: manual\n  timeout: 60\nother:\n  mode: off\n', true], ['approvals:\n  timeout: 60\n', true], ['approvals:\n  mode: off\n', false], ['approvals:\r\n  # why\r\n  mode: "smart"\r\n', false], ['approvals: { mode: off }\n', false], ['approvals:\n  mode: false\n', false]]) {
    put(conf, text); assert.equal(wontAsk('hermes', { hermesHome, env }) === null, ok, text);
  }
  put(conf, 'approvals:\n  mode: manual\n');
  assert.match(wontAsk('hermes', { hermesHome, env: { HERMES_YOLO_MODE: '1' } }), /YOLO/);
});

test('the line says in plain words whether it asks there', () => {
  assert.equal(asksLine({ to: 'Gemini', app: 'gemini', mode: 'default' }), 'It asks you before it runs commands there.');
  for (const [app, mode] of [['gemini', 'bypassPermissions'], ['codex', 'agent-full-access'], ['grok', 'dontAsk'], ['hermes', 'dont_ask']]) assert.equal(asksLine({ to: 'X', app, mode }), 'It asks nothing there, as before.');
  assert.match(asksLine({ to: 'Codex', app: 'codex', mode: null }), /set in Codex itself/);
});
