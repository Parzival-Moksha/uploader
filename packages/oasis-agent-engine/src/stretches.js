// One thread across runtime moves (Anorak 9 Dec: "to him a move that hides what he said to the agent on the other
// runtime reads as a lost thread"). A move keeps the old runtime's store on disk (a Claude transcript, or an ACP agent's
// thread log); the agent remembers each past stretch: { runtime, sessionId, file, endedAt, model }. olderHistory reads the
// current store first and, when its start is reached, goes on into the stretch before it, a marker between them.
//
// The page's cursor is one number (`before`, an `at` of an event). A stretch gets a slot of 2^40 bytes in it: the current
// store is slot 0 (plain offsets, as always), the newest past stretch slot 1, and so on. An older piece's events carry
// `at` in their own slot, so the page's own cursor logic walks on without change. Tested: agent-engine-stretches.test.ts.
import fs from 'node:fs';

export const SLOT = 2 ** 40;
export const END = SLOT - 1; // "the end of that store"
export const MAX_STRETCHES = 12;

export const slotOf = (cursor) => Math.floor(Number(cursor) / SLOT);
export const offsetOf = (cursor) => Number(cursor) % SLOT;
export const encode = (slot, offset) => slot * SLOT + offset;

/** What a move records of the stretch it leaves. */
export function stretchRecord({ runtime, sessionId, file, endedAt = Date.now(), model = null }) {
  return { runtime, sessionId: sessionId || null, file: file || null, endedAt, ...(model ? { model } : {}) };
}

/** The past stretches, newest first (slot 1 = the newest), only those whose store still exists. */
export function pastStores(stretches, exists = (f) => fs.existsSync(f)) {
  const list = Array.isArray(stretches) ? stretches.filter((s) => s && typeof s.file === 'string') : [];
  return list.slice().reverse().filter((s) => exists(s.file));
}

/**
 * The line between two stretches: a plain notice. Not a 'thread' event: the page's reducer clears the whole log on one of
 * those (a new thread), and this one rides inside an older piece.
 */
export function markerEvent(agentId, { from, to, at }) {
  return { kind: 'notice', subtype: 'runtime-move', agentId, v: 1, history: true, at, text: `— the thread moved from ${from} to ${to} here; above it is what happened on ${from} —`, ts: 0 };
}

/**
 * olderHistory across stretches. read(file, runtime, { before, ...opts }) -> { events, from, done } for one store.
 * current: { runtime, read } for the store olderHistory read before this feature; stretches: the agent's records.
 * -> { events, from, done }
 */
export function olderAcross({ agentId, before, currentRuntime, readCurrent, stretches, read, exists }) {
  const slot = typeof before === 'number' && Number.isFinite(before) ? slotOf(before) : 0;
  const stores = pastStores(stretches, exists);
  if (slot === 0) {
    const r = readCurrent();
    if (!r.done || !stores.length) return r;
    // The current store's start is reached: the newest past stretch comes next, after a marker.
    return { events: [markerEvent(agentId, { from: stores[0].runtime, to: currentRuntime, at: encode(1, END) }), ...r.events], from: encode(1, END), done: false };
  }
  const s = stores[slot - 1];
  if (!s) return { events: [], from: 0, done: true };
  const off = offsetOf(before);
  const r = read(s.file, s.runtime, off >= END ? null : off);
  const events = r.events.map((e) => (typeof e.at === 'number' ? { ...e, at: encode(slot, e.at) } : e));
  if (!r.done) return { events, from: encode(slot, r.from), done: false };
  const next = stores[slot];
  if (!next) return { events, from: 0, done: true };
  return { events: [markerEvent(agentId, { from: next.runtime, to: s.runtime, at: encode(slot + 1, END) }), ...events], from: encode(slot + 1, END), done: false };
}
