// Online Worlds travel bridge (docs/missions/agents-online.md): routes an agent's online world travel
// request through the local engine to the exact installed Oasis browser tab where the owner asked.
//
// Security boundaries kept here:
// - Installed tabs only: only a browser socket with `ws.oasisPage === true && !ws.carriesSecret` may
//   register `canOnlineTravel`, be recorded as an agent's asking tab, or send `onlineTravelResult`.
//   An optional `verifyTab(ws, msg)` hook lets the tab-pairing layer enforce stronger tab proofs here.
// - Bound end-to-end: every request is sent ONLY to the tab where the owner last messaged that agent,
//   and every reply must match `(requestId, ws, tabId, agentId)`. Late or cross-tab replies are discarded.
// - Fixed-outcome allowlist: room chat, voices, images, stranger identifiers, invite codes, and raw
//   server errors never cross back to the agent (or into agent logs/memory).
import { randomUUID } from 'node:crypto';

export const ONLINE_TRAVEL_ACTIONS = ['enter', 'list'];
export const ONLINE_TRAVEL_TIMEOUT_MS = { enter: 30_000, list: 15_000 };

export const ONLINE_TRAVEL_OUTCOMES = new Set([
  'entered',
  'already-there',
  'listed',
  'none',
  'not-found',
  'ambiguous',
  'no-tab',
  'tab-closed',
  'busy',
  'cancelled',
  'save-blocked',
  'not-eligible',
  'auth-failed',
  'room-full',
  'denied',
  'offline',
  'timeout',
  'failed',
]);

const SUCCESS_OUTCOMES = new Set(['entered', 'already-there', 'listed', 'ambiguous', 'none']);
const WORLD_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TAB_ID_RE = /^[A-Za-z0-9_-]{4,80}$/;
const VISIBILITIES = new Set(['private', 'unlisted', 'public']);
const PAGE_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The tab proof: a browser says which page a socket comes from, and only this install's own page (its loopback name
 * AND its port) may take online travel. Any other page on this PC (a preview, a test copy, another local web app)
 * passes the engine's loopback door but not this. A program running as the owner can still write any Origin it likes.
 * @param {unknown} origin the socket's Origin header
 * @param {Record<string, string | undefined>} [env]
 */
export function isInstalledPageOrigin(origin, env = process.env) {
  if (typeof origin !== 'string' || !origin) return false;
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' || !PAGE_HOSTS.has(url.hostname)) return false;
    let port = String(env.OASIS_WEB_PORT || 4516);
    if (env.OASIS_PAGE_URL) {
      const page = new URL(env.OASIS_PAGE_URL);
      if (PAGE_HOSTS.has(page.hostname)) port = page.port || '80';
    }
    return (url.port || '80') === port;
  } catch {
    return false;
  }
}

/** Strip control/format characters and newlines so nothing raw reaches an agent prompt. */
export function cleanLabel(value, max = 64) {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .normalize('NFC')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim();
  return Array.from(cleaned).slice(0, max).join('').trim();
}

export function sanitizeTabId(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return TAB_ID_RE.test(trimmed) ? trimmed : null;
}

export function sanitizeWorldId(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return WORLD_ID_RE.test(trimmed) ? trimmed : null;
}

export function sanitizeOwnWorld(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = sanitizeWorldId(raw.id);
  if (!id) return null;
  const name = cleanLabel(raw.name, 64) || 'Untitled world';
  const visibility = VISIBILITIES.has(raw.visibility) ? raw.visibility : 'private';
  const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? Math.floor(raw.createdAt) : 0;
  return { id, name, visibility, createdAt };
}

export function sanitizeBrought(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const cleanList = (list) => (Array.isArray(list)
    ? list.map((x) => cleanLabel(x, 40)).filter(Boolean).slice(0, 12)
    : []);
  return {
    arrived: cleanList(raw.arrived),
    stayedHome: cleanList(raw.stayedHome),
  };
}

