// A restart he asked for 'when everyone is idle' (the owner, 6 Dec 14:27: it never fired; Perf's VR watcher, a helper
// program left running by an agent between turns, held it for ever, and a busy village is never idle all at once).
// Pure, tested (src/lib/__tests__/agent-engine-restart-wait.test.ts); index.js keeps the wait.

/**
 * What still holds the wait. Turns and subagents always; a helper program of an agent that is not in a turn only for
 * the grace after he asked (after it, the restart goes ahead and names what it stops).
 * all: { agentName: [what runs] } (index.js helpersByName). -> the same shape.
 */
export function restartBlockers(all, waitedMs, graceMs) {
  if (waitedMs < graceMs) return all;
  const out = {};
  for (const [name, list] of Object.entries(all || {})) {
    if (list.some((x) => x === 'in the middle of a turn' || String(x).startsWith('subagent '))) out[name] = list;
  }
  return out;
}

/** In his words, for the line under the button: 'Perf (a helper program), ASI Piller (in a turn)'. */
export function waitingWords(map) {
  const word = (x) => (x === 'in the middle of a turn' ? 'in a turn' : String(x).startsWith('subagent ') ? 'a subagent' : 'a helper program');
  return Object.entries(map || {}).map(([name, list]) => `${name} (${[...new Set(list.map(word))].join(', ')})`).join(', ');
}

/** Held while the restart waits: a message that would start a new turn, from anyone but him. */
export function holdsForRestart(waiting, from) {
  return !!waiting && from?.kind !== 'owner';
}
