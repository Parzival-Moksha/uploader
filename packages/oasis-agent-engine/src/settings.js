// Where this machine keeps things: one small file, data/oasis-settings.local.json (not in git), read by the
// engine and by the page server (src/lib/oasis-settings.ts reads the same file). An environment variable wins
// over the file; with neither, the place is unset and the feature that needs it says less or stays off.
//
//   key            environment            what
//   missionsDir    OASIS_MISSIONS_DIR     the mission board's folder (default: data/missions in the Oasis folder)
//   grillFile      OASIS_GRILL_FILE       the owner's list of open questions (a script writes it from questionsDir)
//   questionsDir   OASIS_QUESTIONS_DIR    where agents put questions for the owner that can wait: one file each (its README.md)
//   academyDir     OASIS_ACADEMY_DIR      the Academy's skill tree
//   anorakProCwd   OASIS_ANORAK_PRO_CWD   the lead agent's home folder, offered in the session picker
//   scribeEnv      OASIS_SCRIBE_ENV       a .env file holding ELEVENLABS_API_KEY (the Oasis's own .env is read first)
//   tylerDir       OASIS_TYLER_DIR        a folder with a ready voice-typing helper (Tyler/ears/.venv)
//   earsMessageModel OASIS_EARS_MESSAGE_MODEL  voice messages' local model when the page names none (ears.js
//                                         messageModelDefault): cohere-nano on a machine where it is set up and proven
//   cohereDevice   OASIS_COHERE_DEVICE    cpu or cuda: where Cohere Nano runs (unset: the graphics card when there is an
//                                         NVIDIA one, else the processor)
//   agyFallback      OASIS_AGY_FALLBACK     "off": a Gemini agent over Antigravity's usage limit only waits (its
//                                           messages are kept); no stand-in model, no move to Claude or Codex
//   localModelUrl  OASIS_LOCAL_MODEL_URL  an OpenAI-style server on this PC or network (http://.../v1) that writes the
//                                         hand-over summary of a move when no Claude account can (local-model.js)
//   localModelName OASIS_LOCAL_MODEL_NAME its model; unset: the Qwen it lists
//   voiceMessagesEngine OASIS_VOICE_MESSAGES_ENGINE  local: voice messages are heard on this machine when the page
//                                         names no choice (scribe.js messageEngineDefault); unset: the cloud
//   dropTool       OASIS_DROP_TOOL        a PowerShell script that deletes named scratch files (drop-scratch.ps1): agents that
//                                         ask nothing are told to use it (character.js dropLine). Never a built-in path: on a
//                                         PC with two users the other one could put a file there (Hacker, 26 Dec)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
/** The Oasis folder (the repository, or the packaged copy). */
export const OASIS_ROOT = ROOT;
export const SETTINGS_FILE = process.env.OASIS_SETTINGS_FILE || path.join(ROOT, 'data', 'oasis-settings.local.json');
const ENV = {
  missionsDir: 'OASIS_MISSIONS_DIR',
  grillFile: 'OASIS_GRILL_FILE',
  questionsDir: 'OASIS_QUESTIONS_DIR',
  oasisTodayFile: 'OASIS_TODAY_FILE',
  academyDir: 'OASIS_ACADEMY_DIR',
  anorakProCwd: 'OASIS_ANORAK_PRO_CWD',
  scribeEnv: 'OASIS_SCRIBE_ENV',
  tylerDir: 'OASIS_TYLER_DIR',
  voiceDir: 'OASIS_VOICE_DIR',
  earsMessageModel: 'OASIS_EARS_MESSAGE_MODEL',
  cohereDevice: 'OASIS_COHERE_DEVICE',
  voiceMessagesEngine: 'OASIS_VOICE_MESSAGES_ENGINE',
  agyFallback: 'OASIS_AGY_FALLBACK',
  localModelUrl: 'OASIS_LOCAL_MODEL_URL',
  localModelName: 'OASIS_LOCAL_MODEL_NAME',
  dropTool: 'OASIS_DROP_TOOL',
};

// Keyed on the file, its time AND its size: two writes by hand inside one clock tick keep the time and still change the size.
let cache = { file: '', mtime: -1, size: -1, value: {} };
function fileSettings(file = SETTINGS_FILE) {
  try {
    const st = fs.statSync(file);
    if (file !== cache.file || st.mtimeMs !== cache.mtime || st.size !== cache.size) cache = { file, mtime: st.mtimeMs, size: st.size, value: JSON.parse(fs.readFileSync(file, 'utf8')) || {} };
    return cache.value;
  } catch {
    return {};
  }
}

/** One place, or '' when this machine has none. */
/**
 * The 'Oasis today' page (who is here, how we talk, his standing words; Anorak 3 Dec 11:38): the oasisTodayFile setting,
 * else oasis-today.md in the questions folder's parent, else beside the grill file; only a file that exists (Merge Goat's LOW on ae263bd9: a stranger's
 * install must not be told to read a file it hasn't, nor learn this machine's folders). -> its path or null.
 */
export function oasisTodayFile({ env = process.env, file = SETTINGS_FILE } = {}) {
  const grill = setting('grillFile', { env, file });
  const questions = setting('questionsDir', { env, file });
  const tries = [setting('oasisTodayFile', { env, file }), questions && path.join(path.dirname(questions), 'oasis-today.md'), grill && path.join(path.dirname(grill), 'oasis-today.md')].filter(Boolean);
  for (const p of tries) { try { if (fs.statSync(p).isFile()) return p; } catch { /* the next */ } }
  return null;
}

export function setting(key, { env = process.env, file = SETTINGS_FILE } = {}) {
  const fromEnv = ENV[key] && env[ENV[key]];
  if (fromEnv) return String(fromEnv).trim();
  const value = fileSettings(file)[key];
  return typeof value === 'string' ? value.trim() : '';
}

/** The delete script this machine names (dropTool): a full path to a .ps1 that is there, else ''. Unset: '', wherever such a file lies. */
export function dropTool({ env = process.env, file = SETTINGS_FILE, platform = process.platform } = {}) {
  const p = setting('dropTool', { env, file }).replace(/\\/g, '/');
  if (platform !== 'win32' || !/^[A-Za-z]:\/[^"'`$;&|<>\r\n]+\.ps1$/i.test(p)) return '';
  try { return fs.statSync(p).isFile() ? p : ''; } catch { return ''; }
}

/** KEY=value out of a .env file's text. */
export function envValue(text, key) {
  const m = new RegExp(`^\\s*${key}\\s*=\\s*(.*)$`, 'm').exec(text || '');
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
}

/** A key from the Oasis's own .env (the engine is started without it being loaded). */
export function ownEnvValue(key, root = ROOT) {
  for (const name of ['.env.local', '.env']) {
    try {
      const value = envValue(fs.readFileSync(path.join(root, name), 'utf8'), key);
      if (value) return value;
    } catch { /* no such file */ }
  }
  return '';
}

/** Writes one value into this machine's settings file (the file is made when it is not there). */
export function saveSetting(key, value, file = SETTINGS_FILE) {
  let all = {};
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { /* a new file */ }
  all[key] = value;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(all, null, 2)}
`);
  cache = { mtime: -1, value: {} };
}
