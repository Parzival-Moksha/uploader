// Pi's token counts per turn (pi-acp.mjs), kept apart so it can be tested without starting the adapter.

/** One Pi message's usage added to a turn's, in ACP's names (hermes.js endTurn reads inputTokens, outputTokens, cachedReadTokens). Pure. */
export function addPiUsage(total, u) {
  const n = (v) => (Number.isFinite(v) ? v : 0);
  const t = total || { inputTokens: 0, outputTokens: 0, cachedReadTokens: 0, cachedWriteTokens: 0, totalTokens: 0 };
  return {
    inputTokens: t.inputTokens + n(u.input), outputTokens: t.outputTokens + n(u.output),
    cachedReadTokens: t.cachedReadTokens + n(u.cacheRead), cachedWriteTokens: t.cachedWriteTokens + n(u.cacheWrite),
    totalTokens: t.totalTokens + n(u.input) + n(u.output) + n(u.cacheRead) + n(u.cacheWrite),
  };
}
