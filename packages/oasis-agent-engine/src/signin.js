// Claude Code not signed in, said in one plain sentence (Anorak 4 Dec 22:17, the owner's first install on the second
// laptop: 'I could not even summon an agent'). Claude Code's own words for it ("Not logged in · Please run /login") mean
// nothing to a newcomer inside the Oasis: no terminal there, and /login is a command of a program he never opened.
//   - before a summon: no key, no login in the Claude folder the engine uses, no account of the Oasis -> refused with
//     the sentence (index.js spawnAgent), the way Grok and Hermes already are;
//   - in a turn: the CLI's authentication_failed (a login that expired or was removed later) -> the same sentence as
//     the agent's status and one line in its thread, instead of '/login'.
// Checked with Claude Code 2.1 and an empty CLAUDE_CONFIG_DIR: the turn is one assistant message, its text "Not logged
// in · Please run /login", its "error" "authentication_failed"; the result has is_error true and the same text.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SIGN_IN_SENTENCE = 'Claude Code is not signed in for this Oasis: open a terminal, run claude, sign in when it asks, then press Summon again.';

/**
 * Claude Code not installed (the owner's install, 4 Dec: he had the Claude desktop app only; the circle said 'npm
 * install -g …', a tool he never used). Anthropic's native installer, one line per system, nothing to install first.
 * The page shows the line with a Copy button; nothing runs it by itself (Anorak 4 Dec).
 */
export function claudeInstallLine(platform = process.platform) {
  return platform === 'win32' ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash';
}
export function claudeNotInstalledSentence(platform = process.platform) {
  const shell = platform === 'win32' ? 'PowerShell' : 'a terminal';
  return `Claude Code is not on this computer yet (the Claude app alone is not enough): open ${shell}, paste this line, then run claude once and sign in when it asks. Then press Look again.`;
}

/**
 * Where Claude Code's installers put `claude`, looked at besides PATH: an engine started before the install keeps its
 * old PATH, so 'Look again' after installing would still say 'not installed' (native installer: ~/.local/bin; npm
 * global on Windows: %APPDATA%\npm; the old local install: ~/.claude/local).
 */
export function claudeKnownDirs(env = process.env, home = os.homedir()) {
  return [path.join(home, '.local', 'bin'), env.APPDATA ? path.join(env.APPDATA, 'npm') : null, path.join(home, '.claude', 'local')].filter(Boolean);
}

/**
 * The Claude desktop app's own claude.exe (Windows: under WindowsApps\Claude_… or …\Claude-Data\…; Mac: inside
 * Claude.app). Found on the PATH of a shell the app started, it is no Claude Code a terminal knows, and run outside the
 * app it is not signed in (the owner's second laptop, 4 Dec: 'the CLI did not start'). Not counted as Claude Code.
 */
export function isDesktopAppClaude(file) {
  const p = String(file || '').replace(/\//g, '\\');
  return /\\WindowsApps\\Claude_|\\Claude-Data\\|\\Claude\.app\\/i.test(p);
}

/** The CLI's own words for a missing or dead login (an expired token, a removed key). */
const AUTH_TEXT = /\bNot logged in\b|Please run \/login|Invalid API key|OAuth token (has )?expired|authentication_failed/i;

function textOf(msg) {
  if (typeof msg?.result === 'string') return msg.result;
  const content = msg?.message?.content;
  return Array.isArray(content) ? content.filter((b) => b?.type === 'text').map((b) => b.text || '').join(' ') : '';
}

/** A message of the CLI's stream that says it is not signed in: { text } or null. */
export function authFailureFrom(msg) {
  if (!msg || typeof msg !== 'object') return null;
  if (msg.type === 'assistant' && (msg.error === 'authentication_failed' || msg.message?.error === 'authentication_failed')) return { text: textOf(msg).slice(0, 200) };
  if (msg.type === 'result' && msg.is_error === true && AUTH_TEXT.test(textOf(msg))) return { text: textOf(msg).slice(0, 200) };
  if (msg.type === 'assistant' && msg.message?.model === '<synthetic>' && AUTH_TEXT.test(textOf(msg))) return { text: textOf(msg).slice(0, 200) };
  return null;
}

/**
 * Is the engine's own `claude` signed in, read now (the rule runtimes.js uses for the Summon circle): a key or token in
 * the environment, or a login file in the Claude folder; null on a Mac (the login sits in the keychain: can't tell).
 */
export function claudeLoggedInNow(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.ANTHROPIC_API_KEY || env.CLAUDE_CODE_OAUTH_TOKEN || env.ANTHROPIC_AUTH_TOKEN) return true;
  // Cloud credentials (Bedrock, Vertex, Foundry) are not Claude's to show here (Merge Goat's LOW on e9364431): can't
  // tell, so never refused.
  if (env.CLAUDE_CODE_USE_BEDROCK || env.CLAUDE_CODE_USE_VERTEX || env.CLAUDE_CODE_USE_FOUNDRY) return null;
  const dir = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  try { if (fs.existsSync(path.join(dir, '.credentials.json'))) return true; } catch { /* below */ }
  // An apiKeyHelper in Claude's settings, or a console API key kept in its account file: signed in another way. Only
  // whether the entry is there is looked at; no value is read or kept.
  const has = (file, re) => { try { return re.test(fs.readFileSync(file, 'utf8')); } catch { return false; } };
  if (has(path.join(dir, 'settings.json'), /"apiKeyHelper"\s*:\s*"[^"]/)) return null;
  const account = env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(home, '.claude.json');
  if (has(account, /"primaryApiKey"\s*:\s*"[^"]/)) return true;
  return platform === 'darwin' ? null : false;
}

/**
 * Before a Claude summon: the sentence when nothing it could run on is signed in, else null. loggedIn: the engine's
 * own login (claudeLoggedInNow). accounts: how many accounts of the Oasis exist (each a login of its own: a token or a
 * folder, accounts.js), so an Oasis that runs on accounts is never refused for the engine's own missing login.
 */
export function claudeSignInProblem({ installed = true, loggedIn, accounts = 0, platform = process.platform } = {}) {
  // Not installed at all: no account helps (every agent needs the program itself).
  if (installed === false) return `${claudeNotInstalledSentence(platform)} The line: ${claudeInstallLine(platform)}`;
  if (loggedIn !== false || accounts > 0) return null;
  return SIGN_IN_SENTENCE;
}