function broughtSummary(brought) {
  if (!brought) return '';
  const parts = [];
  if (brought.arrived.length) parts.push(`Arrived: ${brought.arrived.join(', ')}.`);
  if (brought.stayedHome.length) parts.push(`Stayed home: ${brought.stayedHome.join(', ')}.`);
  return parts.length ? ` ${parts.join(' ')}` : '';
}

/** Generate a safe, fixed-template message from a sanitized reply (never forwards raw error text). */
export function formatOnlineTravelMessage(reply) {
  const name = reply.world?.name ? `"${reply.world.name}"` : 'that online world';
  switch (reply.outcome) {
    case 'entered':
      return `Entered ${name}.${broughtSummary(reply.brought)}`;
    case 'already-there':
      return `Already in ${name}.${broughtSummary(reply.brought)}`;
    case 'listed': {
      const list = reply.candidates || [];
      if (!list.length) return 'You have no online worlds yet.';
      return `${list.length} own online world${list.length === 1 ? '' : 's'} (newest created first): ${list.map((w) => `"${w.name}" (${w.id})`).join(', ')}.`;
    }
    case 'none':
      return 'You have no online worlds yet. Create or import one in Go Online first.';
    case 'not-found':
      return 'No own online world matched that request. Not falling back to the local gallery.';
    case 'ambiguous': {
      const list = reply.candidates || [];
      const names = list.map((w) => `"${w.name}" (${w.id})`).join(', ');
      return names
        ? `More than one of your online worlds fits: ${names}. Ask the owner which one to enter.`
        : 'More than one of your online worlds fits. Ask the owner which one to enter.';
    }
    case 'no-tab':
      return 'No installed Oasis tab is connected where you asked. Open your Oasis page and ask again.';
    case 'tab-closed':
      return 'The installed Oasis tab where you asked closed or reloaded before travel finished.';
    case 'busy':
      return 'Another online action is already running in that tab. Try again in a moment.';
    case 'cancelled':
      return 'Online travel was cancelled because you left, switched worlds, or started another move.';
    case 'save-blocked':
      return 'Could not save pending local world changes before going online. Stayed in your local world.';
    case 'not-eligible':
      return 'Leave the current special screen or open a local world before entering an online world.';
    case 'auth-failed':
      return 'Could not sign in to Online Oasis right now. Stayed where you are.';
    case 'room-full':
      return 'That online world is full right now.';
    case 'denied':
      return 'Entry to that online world was not allowed.';
    case 'offline':
      return 'Online Oasis could not be reached right now.';
    case 'timeout':
      return 'Entering the online world timed out before arrival finished.';
    default:
      return 'Could not enter the online world right now. Stayed where you are.';
  }
}

/**
 * Strictly filter a page reply to the fixed allowlist. Never forwards raw room text or raw errors.
 * @param {any} raw
 * @returns {{ ok: boolean, outcome: string, message: string, world?: { id: string, name: string, visibility: string, createdAt: number }, candidates?: Array<{ id: string, name: string, visibility: string, createdAt: number }>, visitEpoch?: number, brought?: { arrived: string[], stayedHome: string[] } }}
 */
export function sanitizeOnlineTravelReply(raw) {
  const rawOutcome = typeof raw?.outcome === 'string' ? raw.outcome.trim() : '';
  // Every unknown or missing outcome fails closed, even when raw.ok is true (Merge Goat HOLD 73409ebf #3).
  const outcome = ONLINE_TRAVEL_OUTCOMES.has(rawOutcome) ? rawOutcome : 'failed';
  const world = sanitizeOwnWorld(raw?.world);
  const candidates = (outcome === 'ambiguous' || outcome === 'listed') && Array.isArray(raw?.candidates)
    ? raw.candidates.map(sanitizeOwnWorld).filter(Boolean).slice(0, outcome === 'listed' ? 25 : 5)
    : undefined;
  const visitEpoch = typeof raw?.visitEpoch === 'number' && Number.isSafeInteger(raw.visitEpoch) && raw.visitEpoch >= 0
    ? raw.visitEpoch
    : undefined;
  const brought = (outcome === 'entered' || outcome === 'already-there') ? sanitizeBrought(raw?.brought) : undefined;
  const ok = SUCCESS_OUTCOMES.has(outcome) && (outcome !== 'entered' && outcome !== 'already-there' ? true : Boolean(world));
  const finalOutcome = ok || !SUCCESS_OUTCOMES.has(outcome) ? outcome : 'failed';
  const base = {
    ok,
    outcome: finalOutcome,
    ...(world ? { world } : {}),
    ...(candidates ? { candidates } : {}),
    ...(visitEpoch !== undefined ? { visitEpoch } : {}),
    ...(brought ? { brought } : {}),
  };
  return { ...base, message: formatOnlineTravelMessage(base) };
}

