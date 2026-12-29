// The owner's question for a summon somebody else asked for, with Strict permissions on (index.js spawnAgent, 25 Dec). It
// names everything that comes with the agent, and what the asker wrote stands as one plain line each, so nobody can write a
// sentence of their own into it (Merge Goat). Tested in summon-ask.test.js.

/** One plain line of something the asker wrote: no line breaks, no invisible or direction-turning characters; cut where it says so. */
export function oneLine(text, max = 300) {
  const s = String(text ?? '').replace(/[\s\p{C}\p{Zl}\p{Zp}]+/gu, ' ').trim();
  const letters = [...s];
  return letters.length > max ? `${letters.slice(0, max).join('')} … (${letters.length} characters)` : s;
}

/** An address without anything that can be a key: no name and password, no query, no fragment. */
export function plainAddress(url) {
  try {
    const u = new URL(String(url));
    return /^https?:$/.test(u.protocol) ? oneLine(`${u.origin}${u.pathname === '/' ? '' : u.pathname}`) : 'an address that cannot be shown';
  } catch { return 'an address that cannot be read'; }
}

/**
 * -> { what, lines } for confirmations.request. more: moreThanPlain (move-mode.js); app: its name for a person; asker: the
 * words of who asked; remote: normalizeRemote's (hermes.js); hermesHome: the folder a Hermes here runs from, whose settings
 * can be why it asks nothing; live: another program has the session open and would be stopped; clean: takes known secrets out.
 */
export function summonAsk({ name, app, asker, more, cwd, makesFolder = false, mode, chrome = false, command = null, remote = null, hermesHome = null, endpoint = null, sessionId = null, stopsOther = false, clean = (t) => t }) {
  const own = (t, max) => oneLine(clean(String(t ?? '')), max);
  return {
    what: `A new agent${name ? `, ${own(name, 60)},` : ''} would start on ${app} with more freedom than a plain new one (asked ${asker}):`,
    lines: [
      ...more,
      `folder: ${own(cwd)}${makesFolder ? ' (it would be made)' : ''}`,
      `mode: ${mode ? own(mode, 40) : 'none named'}`,
      ...(command ? [`program: ${own([].concat(command).join(' '))}`] : []),
      ...(hermesHome ? [`the Hermes folder: ${own(hermesHome)}`] : []),
      ...(remote ? [`the other machine: ${own(remote.host, 100)}`] : []),
      ...[['address', 'its address'], ['hermes', 'the program there'], ['home', 'the Hermes folder there'], ['cwd', 'the folder there']].filter(([k]) => remote?.[k]).map(([k, words]) => `${words}: ${own(remote[k])}`),
      ...(endpoint?.baseUrl ? [`the model's address: ${own(plainAddress(endpoint.baseUrl))}${endpoint.model ? `, model ${own(endpoint.model, 80)}` : ''}`] : []),
      ...(sessionId ? [`on the session ${own(sessionId, 60)}${stopsOther ? ', and the other program that has it open would be stopped' : ''}`] : []),
    ],
  };
}
