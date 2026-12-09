// ░▒▓ A VIDEO TO WATCH — an agent with a finished video walks to the owner and follows him until he has watched it ▓▒░
// The owner, 2 Dec 08:42: "I don't wanna miss videos, and they usually have an expiry date on them. I just want agents
// who are done with videos to walk to me and follow me until I watch their video." Anorak 08:44 (the design) and
// Summoner (the page half): ONE record per video, made by a fixed call (a watcher as a named sender, or the agent's own
// me.mjs video), never by an agent's free words; the ENGINE decides who follows: at most three at once, soonest expiry
// first, then the oldest, one per maker (its next video queues behind its first). The page marks it watched (played
// 30 s, or to its end) or 'later' (20 minutes by default, then it comes again). This file is pure: records in, states out.

export const MAX_FOLLOWERS = 3;
// 'Later' is gone (the owner 6 Dec: he unchecks 'come to me when done' and closes the panel, or keeps the agent); an
// older record's laterUntil still runs out as before. The page marks it watched (played 30 s, or to its end) and
// releases it (the switch off); a watched video's maker stays with him until then.
export const LATER_MS = 20 * 60_000; // 'later' without minutes (the owner 3 Dec: three hours was 'the worst UX'; Anorak
// 5 Dec: his word stands). Only once per video: a second 'later' dismisses it (watch in the thread).
/** Closed video files (watched or dismissed) remembered apart from the records, so none is ever offered again. */
export const MAX_CLOSED = 1000;
/** A video's key: its file (or URL), case-blind. A re-render under the same path is the same video. */
export const videoKey = (r) => String(r?.path || r?.url || '').toLowerCase();
/** The closed list with this record's key added (or kept): [{ key, state: 'watched'|'dismissed', at, title }]. */
export function closeVideo(closed, rec, state, at = Date.now()) {
  const key = videoKey(rec);
  if (!key) return closed;
  return [...closed.filter((c) => c.key !== key), { key, state, at, title: String(rec.title || '').slice(0, 80) }].slice(-MAX_CLOSED);
}
export const MAX_RECORDS = 200;
/** Watched or expired records are kept this long (for the log and the page's 'watched' line), then dropped. */
export const KEEP_DONE_MS = 7 * 86_400_000;
export const VIDEO_EXT = ['.mp4', '.webm', '.mov', '.m4v', '.mkv'];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const localDay = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** A title: one line, 80 characters at most, never empty. */
export function cleanTitle(t) {
  const s = String(t ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!s) throw new Error('a video to watch needs a title (one line, 80 characters at most)');
  return s;
}

/** 'YYYY-MM-DD' (a real day), or null for none. */
export function cleanDay(d) {
  if (d === undefined || d === null || d === '') return null;
  const s = String(d).trim();
  if (!DAY.test(s) || localDay(new Date(`${s}T12:00:00`).getTime()) !== s) throw new Error(`until: a day as YYYY-MM-DD (got "${s.slice(0, 20)}")`);
  return s;
}

/** Expired: its last useful day is before today. */
export function expired(rec, now = Date.now()) {
  return !!rec.expiresOn && rec.expiresOn < localDay(now);
}

/**
 * Who does what now: Map id -> 'following' | 'waiting' | 'later' | 'watched' | 'expired'. The followers: open records
 * (not watched, not expired, no 'later' still running), one per maker (its oldest open one), soonest expiry first
 * (none last), then the oldest; the first MAX_FOLLOWERS follow, the rest wait at home with their sign lit.
 */
export function watchStates(records, now = Date.now()) {
  const out = new Map();
  const open = [];
  for (const r of records) {
    // Sent off (released: he unchecked 'come to me when done', the owner 6 Dec): home for good, watched or not.
    if (r.releasedAt) out.set(r.id, r.watchedAt ? 'watched' : 'dismissed');
    // Watched: a record made under the 6 Dec rule (stays) keeps its maker with him until he releases it; an older one
    // went home when watched, as it did then.
    else if (r.watchedAt && !r.stays) out.set(r.id, 'watched');
    else if (r.dismissedAt) out.set(r.id, 'dismissed');
    else if (!r.watchedAt && expired(r, now)) out.set(r.id, 'expired');
    else if (r.laterUntil && r.laterUntil > now) out.set(r.id, 'later');
    else open.push(r);
  }
  // One per maker: its first open video (by when it was made); the others queue behind it.
  const firstOf = new Map();
  for (const r of [...open].sort((a, b) => a.madeAt - b.madeAt)) if (!firstOf.has(r.agentKey)) firstOf.set(r.agentKey, r);
  const heads = [...firstOf.values()].sort((a, b) => {
    if (a.expiresOn !== b.expiresOn) return !a.expiresOn ? 1 : !b.expiresOn ? -1 : a.expiresOn < b.expiresOn ? -1 : 1;
    return a.madeAt - b.madeAt;
  });
  heads.forEach((r, i) => out.set(r.id, i < MAX_FOLLOWERS ? 'following' : 'waiting'));
  for (const r of open) if (!out.has(r.id)) out.set(r.id, 'waiting');
  return out;
}

/**
 * What a maker's snapshot carries (Summoner's shape): its record that matters most now, or null.
 * { id, title, expiresOn, file, state, queued: how many more of its videos wait behind this one }.
 * Following first, then a waiting or 'later' one (the sign stays lit at home); watched and expired never show.
 */
export function watchViewFor(agentKey, records, states, fileUrl = (r) => r.url || null) {
  const mine = records.filter((r) => r.agentKey === agentKey && ['following', 'waiting', 'later'].includes(states.get(r.id)));
  if (!mine.length) return null;
  const rank = { following: 0, waiting: 1, later: 2 };
  const head = [...mine].sort((a, b) => rank[states.get(a.id)] - rank[states.get(b.id)] || a.madeAt - b.madeAt)[0];
  return {
    id: head.id, title: head.title, expiresOn: head.expiresOn || null, file: fileUrl(head), state: states.get(head.id),
    ...(head.watchedAt ? { watched: true } : {}),
    ...(head.laterUntil && states.get(head.id) === 'later' ? { laterUntil: head.laterUntil } : {}),
    queued: mine.length - 1,
  };
}

/** Drop watched and expired records older than KEEP_DONE_MS, and keep at most MAX_RECORDS (the newest). */
export function pruneRecords(records, now = Date.now()) {
  const done = (r) => r.releasedAt || (r.watchedAt && !r.stays ? r.watchedAt : 0) || r.dismissedAt;
  const kept = records.filter((r) => (done(r) ? now - done(r) < KEEP_DONE_MS : expired(r, now) ? now - r.madeAt < KEEP_DONE_MS : true));
  return kept.length > MAX_RECORDS ? [...kept].sort((a, b) => a.madeAt - b.madeAt).slice(-MAX_RECORDS) : kept;
}

/**
 * Comes to him by its role (the owner 6 Dec: 'Come to me when done' green for 'that kind of agent'): what was set for
 * it (the owner, a named sender or Anorak), else on for an agent that has brought a video, never by default for Anorak
 * (he walks over, says his line and goes home) or the Studio's agent (it stays in the Studio).
 */
export function comesByRole(setting, hasBroughtVideo, name, studioAgent = 'tyler') {
  if (setting === true || setting === false) return setting;
  const n = String(name || '').toLowerCase();
  if (n.includes('anorak') || (studioAgent && n.includes(String(studioAgent).toLowerCase()))) return false;
  return !!hasBroughtVideo;
}