/** True when a world-tool call asks for Online Oasis travel rather than a local gallery world. */
export function isOnlineTravelCall(toolName, args) {
  if (!args || typeof args !== 'object') return false;
  if (toolName === 'list_worlds') return args.online === true;
  if (toolName !== 'load_world') return false;
  if (args.online === true) return true;
  const hasWorldId = typeof args.worldId === 'string' && args.worldId.trim().length > 0;
  if (!hasWorldId && (args.newest === true || (typeof args.query === 'string' && args.query.trim().length > 0))) {
    return true;
  }
  return false;
}

/** Normalize MCP tool args (`load_world` / `list_worlds`) into an engine `onlineTravel` request. */
export function onlineTravelRequestFromTool(toolName, args = {}) {
  const action = toolName === 'list_worlds' ? 'list' : 'enter';
  const worldId = sanitizeWorldId(args.worldId);
  const query = cleanLabel(args.query || args.search || args.name, 64);
  const newest = args.newest === true || (!worldId && !query);
  return {
    action,
    ...(worldId ? { worldId } : {}),
    ...(query ? { query } : {}),
    ...(action === 'enter' && newest ? { newest: true } : {}),
  };
}

/**
 * Engine-side online travel coordinator.
 *
 * @param {{
 *   pages?: () => Array<any>,
 *   log?: (...a: any[]) => void,
 *   timeoutMs?: { enter?: number, list?: number },
 *   verifyTab?: (ws: any, msg: any) => boolean,
 * }} deps
 */
