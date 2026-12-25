// The permission mode an agent gets when the Oasis moves it to another app by itself (its plan ran out). Anorakdev,
// 25 Dec: "A person whose Claude asks before a command must not lose that question because their plan ran out."
// Bypass goes along only when the agent really ran in bypass; everything else, and everything not known, asks there.
// The owner's own village keeps what he ordered on 25 Dec through a file of its own (keepsOwnerRule). A move somebody
// makes by hand does not come through here. Tested in move-mode.test.js and agent-engine-move-mode.test.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** In the engine's data folder, beside the roster. Only { "on": true } counts. No command of the engine writes it. */
export const OWNER_RULE_FILE = 'agent-engine.auto-move-bypass.local.json';

/** Does this village keep the moves as they were before (the owner's)? Missing, empty, broken or odd: no. */
export function keepsOwnerRule(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw) && raw.on === true;
  } catch { return false; }
}

/** The modes in which an app asks nothing, by the app the agent leaves. */
const asksNothingOn = (app, mode) => mode === 'bypassPermissions' || (app === 'codex' && mode === 'agent-full-access');

/**
 * What an agent runs in now, for a move that starts now: { mode, own }. own: the mode set on the agent itself; it goes
 * before what the app reported, which can be older (a mode set while no process ran), except a bypass: that one counts
 * only when the app really ran in it (Claude's settings can forbid bypass, and it then asks: Hacker, 25 Dec). Claude
 * always says its mode, so no word from it is not known; another app that said nothing was started in the mode set. A
 * bypass that only the standing pick for Gemini gave is not a mode it had: then it is the one from before, and none
 * there is not known.
 */
export function modeItRan({ runtime = 'claude', permissionMode = null, effectivePermissionMode = null, beforeStanding = null } = {}) {
  if (runtime === 'gemini' && permissionMode === 'bypassPermissions' && beforeStanding) return { mode: beforeStanding.mode || null, own: true };
  const said = effectivePermissionMode || null;
  if (permissionMode && asksNothingOn(runtime, permissionMode) && (said ? !asksNothingOn(runtime, said) : runtime === 'claude')) return { mode: said, own: false };
  if (permissionMode) return { mode: permissionMode, own: true };
  return { mode: said, own: false };
}

/**
 * The mode to hand over: always one with a name, 'bypassPermissions' or 'default' (each app's asking mode, hermes.js
 * runtimeModeFor). ran: modeItRan. fits(mode): whether the new app has it; bypass with no equal there asks.
 * Strict permissions never lets a mode widen that was only reported.
 */
export function carriedMode({ from, ran, strict = false, fits = () => true }) {
  if (!asksNothingOn(from, ran?.mode) || (strict && !ran.own) || !fits('bypassPermissions')) return 'default';
  return 'bypassPermissions';
}

const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { return e?.code === 'ENOENT' || e?.code === 'ENOTDIR' ? null : ''; } };

/** The Claude settings files Grok takes its mode from too: his own, the managed one, and those from the folder upwards. */
function claudeSettingsFiles(cwd, home) {
  const inDir = (dir) => ['settings.json', 'settings.local.json'].map((f) => path.join(dir, '.claude', f));
  const files = [...inDir(home), ...(process.platform === 'win32' ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode', 'managed-settings.json')]
    : ['/etc/claude-code/managed-settings.json', '/Library/Application Support/ClaudeCode/managed-settings.json'])];
  for (let dir = path.resolve(cwd || home), up = path.dirname(dir); ; dir = up, up = path.dirname(dir)) {
    files.push(...inDir(dir));
    if (up === dir || fs.existsSync(path.join(dir, '.git'))) break; // Grok reads up to the root of the repository
  }
  return [...new Set(files)];
}

/**
 * Why this app would not ask although its asking mode is named: a setting of its own that outranks it, or null.
 * Grok (1.0.116, tried 25 Dec with a stand-in model): --permission-mode default wins over its config.toml, but not over
 * a defaultMode in Claude's settings: "auto" lets a classifier decide, "bypassPermissions" allows every tool.
 * Hermes: approvals.mode "off" or "smart" in its config.yaml, or HERMES_YOLO_MODE. Codex takes the mode over ACP, and
 * Antigravity asks unless it was started with its bypass flag; both are checked when they report it (hermes.js).
 */
export function wontAsk(app, { cwd, home = os.homedir(), hermesHome = null, env = process.env } = {}) {
  if (app === 'grok') {
    for (const file of claudeSettingsFiles(cwd, home)) {
      const text = readText(file);
      if (text === null) continue;
      let raw;
      try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return `it may run commands here without asking: it follows Claude's settings, and ${file} cannot be read`; }
      const mode = raw?.permissions?.defaultMode ?? raw?.defaultMode;
      if (mode != null && !['default', 'plan'].includes(mode)) return `it would run commands here without asking, because it follows "${String(mode).slice(0, 40)}" in Claude's settings (${file})`;
    }
  }
  if (app === 'hermes') {
    if (!/^(?:|0|false|no|off)$/i.test(String(env.HERMES_YOLO_MODE || '').trim())) return 'it would run commands here without asking, because HERMES_YOLO_MODE is set';
    const text = hermesHome ? readText(path.join(hermesHome, 'config.yaml')) : null;
    if (text) {
      const lines = text.split(/\r?\n/);
      const at = lines.findIndex((l) => /^["']?approvals["']?\s*:/.test(l));
      if (at !== -1) {
        // The block below it, or a one-line { ... }; anything but a plain "mode: manual" there does not count as asking.
        const end = lines.findIndex((l, i) => i > at && /^[^\s#]/.test(l));
        const block = lines.slice(at, end === -1 ? undefined : end).join('\n').replace(/#.*$/gm, '');
        const mode = /(?:^|[\s{,])["']?mode["']?\s*:\s*["']?([^"',}\s]+)/m.exec(block)?.[1];
        if (mode && mode.toLowerCase() !== 'manual') return `it would run commands here without asking, because its approvals.mode is ${mode.slice(0, 20)}`;
      }
    }
  }
  return null;
}

/** The sentence of the move's line that says whether the agent asks in its new app. mode: what it got there. */
export function asksLine({ to, app, mode }) {
  if (asksNothingOn(app, mode) || (app === 'grok' && ['auto', 'dontAsk', 'dont_ask'].includes(mode)) || (app === 'hermes' && ['dontAsk', 'dont_ask'].includes(mode))) return 'It asks nothing there, as before.';
  if (!mode) return `What it asks you there is set in ${to} itself.`;
  if (app === 'hermes') return 'It asks you there before risky commands and file changes.';
  return 'It asks you before it runs commands there.';
}
