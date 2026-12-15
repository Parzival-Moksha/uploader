// ░▒▓ WARM COMPACT — compact an idle agent's big conversation before its prompt cache goes cold (pure, tested) ▓▒░
// Citizens' measure (26 Nov, docs/missions/context-and-cache.md): the cache lasts one hour; a wake after it re-writes
// the whole context (a 900k thread counts like about 1.8M fresh tokens), a wake inside it reads it for about 90k.
// Anorak's go (8 Dec): an agent idle about 50 minutes with a context over 200k is first asked, in one line, to bring
// its handover file up to date (so what the summary drops is on disk), then gets '/compact' while the cache is still
// warm. A switch per agent, off by default; Anorak and the owner's companion stay off. Claude agents only.

export const WARM_COMPACT = {
  /** Idle this long since its last turn ended: compact now, the cache (one hour) is still warm... */
  afterMs: 50 * 60_000,
  /** ...but not once the hour is nearly gone: then the handover turn itself would already re-write the context. */
  beforeMs: 57 * 60_000,
  /**
   * Only a context at least this big is worth it. 200k since 11 Dec (Anorakdev): at 300k nobody was asked all day, while
   * two agents woke cold eight times at 245k to 278k. A compaction leaves about 65k.
   */
  minTokens: 200_000,
};

/**
 * Is a warm compaction due for this agent now? a: { warmCompact, idle, endedAt, usedTokens, pending, doneFor }.
 * endedAt: when its last turn ended (ms); doneFor: the endedAt a warm compaction was already asked for (once per pause).
 */
export function warmCompactDue(a, now = Date.now(), o = WARM_COMPACT) {
  if (!a || !a.warmCompact || !a.idle || a.pending) return false;
  if (!Number.isFinite(a.endedAt) || a.doneFor === a.endedAt) return false;
  if (!(Number(a.usedTokens) >= o.minTokens)) return false;
  const idleFor = now - a.endedAt;
  return idleFor >= o.afterMs && idleFor < o.beforeMs;
}

/** A compaction that leaves more than this share of the conversation did not work. */
const SHRANK = 0.8;
/** Below this, what is left is mostly the fixed part (instructions, tools, the summary): any smaller is fine. */
const SMALL = 100_000;
const k = (n) => (Number.isFinite(n) ? `${Math.round(n / 1000)}k` : 'unknown size');

/**
 * Did a '/compact' work? { boundary: the CLI said it compacted, before, after: tokens or null } -> { ok, line } (the
 * engine log's words). The size decides when both are known; else the CLI's word.
 */
export function compactResult({ boundary = false, before = null, after = null } = {}) {
  const sized = Number.isFinite(before) && before > 0 && Number.isFinite(after);
  const ok = sized ? after < before * SHRANK || (boundary && after < before && after < SMALL) : boundary === true;
  return { ok, line: `${ok ? 'compacted' : 'the compaction did NOT shrink it'}: ${k(before)} -> ${k(after)}${boundary ? '' : ' (the CLI never said it compacted)'}` };
}

/** The one line it gets before '/compact': its handover file first. */
export function warmCompactText(handoverFile) {
  return `You will be compacted in a moment, while your prompt cache is still warm (it spares the tokens a cold re-read costs after the hour). Before you end this turn, bring your handover file up to date (${handoverFile}: what you are on, where it stands, open orders and who waits on you), and keep decisions in memory if they belong there. Then end your turn with one short line; the compaction follows by itself.`;
}
