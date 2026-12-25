// Secrets never travel in a message between agents (Anorak 7 Dec 02:32: a say.mjs call with a backticked `env` inside
// double quotes ran in the shell and pasted an agent's whole environment, the owner's INROOM_BOX_API_KEY in it, into
// another agent's thread). Before a message from an agent or a sender is delivered, every value the engine knows to be
// secret is replaced by a plain marker, and the sender is told how many.

export const SECRET_MARK = '[a secret was removed here]';
const SECRET_NAME = /KEY|TOKEN|SECRET|PASS/i;
const ENV_MIN_LENGTH = 16; // an environment name only suggests a secret, so a short value of it does not count

/** The secret-like values of an environment: names with KEY, TOKEN, SECRET or PASS, values of 16 characters or more. */
export function envSecretValues(env = process.env) {
  const out = new Set();
  for (const [name, value] of Object.entries(env)) {
    if (!SECRET_NAME.test(name) || typeof value !== 'string') continue;
    const v = value.trim();
    if (v.length >= ENV_MIN_LENGTH) out.add(v);
  }
  return out;
}

/** What people type as a key where a local server wants none: ordinary words, not secrets. */
const PLACEHOLDERS = new Set(['none', 'null', 'dummy', 'empty', 'test', 'local', 'ollama', 'lm-studio', 'no-key', 'not-needed']);
/** Known values, longest first: a saved key is one whatever its length (Hacker 1950, 1953), but not under 4 characters and not a placeholder. */
const knownList = (values) => [...new Set([...values].filter((v) => typeof v === 'string').map((v) => v.trim()))]
  .filter((v) => v.length >= 4 && !PLACEHOLDERS.has(v.toLowerCase())).sort((a, b) => b.length - a.length);

/** text with every occurrence of each value replaced, wherever it stands (longest first, so a value inside another goes with it). Pure. */
export function redactSecrets(text, values) {
  if (typeof text !== 'string' || !text) return { text, count: 0 };
  // Only the text between markers is looked at, so a key such as "secret" is not found inside a marker, and no character
  // of the text has to stand in for one (Hacker 1956).
  let parts = text.split(SECRET_MARK);
  const before = parts.length;
  for (const v of knownList(values)) parts = parts.flatMap((p) => p.split(v));
  return { text: parts.join(SECRET_MARK), count: parts.length - before };
}

/**
 * A cleaner for text that leaves for another company (the hand-over of a move): redactSecrets, and a key that somebody's
 * clipping cut ("…" follows) goes too, from 6 characters of it on. Pure.
 */
export function secretScrubber(values) {
  const list = knownList(values);
  return (text) => {
    if (typeof text !== 'string' || !text) return text;
    const out = redactSecrets(text, list).text;
    if (!out.includes('…')) return out;
    const parts = out.split('…');
    for (let i = 0; i < parts.length - 1; i++) {
      for (const v of list) {
        if (!parts[i].includes(v.slice(0, 6))) continue;
        let n = Math.min(v.length - 1, parts[i].length);
        while (n >= 6 && !parts[i].endsWith(v.slice(0, n))) n -= 1;
        if (n >= 6) { parts[i] = parts[i].slice(0, -n) + SECRET_MARK; break; }
      }
    }
    return parts.join('…');
  };
}

/** The line the sender gets back. */
export function redactedLine(count) {
  return `${count} secret value${count === 1 ? '' : 's'} (a key, token or password the engine knows) ${count === 1 ? 'was' : 'were'} replaced by "${SECRET_MARK}" before delivery. Send text by --file or stdin (say.mjs), never through a shell that can expand it.`;
}
