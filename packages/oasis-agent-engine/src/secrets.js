// Secrets never travel in a message between agents (Anorak 7 Dec 02:32: a say.mjs call with a backticked `env` inside
// double quotes ran in the shell and pasted an agent's whole environment, the owner's INROOM_BOX_API_KEY in it, into
// another agent's thread). Before a message from an agent or a sender is delivered, every value the engine knows to be
// secret is replaced by a plain marker, and the sender is told how many.

export const SECRET_MARK = '[a secret was removed here]';
const SECRET_NAME = /KEY|TOKEN|SECRET|PASS/i;
const MIN_LENGTH = 16;

/** The secret-like values of an environment: names with KEY, TOKEN, SECRET or PASS, values of 16 characters or more. */
export function envSecretValues(env = process.env) {
  const out = new Set();
  for (const [name, value] of Object.entries(env)) {
    if (!SECRET_NAME.test(name) || typeof value !== 'string') continue;
    const v = value.trim();
    if (v.length >= MIN_LENGTH) out.add(v);
  }
  return out;
}

/** text with every occurrence of each value replaced (longest first, so a value inside another goes with it). Pure. */
export function redactSecrets(text, values) {
  if (typeof text !== 'string' || !text) return { text, count: 0 };
  const list = [...new Set([...values].filter((v) => typeof v === 'string' && v.length >= MIN_LENGTH))].sort((a, b) => b.length - a.length);
  let out = text;
  let count = 0;
  for (const v of list) {
    if (!out.includes(v)) continue;
    const parts = out.split(v);
    count += parts.length - 1;
    out = parts.join(SECRET_MARK);
  }
  return { text: out, count };
}

/** The line the sender gets back. */
export function redactedLine(count) {
  return `${count} secret value${count === 1 ? '' : 's'} (a key, token or password the engine knows) ${count === 1 ? 'was' : 'were'} replaced by "${SECRET_MARK}" before delivery. Send text by --file or stdin (say.mjs), never through a shell that can expand it.`;
}
