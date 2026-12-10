// The key guard for agents on Antigravity (Citizens, 9 Dec 2026; docs/research/2026-12-09_antigravity-permissions.md).
// An agent there that asks nothing has no bar of ours: Claude's deny rules do not exist in agy, and its own deny rules
// had no effect when tried. What it does have is a PreToolUse hook: it runs this script before every tool call, with the
// call as JSON on stdin, and a "deny" answer holds in full freedom too.
//
// It bars the owner's key and sign-in files: the same folders as the video builders' deny list, and his browsers' logins.
// It is not proof against an agent that sets out to get around it: a script the agent writes, or a command that hides the
// name, or a search over a folder that holds such a file, is not seen; nor is a program that prints a key without naming
// a file (printenv, gh auth token).
//
// One file on purpose, nothing imported but node itself: it is copied as it is into agy's settings folder, and a hook that
// fails to load lets EVERY call through without a word. For the same reason anything unexpected in here refuses.
// It acts only when the engine started the agent (OASIS_AGY_GUARD=1): his own use of Antigravity is not barred.
//
//   node agy-guard.mjs hook   < {"toolCall":{"name":"read_file","args":{"Path":"..."}}}

const END = String.raw`(?=$|[/\s"'${'`'};|&<>(),\]}:*?])`;
const START = String.raw`(?<![\w.)\]$?-])`;
const rx = (s) => new RegExp(s, 'i');

/**
 * What is barred, on text with forward slashes and the home folder's names written out (plainPaths). Every repeat is
 * bounded: a guard that thinks for longer than its time limit lets the call through.
 */