export function createOnlineTravel(deps = {}) {
  const waiting = new Map(); // requestId -> { resolve, timer, ws, tabId, agentId, action }
  const ownerTabs = new Map(); // agentId -> { ws, tabId, at }
  const log = deps.log || (() => {});
  const timeouts = {
    enter: deps.timeoutMs?.enter ?? ONLINE_TRAVEL_TIMEOUT_MS.enter,
    list: deps.timeoutMs?.list ?? ONLINE_TRAVEL_TIMEOUT_MS.list,
  };

  function isInstalledPage(ws) {
    return Boolean(ws && ws.oasisPage === true && !ws.carriesSecret);
  }

  /**
   * Register or clear an installed Oasis tab's online-travel capability.
   * @param {{ on?: boolean, tabId?: string }} [msg]
   * @param {any} [ws]
   */
  function canTravel({ on = true, tabId } = {}, ws) {
    if (!isInstalledPage(ws)) {
      throw new Error('online travel is only available to an installed Oasis page');
    }
    if (deps.verifyTab && on && !deps.verifyTab(ws, { on, tabId })) {
      throw new Error('tab proof rejected for online travel');
    }
    ws.canOnlineTravel = !!on;
    ws.onlineTabId = on ? (sanitizeTabId(tabId) || ws.onlineTabId || null) : null;
    ws.onlineTravelAt = Date.now();
    if (!on) pageClosed(ws);
    return { ok: true, tabId: ws.onlineTabId };
  }

  /** Record which installed Oasis tab the owner used for the current turn. Never accepts non-owner sockets. */
  function noteOwnerTab(agentId, ws) {
    if (typeof agentId !== 'string' || !agentId || !isInstalledPage(ws)) return false;
    ownerTabs.set(agentId, { ws, tabId: ws.onlineTabId || null, at: Date.now() });
    return true;
  }

  /** Cancel any in-flight travel request for `agentId`, notifying the tab so entry never completes late. */
  function cancelAgent(agentId, outcome = 'cancelled') {
    if (typeof agentId !== 'string' || !agentId) return 0;
    let count = 0;
    for (const [requestId, w] of [...waiting]) {
      if (w.agentId !== agentId) continue;
      clearTimeout(w.timer);
      waiting.delete(requestId);
      count += 1;
      try {
        if (w.ws && w.ws.readyState === 1) {
          w.ws.send(JSON.stringify({
            type: 'onlineTravel.cancel',
            requestId,
            agentId,
            ...(w.tabId ? { tabId: w.tabId } : {}),
          }));
        }
      } catch { /* socket already closed */ }
      w.resolve(sanitizeOnlineTravelReply({ ok: false, outcome }));
    }
    return count;
  }

  /** Clear the turn-scoped tab binding for `agentId` (turn ended, exited, or owner wrote without a page socket) and cancel any in-flight travel for that agent. */
  function clearOwnerTab(agentId) {
    if (typeof agentId !== 'string' || !agentId) return;
    ownerTabs.delete(agentId);
    cancelAgent(agentId, 'cancelled');
  }

  /**
   * Apply a message taken into a turn:
   * - Starting a new turn (`newTurn: true`) always clears any previous tab first, so another sender's turn has none.
   * - Owner message from an installed Oasis tab -> bind that tab (last page message wins).
   * - Owner message with NO page socket (Telegram, Mindcraft, HTTP) -> clear any prior tab binding.
   * @param {string} agentId
   * @param {{ from?: { kind?: string, via?: string, name?: string } | null, ownerTab?: any, newTurn?: boolean }} [info]
   */
  function takeTurnTab(agentId, { from = null, ownerTab = null, newTurn = false } = {}) {
    if (typeof agentId !== 'string' || !agentId) return;
    if (newTurn) clearOwnerTab(agentId);
    if (ownerTab && isInstalledPage(ownerTab)) {
      noteOwnerTab(agentId, ownerTab);
    } else if (from?.kind === 'owner' || newTurn) {
      clearOwnerTab(agentId);
    }
  }

  /** Return the currently bound open tab for `agentId`, or null. */
  function boundTabFor(agentId) {
    const entry = ownerTabs.get(agentId);
    if (!entry) return null;
    const { ws } = entry;
    if (!ws || ws.readyState !== 1 || !isInstalledPage(ws) || !ws.canOnlineTravel) return null;
    if (entry.tabId && ws.onlineTabId && entry.tabId !== ws.onlineTabId) return null;
    return { ws, tabId: ws.onlineTabId || entry.tabId || null };
  }

  /**
   * Send a bound travel request ONLY to the installed tab where the owner asked this agent.
   * @param {{ agentId?: string, action?: string, worldId?: string, query?: string, newest?: boolean }} [msg]
   */
  function request({ agentId, action = 'enter', worldId, query, newest } = {}) {
    if (typeof agentId !== 'string' || !agentId.trim()) {
      return Promise.resolve(sanitizeOnlineTravelReply({ ok: false, outcome: 'failed' }));
    }
    const safeAction = ONLINE_TRAVEL_ACTIONS.includes(action) ? action : null;
    if (!safeAction) {
      return Promise.resolve(sanitizeOnlineTravelReply({ ok: false, outcome: 'failed' }));
    }
    const bound = boundTabFor(agentId);
    if (!bound) {
      return Promise.resolve(sanitizeOnlineTravelReply({ ok: false, outcome: 'no-tab' }));
    }
    // One travel request in flight per tab at a time (Citizens' rule 2).
    for (const w of waiting.values()) {
      if (w.ws === bound.ws) {
        return Promise.resolve(sanitizeOnlineTravelReply({ ok: false, outcome: 'busy' }));
      }
    }
    const safeWorldId = worldId ? sanitizeWorldId(worldId) : null;
    if (worldId && !safeWorldId) {
      return Promise.resolve(sanitizeOnlineTravelReply({ ok: false, outcome: 'not-found' }));
    }
    const safeQuery = query ? cleanLabel(query, 64) : '';
    const reqPayload = {
      action: safeAction,
      ...(safeWorldId ? { worldId: safeWorldId } : {}),
      ...(safeQuery ? { query: safeQuery } : {}),
      ...(safeAction === 'enter' && (newest === true || (!safeWorldId && !safeQuery)) ? { newest: true } : {}),
    };
    const requestId = randomUUID();
    const timeoutMs = timeouts[safeAction] || ONLINE_TRAVEL_TIMEOUT_MS.enter;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!waiting.delete(requestId)) return;
        // Tell the page to cancel so a slow sign-in or save never enters the world after we reported timeout (Merge Goat HOLD #2).
        try {
          if (bound.ws.readyState === 1) {
            bound.ws.send(JSON.stringify({
              type: 'onlineTravel.cancel',
              requestId,
              agentId,
              ...(bound.tabId ? { tabId: bound.tabId } : {}),
            }));
          }
        } catch { /* socket already closed */ }
        resolve(sanitizeOnlineTravelReply({ ok: false, outcome: 'timeout' }));
      }, timeoutMs);
      timer.unref?.();
      waiting.set(requestId, { resolve, timer, ws: bound.ws, tabId: bound.tabId, agentId, action: safeAction });
      try {
        bound.ws.send(JSON.stringify({
          type: 'onlineTravel.request',
          requestId,
          agentId,
          ...(bound.tabId ? { tabId: bound.tabId } : {}),
          request: reqPayload,
        }));
      } catch {
        clearTimeout(timer);
        waiting.delete(requestId);
        resolve(sanitizeOnlineTravelReply({ ok: false, outcome: 'tab-closed' }));
      }
    });
  }

  /**
   * Receive a page's bound answer. Discards late, cross-tab, or mismatched replies.
   * @param {Record<string, any>} [msg]
   * @param {any} [ws]
   */
  function result(msg = {}, ws = null) {
    if (!isInstalledPage(ws)) {
      return { ok: false, error: 'online travel results are only accepted from an installed Oasis page' };
    }
    const requestId = typeof msg.requestId === 'string' ? msg.requestId : '';
    const w = waiting.get(requestId);
    if (!w) return { ok: true, late: true };
    if (w.ws !== ws) {
      log('onlineTravel: discarded reply from wrong tab');
      return { ok: false, error: 'reply came from a different tab' };
    }
    const replyTabId = sanitizeTabId(msg.tabId);
    if (w.tabId && replyTabId && replyTabId !== w.tabId) {
      log('onlineTravel: discarded reply with mismatched tabId');
      return { ok: false, error: 'reply tabId mismatch' };
    }
    if (typeof msg.agentId === 'string' && msg.agentId && msg.agentId !== w.agentId) {
      log('onlineTravel: discarded reply with mismatched agentId');
      return { ok: false, error: 'reply agentId mismatch' };
    }
    clearTimeout(w.timer);
    waiting.delete(requestId);
    w.resolve(sanitizeOnlineTravelReply(msg));
    return { ok: true };
  }

  /** Clean up bindings and immediately fail any waiting travel requests when a tab socket closes. */
  function pageClosed(ws) {
    if (!ws) return;
    for (const [agentId, entry] of ownerTabs) {
      if (entry.ws === ws) ownerTabs.delete(agentId);
    }
    for (const [requestId, w] of waiting) {
      if (w.ws !== ws) continue;
      clearTimeout(w.timer);
      waiting.delete(requestId);
      w.resolve(sanitizeOnlineTravelReply({ ok: false, outcome: 'tab-closed' }));
    }
  }

  return {
    canTravel,
    noteOwnerTab,
    clearOwnerTab,
    cancelAgent,
    takeTurnTab,
    boundTabFor,
    request,
    result,
    pageClosed,
    waiting: () => waiting.size,
  };
}
