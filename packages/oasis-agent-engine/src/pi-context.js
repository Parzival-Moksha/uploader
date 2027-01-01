// Real Pi context sizing and live token fill (Conrad, 15 Dec 2026: Setup A 2x86k -kvu on 3080).
// Pure helpers plus a short, local-only llama-server /props + /slots probe. Never prints or logs an API key.

export const DEFAULT_PI_CONTEXT_WINDOW = 128000;
export const DEFAULT_PI_MAX_TOKENS = 16384;
// Single-slot cap as a share of a shared -kvu pool: 176,128 * 0.83 = 146,186 (matches soak-proven 146k single-slot borrow).
export const SINGLE_SLOT_POOL_RATIO = 0.83;
// Several agents on one pool share it evenly, but none is cut below this: a small pool for many stays usable, and the
// pool coordinator (pi-pool.js) keeps their sum inside it.
export const MIN_SHARED_WINDOW = 65536;

const MIN_CONTEXT_TOKENS = 1024;
const MAX_CONTEXT_TOKENS = 4_000_000;

/** Strict positive integer validator for contextWindow / sharedPoolTokens / maxTokens. Returns null if invalid. */
export function parseContextInt(value) {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < MIN_CONTEXT_TOKENS || n > MAX_CONTEXT_TOKENS) return null;
  return n;
}

