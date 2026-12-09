// Agents start from a LIST of environment names, not the engine's whole environment (Anorak 7 Dec 02:3x, after a
// say.mjs call pasted an agent's whole env, the owner's INROOM_BOX_API_KEY in it, into another agent's thread; Hacker
// 7 Dec found a keyless Pi with all 88 of the engine's variables). What every agent keeps: what Windows, a shell, Node,
// Python, git and pnpm need to find their programs and folders (PATH, the profile folders, TEMP...), proxies and
// certificates, the locale, and the Oasis's own non-secret settings (OASIS_*, never a name ending KEY, SECRET, PASS or
// TOKEN except the local engine token the agent scripts already use). Then each runtime's own: Claude its folder, login
// and key choice (claude.js decides who pays); Codex, Grok, Gemini, Hermes their homes and sign-ins. A third-party key
// (INROOM_BOX_API_KEY...) goes only to the runtime that uses it (an OpenCode runtime, if one is ever added). Pi keeps
// its own, narrower list (hermes.js). OASIS_KEEP_ENV (comma names) keeps more, for every runtime.
// Pure.

const BASE = new RegExp('^(' + [
  // Windows
  'ALLUSERSPROFILE', 'APPDATA', 'COMMONPROGRAMFILES', 'COMMONPROGRAMFILES[(]X86[)]', 'COMMONPROGRAMW6432', 'COMPUTERNAME', 'COMSPEC',
  'DRIVERDATA', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA', 'LOGONSERVER', 'NUMBER_OF_PROCESSORS', 'OS', 'PATH', 'PATHEXT',
  'PROCESSOR_[A-Z_]+', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES[(]X86[)]', 'PROGRAMW6432', 'PSMODULEPATH', 'PUBLIC',
  'SESSIONNAME', 'SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'TMP', 'USERDOMAIN', 'USERDOMAIN_ROAMINGPROFILE', 'USERNAME',
  'USERPROFILE', 'WINDIR',
  // POSIX and the terminal
  'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'LANGUAGE', 'LC_[A-Z_]+', 'TZ', 'TERM', 'COLORTERM', 'XDG_[A-Z_]+',
  // tools: Git Bash (and git's editor: no window), PowerShell's policy, Ollama, NVIDIA's model folders, Chocolatey, pnpm,
  // nvm, Python's output encoding
  'MSYSTEM', 'GIT_EDITOR', 'PSEXECUTIONPOLICYPREFERENCE', 'NODEFAULTCURRENTDIRECTORYINEXEPATH', 'OLLAMA_MODELS', 'OLLAMA_HOST', 'OLLAMA_KV_CACHE_TYPE', 'OLLAMA_FLASH_ATTENTION', 'NVAR_MODEL_DIR', 'NVVFX_MODEL_DIR', 'ZES_ENABLE_SYSMAN', 'CHOCOLATEYINSTALL', 'CHOCOLATEYLASTPATHUPDATE', 'PNPM_HOME', 'NVM_HOME', 'NVM_SYMLINK', 'COREPACK_ENABLE_AUTO_PIN',
  'PYTHONIOENCODING', 'PYTHONUTF8',
  // where toolchains live (Merge Goat on 4157d9bb: paths, not secrets)
  'CUDA_PATH', 'CUDA_PATH_V[0-9_]+', 'JAVA_HOME', 'GOPATH', 'GOROOT', 'CARGO_HOME', 'RUSTUP_HOME', 'DOTNET_ROOT',
  // the network: proxies and certificates
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'REQUESTS_CA_BUNDLE',
].join('|') + ')$', 'i');

const SECRETISH = /(KEY|SECRET|PASS|PASSWORD|PASSWD|CREDENTIALS|TOKEN)$/i;

/** Each runtime's own names (beyond BASE and the Oasis's). */
export const RUNTIME_ENV = {
  claude: /^(CLAUDE_CONFIG_DIR|CLAUDE_CODE_GIT_BASH_PATH|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CODE_USE_BEDROCK|CLAUDE_CODE_USE_VERTEX|CLAUDE_CODE_MAX_OUTPUT_TOKENS|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|AGENTCRAFT_INTERNAL_HERO)$/i,
  codex: /^(CODEX_HOME|CODEX_PATH|CODEX_API_KEY|OPENAI_API_KEY|OPENAI_BASE_URL|NO_BROWSER)$/i,
  grok: /^(GROK_[A-Z0-9_]+|XAI_API_KEY)$/i,
  gemini: /^(GEMINI_[A-Z0-9_]+|GOOGLE_API_KEY|GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_CLOUD_PROJECT|GOOGLE_CLOUD_LOCATION|GOOGLE_GENAI_USE_VERTEXAI)$/i,
  hermes: /^(HERMES_[A-Z0-9_]+)$/i,
  opencode: /^(OPENCODE_[A-Z0-9_]+|INROOM_BOX_API_KEY)$/i,
};

/** The Oasis's own names an agent keeps: OASIS_*, but no secret-like name, except the local engine token its scripts send. */
function oasisName(k) {
  if (!/^OASIS_/i.test(k)) return false;
  if (/^OASIS_LOCAL_TOKEN$/i.test(k)) return true;
  // Credentials whose names do not end like one (Hacker on 4157d9bb): the Hermes/OpenClaw bridge's pairing code, and
  // any database address (a DATABASE_URL carries its password).
  if (/^OASIS_PAIRING_URL$/i.test(k) || /DATABASE_URL$/i.test(k)) return false;
  return !SECRETISH.test(k);
}

/** The names asked to be kept for every runtime (OASIS_KEEP_ENV, comma separated). */
export function keptNames(env = process.env) {
  return new Set(String(env.OASIS_KEEP_ENV || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean));
}

/** May an agent of this runtime start with this variable? */
export function keepsName(k, runtime, kept = new Set()) {
  // A pattern in BASE (LC_*, XDG_*, PROCESSOR_*...) never lets a secret-like name through (Hacker: XDG_SECRET_TOKEN).
  return (BASE.test(k) && !SECRETISH.test(k)) || oasisName(k) || !!RUNTIME_ENV[runtime]?.test(k) || kept.has(String(k).toUpperCase());
}

/** The environment an agent of this runtime starts from: only the names on its list. */
export function envFor(runtime, env = process.env) {
  const kept = keptNames(env);
  const out = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined && keepsName(k, runtime, kept)) out[k] = v;
  return out;
}
