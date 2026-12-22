// ░▒▓ MODELS PER HARNESS — an agent runs only its own harness's models ▓▒░
// The owner, 2 Dec 07:4x: "agents should be at least defined by their harnesses... Grok agents only use the models
// available through Grok. The same thing for Codex and the same thing for Claude." (A Claude villager's picker offered
// Grok 4.7.) One rule for the engine's checks: setModel, spawnAgent, a model saved in the roster. Summoner owns the
// lists of the other runtimes (hermes.js); this file only judges.

/** Claude Code's own model aliases (its --model takes these besides full claude-… ids). */
export const CLAUDE_ALIASES = ['default', 'opus', 'sonnet', 'haiku', 'fable', 'opusplan', 'best'];

const norm = (s) => String(s || '').trim().toLowerCase();

/**
 * Claude models newer than the installed CLI's own list (the owner, 21 Dec 2026: Opus 5.6 and Sonnet 5.6 came out;
 * Claude Code 2.1.335 runs both by id but lists neither, and its opus/sonnet still mean 5.5). `like`: the alias of the
 * same family, whose effort levels it takes.
 */
export const NEWER_CLAUDE_MODELS = [
  { value: 'claude-opus-5-6', displayName: 'Opus 5.6', like: 'opus' },
  { value: 'claude-sonnet-5-6', displayName: 'Sonnet 5.6', like: 'sonnet' },
];

/**
 * The CLI's models ([{ value, resolvedModel, displayName, supportsEffort?, supportedEffortLevels? }]) with each newer
 * model it did not list (by value or by what an alias resolves to), right after its aliases. A newer CLI that lists
 * them gets nothing added.
 */
export function withNewerClaude(models) {
  const list = Array.isArray(models) ? models.slice() : [];
  const known = new Set(list.flatMap((m) => [m?.value, m?.resolvedModel]).filter(Boolean).map((v) => norm(v).replace(/\[[a-z0-9]+\]$/, '')));
  const add = NEWER_CLAUDE_MODELS.filter((n) => !known.has(n.value)).map(({ value, displayName, like }) => {
    const family = list.find((m) => norm(m?.value) === like);
    return { value, resolvedModel: value, displayName, ...(family?.supportsEffort ? { supportsEffort: true, supportedEffortLevels: [...(family.supportedEffortLevels || [])] } : {}) };
  });
  if (!add.length) return list;
  let at = 0;
  while (at < list.length && CLAUDE_ALIASES.includes(norm(list[at]?.value))) at++;
  list.splice(at, 0, ...add);
  return list;
}

/**
 * Does `model` belong to this harness? runtime: 'claude' (or empty) or an ACP runtime (codex, grok, hermes, …).
 * known: the models that harness itself listed (Claude: the CLI's models [{ value, resolvedModel }]; others: the
 * runtime's list from Summoner's side, strings or { value | id | model }). An empty or null model is always fine (the
 * harness's default). -> { ok: true } | { ok: false, why }.
 */
export function modelFitsHarness(runtime, model, known = null) {
  const m = norm(model);
  if (!m) return { ok: true };
  const list = (Array.isArray(known) ? known : []).flatMap((k) => (typeof k === 'string' ? [k] : [k?.value, k?.id, k?.model, k?.resolvedModel])).filter(Boolean).map(norm);
  const harness = !runtime || runtime === 'claude' ? 'claude' : String(runtime);
  if (harness === 'claude') {
    // Claude Code runs Claude models: its aliases, claude-… ids (a [1m] suffix included), or one its CLI listed.
    // The suffix is letters and digits only, like [1m] (Merge Goat on c25a0931: '[& calc]' passed, and claude.js's
    // fallback runs claude.cmd through a shell, where '&' chains a command).
    if (!/^[^[\]]*(\[[a-z0-9]+\])?$/.test(m)) return { ok: false, why: `${model} is not a Claude model name (a suffix is letters and digits only, like [1m])` };
    const base = m.replace(/\[[a-z0-9]+\]$/, '');
    if (CLAUDE_ALIASES.includes(base) || /^claude-[a-z0-9.-]+$/.test(base) || list.includes(m) || list.includes(base)) return { ok: true };
    return { ok: false, why: `${model} is not a Claude model: a Claude Code villager runs only Claude models (${CLAUDE_ALIASES.slice(1, 5).join(', ')} or a claude-… id)` };
  }
  // Another harness: exactly what it lists. Without a list yet, nothing is refused here (its own side checks). Codex
  // lists 'base[effort]' (Summoner, 2 Dec: gpt-6.2-sol[high]); the picker may send the base alone, which counts when it
  // is the base of a listed one.
  const baseOf = (x) => x.replace(/\[[^\]]*\]$/, '');
  if (!list.length || list.includes(m) || list.some((k) => baseOf(k) === m)) return { ok: true };
  return { ok: false, why: `${model} is not one of ${harness}'s models (${list.slice(0, 8).join(', ')}${list.length > 8 ? ', …' : ''})` };
}
