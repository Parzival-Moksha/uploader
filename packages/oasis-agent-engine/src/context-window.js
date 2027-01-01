// Per-agent context window rules, proven live against the installed CLIs (31 Dec 2026):
// - Claude Code: --autocompact <auto|100000..1000000> (or null = CLI default). Read back via get_context_usage.maxTokens.
// - Codex (codex-acp): CODEX_CONFIG { model_context_window, model_auto_compact_token_limit } (100000..872000, or null = model default).
//   Live-proved: Codex accepts 128k..872k on the same thread (session/load) and silently caps >872k at 872k (828.4k effective = 95%).
// - Grok (grok agent stdio): session/set_model { modelId, _meta: { contextWindow } } using only sizes listed in
//   availableModels[model]._meta.contextWindows (currently [256000, 500000]). Read back via _x.ai/session_notification
//   model_changed.context_window_selection and signals.json contextWindowTokens.
// - Gemini (agy 1.6.7): NO proven context size setting (docs/cli/reference has none, ACP configOptions has none, and
//   AGY_CLI_AUTO_COMPACT_OVERRIDE had zero effect on usage_update/1048576). Never offer a fake choice.

export const CLAUDE_CONTEXT_MIN = 100_000;
export const CLAUDE_CONTEXT_MAX = 1_000_000;
export const CODEX_CONTEXT_MIN = 100_000;
export const CODEX_CONTEXT_MAX = 872_000;
export const CODEX_COMPACT_RATIO = 0.9;

/** Normalize a saved or requested context window value for a runtime. Returns null for "default" or invalid values. */
export function normalizeContextWindow(runtime, value) {
  if (value === null || value === undefined || value === '') return null;
  if (runtime === 'claude') {
    if (value === 'auto') return 'auto';
    const n = Number(value);
    return Number.isInteger(n) && n >= CLAUDE_CONTEXT_MIN && n <= CLAUDE_CONTEXT_MAX ? n : null;
  }
  if (runtime === 'codex') {
    const n = Number(value);
    return Number.isInteger(n) && n >= CODEX_CONTEXT_MIN && n <= CODEX_CONTEXT_MAX ? n : null;
  }
  if (runtime === 'grok') {
    const n = Number(value);
    return Number.isInteger(n) && n >= 16_000 && n <= 4_000_000 ? n : null;
  }
  return null;
}

/** Validate a user/API request to set context window for a runtime (+ optional model-reported allowed list for Grok). */
export function validateContextWindow(runtime, value, allowedList = null) {
  if (runtime === 'gemini') {
    return { ok: false, error: 'Gemini (Antigravity CLI) does not offer a context size setting.' };
  }
  if (runtime !== 'claude' && runtime !== 'codex' && runtime !== 'grok') {
    return { ok: false, error: `Context size cannot be changed on ${runtime} here.` };
  }
  if (value === null || value === undefined || value === '') return { ok: true, value: null };
  if (runtime === 'claude') {
    const v = normalizeContextWindow('claude', value);
    if (v === null) return { ok: false, error: `Claude context size must be 'auto' or an integer from ${CLAUDE_CONTEXT_MIN} to ${CLAUDE_CONTEXT_MAX} (or null for default).` };
    return { ok: true, value: v };
  }
  if (runtime === 'codex') {
    const v = normalizeContextWindow('codex', value);
    if (v === null) return { ok: false, error: `Codex context size must be an integer from ${CODEX_CONTEXT_MIN} to ${CODEX_CONTEXT_MAX} (or null for model default).` };
    return { ok: true, value: v };
  }
  // Grok: only allow sizes actually listed by the app for this model (when known).
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) return { ok: false, error: 'Grok context size must be a whole token count offered by the model (or null for default).' };
  const allowed = Array.isArray(allowedList) ? allowedList.filter((x) => Number.isInteger(x) && x > 0) : [];
  if (allowed.length && !allowed.includes(n)) {
    return { ok: false, error: `This Grok model offers only ${allowed.map(formatContextTokens).join(' or ')}.` };
  }
  if (!allowed.length) {
    return { ok: false, error: 'This Grok model does not list selectable context sizes.' };
  }
  return { ok: true, value: n };
}

/** Codex CODEX_CONFIG overrides for a chosen token window, or null when using model default. */
export function codexContextConfig(tokens) {
  const n = normalizeContextWindow('codex', tokens);
  if (!n) return null;
  return {
    model_context_window: n,
    model_auto_compact_token_limit: Math.round(n * CODEX_COMPACT_RATIO),
  };
}

/** Merge Codex context overrides into an existing CODEX_CONFIG env JSON string without losing unrelated keys.
 *  When no Oasis size is chosen (tokens == null), hand any inherited CODEX_CONFIG through untouched. */
export function mergeCodexConfigEnv(existingJson, tokens) {
  const patch = codexContextConfig(tokens);
  if (!patch) {
    return typeof existingJson === 'string' && existingJson.length ? existingJson : null;
  }
  let base = {};
  if (typeof existingJson === 'string' && existingJson.trim()) {
    try {
      const parsed = JSON.parse(existingJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) base = { ...parsed };
    } catch { /* ignore malformed inherited env when applying an explicit Oasis override */ }
  }
  return JSON.stringify({ ...base, ...patch });
}

/** Sanitize a per-runtime saved context window map carried across changeRuntime moves. */
export function cleanKeptContextWindows(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  for (const [rt, val] of Object.entries(raw)) {
    const clean = normalizeContextWindow(rt, val);
    if (clean !== null) out[rt] = clean;
  }
  return Object.keys(out).length ? out : null;
}

/** Update the per-runtime context window map when moving away from `fromRuntime`. */
export function nextKeptContextWindows(prev, fromRuntime, currentValue) {
  const out = { ...(cleanKeptContextWindows(prev) || {}) };
  const clean = normalizeContextWindow(fromRuntime, currentValue);
  if (clean !== null) out[fromRuntime] = clean;
  else delete out[fromRuntime];
  return Object.keys(out).length ? out : null;
}

/** Extract positive integer context window options reported by an ACP model's _meta. */
export function modelContextWindows(meta) {
  const list = Array.isArray(meta?.contextWindows)
    ? [...new Set(meta.contextWindows.map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b)
    : [];
  const total = Number(meta?.totalContextTokens);
  const defaultWindow = Number.isInteger(total) && total > 0 ? total : (list[0] ?? null);
  return { contextWindows: list, defaultContextWindow: defaultWindow };
}

export function formatContextTokens(v) {
  if (v === null || v === undefined) return 'default';
  if (v === 'auto') return 'auto';
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return String(v);
  if (n >= 1_000_000 && n % 1_000_000 === 0) return `${n / 1_000_000}M`;
  if (n >= 1_000 && n % 1_000 === 0) return `${n / 1_000}k`;
  if (n >= 1_000) return `${Math.round(n / 100) / 10}k`;
  return String(n);
}
