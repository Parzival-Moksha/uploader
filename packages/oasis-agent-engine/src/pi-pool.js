// Shared -kvu KV-pool coordinator for local Pi agents (Conrad, 15 Dec 2026: Setup A 2x86k / 176,128 unified pool).
// Pure decision logic — never aborts a streaming Pi turn (Pi's compact RPC calls abort() internally, so only IDLE agents compact).

export const POOL_SAFETY_MARGIN = 0.15; // 15% reserve -> 85% trigger (149,708 on Setup A 176,128 = 26,420 token headroom)
export const MIN_COMPACTABLE_TOKENS = 30000;
export const BUSY_TURN_HEADROOM_TOKENS = 16384;
export const POOL_WAIT_TIMEOUT_MS = 120000;
/**
 * A compaction is over when Pi says so, never when a clock runs out (Conrad, 31 Dec: on Glimmer 61k took 90.8 s, 102k
 * 165.8 s, 196k 369 s; the old 90 s timeout let the next prompt in while Pi still compacted, and Pi refused it: the turn
 * was lost). Only one still open after this long is ended for it: its process is started again once (hermes.js piRecover).
 */
export const COMPACT_RECOVERY_MS = 15 * 60_000;
/** A peer that waits for a compaction waits this much longer than the recovery, then goes on anyway (the last resort). */
export const COMPACT_WAIT_GRACE_MS = 60_000;

/** Normalized pool key from an endpoint's baseUrl so peers sharing one llama-server coordinate together. */
export function poolKeyFor(endpoint) {
  const raw = typeof endpoint === 'string' ? endpoint : endpoint?.baseUrl;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    const p = u.pathname.replace(/\/+$/, '');
    return `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${p}`;
  } catch {
    return null;
  }
}

const usedOf = (p) => (typeof p?.usedTokens === 'number' && Number.isFinite(p.usedTokens) && p.usedTokens > 0 ? p.usedTokens : 0);

function byLargest(a, b) {
  const diff = usedOf(b) - usedOf(a);
  if (diff !== 0) return diff;
  return String(a.id || '').localeCompare(String(b.id || ''));
}

/**
 * Decide what to do right before dispatching a prompt for `selfId` on a shared-KV pool.
 * Peers: [{ id, name, usedTokens, idle, compacting }]. `self` is idle right before its prompt starts.
 */
export function evaluatePoolBeforeTurn({ selfId, peers = [], poolTokens, safetyMargin = POOL_SAFETY_MARGIN } = {}) {
  if (!Number.isFinite(poolTokens) || poolTokens <= 0) {
    return { action: 'proceed', totalUsed: 0, threshold: 0 };
  }
  const margin = Number.isFinite(safetyMargin) && safetyMargin > 0 && safetyMargin < 0.5 ? safetyMargin : POOL_SAFETY_MARGIN;
  const threshold = Math.floor(poolTokens * (1 - margin));
  const totalUsed = peers.reduce((acc, p) => acc + usedOf(p), 0);
  if (totalUsed < threshold) {
    return { action: 'proceed', totalUsed, threshold };
  }

  // If a peer is already compacting, wait for it instead of triggering a second compaction.
  const activeCompact = peers.find((p) => p.compacting);
  if (activeCompact) {
    return { action: 'wait_compacting', waitForId: activeCompact.id, waitForName: activeCompact.name || activeCompact.id, totalUsed, threshold };
  }

  // Pick the biggest IDLE peer (>= MIN_COMPACTABLE_TOKENS). Never target a busy peer mid-turn.
  const idleBig = peers
    .filter((p) => (p.idle || p.id === selfId) && !p.compacting && usedOf(p) >= MIN_COMPACTABLE_TOKENS)
    .sort(byLargest);
  if (idleBig.length > 0) {
    const target = idleBig[0];
    return {
      action: 'compact',
      targetId: target.id,
      targetName: target.name || target.id,
      targetUsed: usedOf(target),
      totalUsed,
      threshold,
    };
  }

  // No idle peer is big enough to compact (e.g. self is tiny while a huge sibling is mid-turn).
  const busyBig = peers
    .filter((p) => !p.idle && p.id !== selfId && !p.compacting && usedOf(p) >= MIN_COMPACTABLE_TOKENS)
    .sort(byLargest);
  if (busyBig.length > 0) {
    const markIds = busyBig.map((p) => p.id);
    if (totalUsed + BUSY_TURN_HEADROOM_TOKENS >= poolTokens) {
      return {
        action: 'defer',
        waitForId: busyBig[0].id,
        waitForName: busyBig[0].name || busyBig[0].id,
        markIds,
        totalUsed,
        threshold,
      };
    }
    return { action: 'proceed_mark_busy', markIds, totalUsed, threshold };
  }

  return { action: 'proceed', totalUsed, threshold };
}

/**
 * Decide whether an idle peer should compact right after a turn finishes (post-turn rebalance or deferred flag).
 */
export function evaluatePoolAfterTurn({ peers = [], poolTokens, safetyMargin = POOL_SAFETY_MARGIN, forcedIds = [] } = {}) {
  if (!Number.isFinite(poolTokens) || poolTokens <= 0) {
    return { action: 'none', totalUsed: 0, threshold: 0 };
  }
  const margin = Number.isFinite(safetyMargin) && safetyMargin > 0 && safetyMargin < 0.5 ? safetyMargin : POOL_SAFETY_MARGIN;
  const threshold = Math.floor(poolTokens * (1 - margin));
  const totalUsed = peers.reduce((acc, p) => acc + usedOf(p), 0);
  if (peers.some((p) => p.compacting)) {
    return { action: 'none', totalUsed, threshold };
  }

  const forced = new Set(forcedIds || []);
  const forcedIdle = peers
    .filter((p) => forced.has(p.id) && p.idle && !p.compacting && usedOf(p) >= MIN_COMPACTABLE_TOKENS)
    .sort(byLargest);
  if (forcedIdle.length > 0) {
    const target = forcedIdle[0];
    return { action: 'compact', targetId: target.id, targetName: target.name || target.id, targetUsed: usedOf(target), totalUsed, threshold };
  }

  if (totalUsed >= threshold) {
    const idleBig = peers
      .filter((p) => p.idle && !p.compacting && usedOf(p) >= MIN_COMPACTABLE_TOKENS)
      .sort(byLargest);
    if (idleBig.length > 0) {
      const target = idleBig[0];
      return { action: 'compact', targetId: target.id, targetName: target.name || target.id, targetUsed: usedOf(target), totalUsed, threshold };
    }
  }

  return { action: 'none', totalUsed, threshold };
}

/** One-line thread notice emitted when the shared KV pool compacts an idle thread. */
export function poolCompactNotice({ targetName, beforeTokens, afterTokens, poolTokens }) {
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const poolLabel = Number.isFinite(poolTokens) && poolTokens > 0 ? `${Math.round(poolTokens / 1024)}k` : 'shared';
  const name = targetName || 'peer';
  if (Number.isFinite(beforeTokens) && beforeTokens > 0 && Number.isFinite(afterTokens) && afterTokens >= 0) {
    return `compacted ${name} (${fmt(beforeTokens)} -> ${fmt(afterTokens)} tokens) for ${poolLabel} shared KV pool`;
  }
  if (Number.isFinite(beforeTokens) && beforeTokens > 0) {
    return `compacted ${name} (from ${fmt(beforeTokens)} tokens) for ${poolLabel} shared KV pool`;
  }
  return `compacted ${name} for ${poolLabel} shared KV pool`;
}