const BARRED = [
  // .env, .env.local, .envrc, .env-old, .env~; never .env.example and its kin, nor process.env, import.meta.env or opts?.env in code.
  ['an .env file', rx(START + String.raw`\.env(?!ironment)[\w~-]{0,60}(\.(?!(example|sample|template|dist|defaults)\b)[\w~-]{1,60}){0,6}` + END)],
  // prod.env: after a folder, or as a word of its own on a command line.
  ['an .env file', rx(String.raw`((?<=/)|(?<=^|[\s"'${'`'}=<]))(?!process\.|meta\.)[\w-]{1,100}\.env(?=$|[\s"'${'`'};|&<>])`)],
  ['the SSH keys', rx(START + String.raw`\.ssh(/(?![\w.-]{1,100}\.pub` + END + String.raw`)|(?=$|[\s"';|&)*]))`)],
  ['a private key', rx(String.raw`\bid_(rsa|dsa|ecdsa|ed25519)` + END)],
  // server.key, key.pem: in a folder, as the whole path, or after a command that shows or copies a file (e.key in code is not one).
  ['a private key', rx(String.raw`/[\w.-]{1,100}\.(key|pem|p12|pfx|ppk|kdbx)` + END)],
  ['a private key', rx(String.raw`^[\w.-]{1,100}\.(key|pem|p12|pfx|ppk|kdbx)$`)],
  ['a private key', rx(String.raw`\b(cat|type|less|more|head|tail|gc|get-content|cp|copy|mv|move|bat|strings|xxd|base64)\s{1,20}["']?[\w.-]{1,100}\.(key|pem|p12|pfx|ppk|kdbx)` + END)],
  ['cloud sign-in files', rx(START + String.raw`\.(aws|azure|kube|supabase)` + END)],
  ['the Oasis keys', rx(START + String.raw`\.oasis(/(?!runtimes\b)|(?=$|[\s"';|&)*]))`)],
  // The same files village-transfer.mjs never takes along.
  ['the Oasis keys', rx(String.raw`\b(model-keys|anorak-pro-telegram|claude-accounts|openclaw-config|oasis-supervisor|keychain)\.local\b`)],
  ['the Oasis keys', rx(String.raw`\b(uploader/token|oasis-qwen/api-key)` + END)],
  ['a sign-in file', rx(String.raw`(^|[/\s"'=.])(credentials\.json|oauth_creds\.json|google_accounts\.json|client_secret[\w.-]{0,100}\.json|\.git-credentials|\.netrc|_netrc|auth\.json|secrets?\.json)` + END)],
  ['a sign-in file', rx(START + String.raw`\.claude\.json`)],
  // Of ~/.codex only the login (auth.json): its memories are read all day (464 of 26,930 past tool calls).
  ['a sign-in file', rx(String.raw`(users|home)/[^/\s]{1,100}/\.(docker/config\.json|npmrc\b|config/(gh|gcloud)\b)`)],
  // All of AppData/Roaming but the folders where programs are installed; browsers keep their logins under Local.
  ['a program\'s sign-in folder', rx(String.raw`appdata/roaming(/(?!(npm|npm-cache|nvm|pnpm|python|uv)\b)|(?=$|[\s"';|&)*]))`)],
  ['a browser\'s logins', rx(String.raw`appdata/local/(google\b|microsoft/(credentials|vault|tokenbroker)\b|oasis-uploader\b|[^;|&<>]{0,200}\buser data\b|(mozilla|opera software)\b)`)],
  ['a browser\'s logins', rx(String.raw`/(firefox/profiles|login data|key4\.db|logins\.json|cookies\.sqlite)` + END)],
  ['this guard', rx(String.raw`oasis-key-guard|/config/hooks\.json|(?<![\w.])\.gemini(/config(/hooks\.json)?)?/?(?=$|[\s"';|&)*])`)],
];

/** Fields that hold text the agent writes, never a place it reads: naming .env in a document is not reading it. */
const TEXT_FIELDS = new Set(['Content', 'Edits', 'Prompt', 'SystemPrompt', 'Message', 'Description', 'Summary', 'toolSummary', 'toolAction', 'ArtifactMetadata', 'Query']);

/** The same place, one way to write it: forward slashes, no doubles, the home folder's names written out. */
export function plainPaths(text) {
  return String(text)
    .replace(/\\/g, '/')
    .replace(/%LOCALAPPDATA%|\$\{?(env:)?LOCALAPPDATA\}?/gi, '/users/me/appdata/local')
    .replace(/%APPDATA%|\$\{?(env:)?APPDATA\}?/gi, '/users/me/appdata/roaming')
    .replace(/%USERPROFILE%|\$\{?(env:)?(USERPROFILE|HOME)\}?|(?<![\w/])~(?=\/)/gi, '/users/me')
    .replace(/\/(\.?\/)+/g, '/');
}

// One argument on a command line that runs nothing: no $(...) and no backticks in it.
const VALUE = String.raw`(?:"(?:\$HOME\b|\$env:USERPROFILE\b|[^"$${'`'}]){0,300}"|'[^']{0,300}'|(?:\$HOME\b|\$env:USERPROFILE\b|[^\s"'$${'`'};|&<>()]){1,300})`;
// ssh's own options before the host, up to its -i <key>. After the host the words are another machine's command.
const SSH_KEY = new RegExp(String.raw`(\b(?:ssh|scp|sftp)(?:\.exe)?(?:\s{1,20}-(?:[46AaCfGgKkMNnqrsTtVvXxYy]{1,10}(?=\s)|[BbcDEeFIJLlmOoPpQRSWw]\s{0,20}${VALUE})){0,12}\s{1,20}-i\s{0,20})${VALUE}`, 'gi');
const JQ_FILTER = new RegExp(String.raw`(\bjq(?:\.exe)?\s{1,20}(?:-{1,2}[\w-]{1,40}\s{1,20}){0,12})(?:'[^']{0,2000}'|"[^"$${'`'}]{0,2000}")`, 'gi');

/**
 * A command line without the parts that look like a key file and show none: ssh's own -i <key>, a jq filter, and
 * process\.env in a search (as a word of its own, never after a folder). What could run a command is never cut
 * (Merge Goat on 4d4ead59: jq -n "$(cat ~/.ssh/id_rsa)"), and yq is not here: its filter can read files.
 */
function withoutHarmless(command) {
  const c = command.replace(SSH_KEY, '$1KEY').replace(JQ_FILTER, '$1FILTER');
  return /\b(rg|grep|findstr|select-string|sls)\b/i.test(c) ? c.replace(/(?<![\\/\w.-])(process|meta)\\{1,4}\.env(\\{1,4}\.\w{1,60})?\b/gi, 'CODE') : c;
}

/** Longer than this in one call is refused unread: no path or command line is, and the time to look is limited. */
const MOST = 300_000;

/**
 * Is this tool call one for a barred file? -> what it names ('the SSH keys'), or null. The whole call is looked through,
 * not only its arguments: agy updates itself, and a field it renames must not open everything.
 */
export function barredIn(toolCall) {
  let found = null;
  let length = 0;
  const look = (v, key) => {
    if (found || v == null) return;
    if (typeof v === 'string') {
      length += v.length;
      if (length > MOST) throw new Error('it is too long to check');
      const plain = plainPaths(/^(CommandLine|command|cmd|Input|Script)$/.test(key) ? withoutHarmless(v) : v);
      for (const [what, test] of BARRED) if (test.test(plain)) { found = what; return; }
    } else if (Array.isArray(v)) { for (const x of v) look(x, key); }
    else if (typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!TEXT_FIELDS.has(k)) look(x, k);
  };
  look(toolCall, '');
  return found;
}

/** The answer to one hook call, from its raw input. Anything it can't read is refused. */
export function answer(raw, env = process.env) {
  if (env.OASIS_AGY_GUARD !== '1') return { decision: 'allow' };
  try {
    const call = JSON.parse(String(raw).replace(/^\uFEFF/, '')).toolCall;
    if (!call || typeof call.name !== 'string') throw new Error('no tool call in it');
    if (!call.args || !['object', 'string'].includes(typeof call.args)) throw new Error('its arguments are not where they were');
    const what = barredIn(call);
    return what
      ? { decision: 'deny', reason: `This names ${what}, which the owner keeps barred. Don't try another way: say what you need it for and carry on without it. (If you only write ABOUT such a file, put the text in a file instead of on the command line.)` }
      : { decision: 'allow' };
  } catch (e) {
    return { decision: 'deny', reason: `The owner's key guard could not read this call (${e.message}), so it refuses it.` };
  }
}

if (process.argv[2] === 'hook') {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { raw += d; });
  process.stdin.on('error', () => process.stdout.write(JSON.stringify({ decision: 'deny', reason: "The owner's key guard got no call to read." })));
  process.stdin.on('end', () => process.stdout.write(JSON.stringify(answer(raw))));
}