/** True only for loopback or RFC1918 private LAN HTTP(S) URLs. Never probes public cloud APIs. */
export function isLocalEndpoint(baseUrl) {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) return false;
  let u;
  try { u = new URL(baseUrl.trim()); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || host === '0:0:0:0:0:0:0:1') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((x) => x > 255)) return false;
  if (a === 127 || a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/**
 * Single-call context fill from one assistant message_end's usage object (NOT cumulative turn billing).
 * In Pi 1.8 / OpenAI-compatible endpoints, input + cacheRead + cacheWrite + output is the live KV fill after the reply.
 */
export function piMessageContextTokens(u) {
  if (!u || typeof u !== 'object') return null;
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const sum = Math.round(n(u.input) + n(u.cacheRead) + n(u.cacheWrite) + n(u.output));
  return sum > 0 ? sum : null;
}

/** Context estimate immediately after a finished compaction_end event, or null if absent/aborted. */
export function piCompactionContextTokens(e) {
  if (!e || e.type !== 'compaction_end' || e.aborted || !e.result) return null;
  const after = e.result.estimatedTokensAfter;
  if (typeof after !== 'number' || !Number.isFinite(after) || after < 0) return null;
  return Math.round(after);
}

/** One agent's window on a shared pool: 83 % of it alone, else an even part among the agents that use the address. */
export function poolWindow(poolTokens, agentsOnPool = 1) {
  const alone = Math.floor(poolTokens * SINGLE_SLOT_POOL_RATIO);
  const n = Number.isInteger(agentsOnPool) && agentsOnPool > 1 ? agentsOnPool : 1;
  return Math.max(MIN_CONTEXT_TOKENS, n === 1 ? alone : Math.min(alone, Math.max(MIN_SHARED_WINDOW, Math.floor(poolTokens / n))));
}

// ---------------------------------------------------------------------------------------------------------------------
// The Glimmer pool plan (Conrad, 31 Dec 2026; Anorakdev 1839). Measured on Muse-Glimmer-1.5-30B UD-IQ2_M, KV q4_0,
// one -kvu pool of 262,144, two slots, effort low:
// - Pi 1.8 sizes a summary request's output from its CHARACTERS (pi-ai simple-options.js clampMaxTokensToContext with
//   estimate.js chars/3.5), because such a request carries no usage yet. Glimmer reads prose at about 5.6 characters a
//   token (recorded: 5.30-5.62 bytes per prompt token), so Pi counts long prose 1.6 times too high. Three of three summaries
//   of 90k real tokens of prose got max_tokens 1 on a 126,384 window and failed ("the summary is incomplete"), again and
//   again; code (2.45 a token) got 16,384 and passed. A larger timeout cannot fix that.
// - So the window Pi counts against is the slot itself (262,144: no request may be larger anyway), and Pi's own trigger
//   sits at 150,000 (reserve 112,144): the 30k + 150k the owner asked for fits, and a summary at that 150,000 trigger
//   still gets its 16,384 tokens for prose up to about 6.3 characters a token (recorded: 5.30-5.62; a large single-turn
//   overshoot to ~170k real tokens of pure prose at 5.62 chars/token would still clamp to 1).
//   Kept word for word: 12,000 by Pi's count (chars/4: about 8,500 tokens of prose, 19,600 of code).
// - The pool coordinator compacts at 80 % of the pool (209,715): 52,429 tokens stay free for two live turns.
// Only for an explicitly configured local Muse Glimmer pool of 262,144 (local/RFC1918 endpoint, Glimmer model id,
// explicit sharedPoolTokens or local env pool = 262,144) and at most two agents on it: a server that does not say
// "kv_unified" (llama.cpp b13505 never does) is not taken for a pool, and unrelated local or public models keep what they
// had. A window set by hand stays; the compaction plan follows it, or Pi's defaults below 32k.
export const GLIMMER_POOL_PLAN = Object.freeze({ poolTokens: 262144, contextWindow: 262144, reserveTokens: 112144, keepRecentTokens: 12000, safetyMargin: 0.2, maxAgents: 2 });

/** True only for Muse Glimmer model ids (e.g. muse-glimmer-1.5, Muse-Glimmer-1.5-30B-UD-IQ2_M). */
export function isGlimmerModel(model) {
  return typeof model === 'string' && /(?:^|[/:\s_-])muse[-_.\s]?glimmer(?:$|[/:\s_.-])/i.test(model.trim());
}

/** The plan for an explicitly configured local Glimmer pool, or null. agentsOnPool: the village's Pi agents on this address, this one included. */
export function piPoolPlan({ endpoint = null, explicitPool = null, agentsOnPool = 1 } = {}) {
  const n = Number.isInteger(agentsOnPool) && agentsOnPool > 1 ? agentsOnPool : 1;
  if (explicitPool !== GLIMMER_POOL_PLAN.poolTokens || n > GLIMMER_POOL_PLAN.maxAgents) return null;
  if (!isLocalEndpoint(endpoint?.baseUrl) || !isGlimmerModel(endpoint?.model)) return null;
  return GLIMMER_POOL_PLAN;
}

/** Pi's own compaction for a window on the plan: the plan's trigger share of it (150,000 of 262,144), or null (Pi's defaults) below 32,768. */
export function piCompactionPlan(contextWindow, plan = GLIMMER_POOL_PLAN) {
  const w = parseContextInt(contextWindow);
  if (!w || w < 32768) return null;
  const trigger = w === plan.contextWindow ? plan.contextWindow - plan.reserveTokens : Math.round((w * (plan.contextWindow - plan.reserveTokens)) / plan.contextWindow);
  const reserveTokens = Math.max(16384, w - trigger);
  const keepRecentTokens = Math.min(plan.keepRecentTokens, Math.floor((w - reserveTokens) / 4));
  return { reserveTokens, keepRecentTokens };
}

/**
 * The output limit Pi 1.8 gives a request (pi-ai simple-options.js clampMaxTokensToContext): inputTokens as Pi counts
 * them, i.e. characters / 3.5 for a summary request (no usage yet), the last usage plus the rest for a turn.
 */
export function piClampedMaxTokens({ contextWindow, inputTokens, maxTokens = DEFAULT_PI_MAX_TOKENS }) {
  if (!(contextWindow > 0)) return Math.max(1, maxTokens);
  const margin = Math.max(4096, Math.ceil(inputTokens * 0.15));
  let room = contextWindow - inputTokens - margin;
  if (room < 32768) room = Math.min(32768, contextWindow - inputTokens - 4096);
  return Math.min(maxTokens, Math.max(1, room));
}

/** How Pi 1.8 counts a request with no usage: characters / 3.5 (pi-ai estimate.js). */
export const piEstimateTokens = (chars) => Math.ceil(chars / 3.5);

/**
 * Resolve effective { contextWindow, maxTokens, sharedPoolTokens, source } for a Pi agent.
 * Priority: explicit endpoint settings > env pool override > probed llama-server /props+/slots > 128k fallback.
 * agentsOnPool: the village's Pi agents on this address, this one included. Never the server's slots: llama.cpp opens
 * several by itself, also for one agent alone.
 */
export function resolvePiContextConfig({ endpoint = null, probed = null, envPoolTokens = null, agentsOnPool = 1 } = {}) {
  const explicitWindow = parseContextInt(endpoint?.contextWindow);
  // An engine-wide OASIS_PI_SHARED_POOL_TOKENS is for local shared-KV servers; never apply it to a public endpoint.
  const localEnvPool = (!endpoint?.baseUrl || isLocalEndpoint(endpoint.baseUrl)) ? parseContextInt(envPoolTokens) : null;
  const explicitPool = parseContextInt(endpoint?.sharedPoolTokens) ?? localEnvPool;
  const probedPool = probed && probed.unified && probed.totalSlots >= 2 ? parseContextInt(probed.nCtx) : null;
  const sharedPoolTokens = explicitPool ?? probedPool ?? null;
  const plan = explicitPool ? piPoolPlan({ endpoint, explicitPool, agentsOnPool }) : null;

  let contextWindow;
  let source;
  if (explicitWindow) {
    contextWindow = explicitWindow;
    source = 'endpoint';
  } else if (plan) {
    contextWindow = plan.contextWindow;
    source = 'pool-plan';
  } else if (sharedPoolTokens) {
    contextWindow = poolWindow(sharedPoolTokens, agentsOnPool);
    source = explicitPool ? 'pool-config' : 'probe-unified';
  } else if (probed && parseContextInt(probed.slotCtx || probed.nCtx)) {
    contextWindow = parseContextInt(probed.slotCtx || probed.nCtx);
    source = 'probe-slot';
  } else {
    contextWindow = DEFAULT_PI_CONTEXT_WINDOW;
    source = 'default';
  }

  const maxTokens = Math.min(DEFAULT_PI_MAX_TOKENS, Math.max(1024, Math.floor(contextWindow / 4)));
  // Only on the plan's pool: Pi's own compaction for this window and the coordinator's margin (else nothing new here).
  const compaction = plan ? piCompactionPlan(contextWindow, plan) : null;
  return { contextWindow, maxTokens, sharedPoolTokens, source, ...(plan ? { compaction, poolSafetyMargin: plan.safetyMargin } : {}) };
}

/** Strip trailing /v1 so llama-server root endpoints (/props, /slots) can be probed from an OpenAI baseUrl. */
export function llamaServerRoot(baseUrl) {
  return String(baseUrl || '').trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
}

/**
 * Probe a local/RFC1918 llama-server (/props and /slots) for live n_ctx, total_slots and kv_unified.
 * Sends Authorization: Bearer only when apiKey is supplied and baseUrl is local/RFC1918. Never throws or logs the key.
 */
export async function probeLlamaServerContext({ baseUrl, apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = 1500 } = {}) {
  if (!isLocalEndpoint(baseUrl) || typeof fetchImpl !== 'function') return null;
  const root = llamaServerRoot(baseUrl);
  if (!root) return null;
  const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};

  async function getJson(rel) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    timer.unref?.();
    try {
      const res = await fetchImpl(`${root}${rel}`, { method: 'GET', headers, signal: ac.signal });
      if (!res || !res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  const [props, slots] = await Promise.all([getJson('/props'), getJson('/slots')]);
  if (!props && !Array.isArray(slots)) return null;

  const propsCtx = parseContextInt(props?.default_generation_settings?.n_ctx ?? props?.n_ctx);
  const slotList = Array.isArray(slots) ? slots : [];
  const slotCtx = parseContextInt(slotList[0]?.n_ctx);
  const totalSlotsRaw = Number(props?.total_slots || slotList.length || 0);
  const totalSlots = Number.isFinite(totalSlotsRaw) && totalSlotsRaw > 0 ? Math.round(totalSlotsRaw) : 1;
  const unified = Boolean(
    props?.kv_unified === true
    || props?.is_unified === true
    || props?.default_generation_settings?.kv_unified === true
    || slotList[0]?.kv_unified === true
  );
  const nCtx = slotCtx ?? propsCtx ?? null;
  if (!nCtx) return null;
  return { nCtx, slotCtx: slotCtx ?? nCtx, totalSlots, unified };
}
