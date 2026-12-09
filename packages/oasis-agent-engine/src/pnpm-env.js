// What `pnpm dev:engine` (or npm/yarn run) adds to the engine's environment, and every agent's shell inherited:
// INIT_CWD=C:\af_oasis, npm_package_json, npm_config_* (the repo's pnpm settings), npm_lifecycle_*, and PATH entries for
// the repo's node_modules\.bin and pnpm's node-gyp-bin. An agent working in another folder then ran the Oasis's own
// tools first and its npm/pnpm commands took af_oasis's settings (Anorak 6 Dec 19:12: the npm_config_* class).
// Stripped once at engine start, before anything spawns, so Claude, Codex, Grok, Gemini, Hermes and the helpers all
// get the environment the owner's own shell has. OASIS_KEEP_PNPM_ENV=1 keeps it.

const DROP = /^(npm_config_|npm_package_|npm_lifecycle_)/i;
const DROP_EXACT = new Set(['init_cwd', 'npm_execpath', 'npm_node_execpath', 'npm_command', 'pnpm_script_src_dir']);
const RUNNER_PATH = /([\\/]node_modules[\\/]\.bin|[\\/]node-gyp-bin)[\\/]?$/i;

/** True when a package manager started this process (its variables are present). */
export function startedByPackageManager(env) {
  return Object.keys(env).some((k) => /^npm_lifecycle_event$/i.test(k) || /^init_cwd$/i.test(k));
}

/** Removes the package manager's variables and PATH entries from env in place; returns the names removed. */
export function stripPackageManagerEnv(env = process.env) {
  if (!startedByPackageManager(env)) return [];
  const removed = [];
  for (const key of Object.keys(env)) {
    if (DROP.test(key) || DROP_EXACT.has(key.toLowerCase())) { delete env[key]; removed.push(key); }
  }
  const sep = process.platform === 'win32' ? ';' : ':';
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() !== 'path' || typeof env[key] !== 'string') continue;
    const parts = env[key].split(sep);
    const kept = parts.filter((p) => !RUNNER_PATH.test(p.trim()));
    if (kept.length !== parts.length) { env[key] = kept.join(sep); removed.push(`${key} (${parts.length - kept.length} entries)`); }
  }
  return removed;
}

