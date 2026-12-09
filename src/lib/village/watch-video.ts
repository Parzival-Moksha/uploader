// ░▒▓ A VIDEO TO WATCH — the page's half (Anorak, 2 Dec 08:44; the owner: "I just want agents who are done with
// videos to walk to me and follow me until I watch their video") ▓▒░
// The engine keeps one record per video and decides who follows (at most three, soonest expiry first, one per maker;
// Citizens' half). On the maker's snapshot: watch = { id, title, expiresOn, file, state, queued }. The page: its sign
// says WATCH and the last day; a follower keeps two to three metres behind him and never takes his keys unless he
// turns to it; 'later' sends it home for three hours; the video counts as watched once he has played it with sound for
// 30 seconds, or to its end when shorter, wherever he plays it (the thread, the Build tab, a screen in the world).
// Pure parts here: tested.

export type WatchState = 'waiting' | 'following' | 'later' | 'watched' | 'dismissed'

export interface WatchRecord {
  id: string
  title: string
  /** Its last useful day, 'YYYY-MM-DD', or null. */
  expiresOn: string | null
  /** What the page plays: an engine file URL (/files/<id>) or an http(s) URL. */
  file: string
  state: WatchState
  /** More of its videos waiting behind this one. */
  queued: number
  /** He watched it and the agent stays with him until he lets it go (Citizens 9318a381: state stays 'following'). */
  watched?: boolean
}

const STATES: WatchState[] = ['waiting', 'following', 'later', 'watched', 'dismissed']

/** A record as the page keeps it, or null for anything else. */
export function cleanWatch(value: unknown): WatchRecord | null {
  if (!value || typeof value !== 'object') return null
  const w = value as Record<string, unknown>
  if (typeof w.id !== 'string' || !w.id || typeof w.file !== 'string' || !w.file || !STATES.includes(w.state as WatchState)) return null
  const title = typeof w.title === 'string' && w.title.trim() ? w.title.trim().slice(0, 80) : 'a video'
  const expiresOn = typeof w.expiresOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(w.expiresOn) ? w.expiresOn : null
  return { id: w.id, title, expiresOn, file: w.file, state: w.state as WatchState, queued: typeof w.queued === 'number' && w.queued > 0 ? Math.floor(w.queued) : 0, ...(w.watched === true ? { watched: true } : {}) }
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Its last day in words: 'today', 'tomorrow', 'Thu 3 Dec'; 'gone' once past; null without one. */
export function watchDay(expiresOn: string | null, now: Date = new Date()): string | null {
  if (!expiresOn) return null
  const today = localDay(now)
  if (expiresOn < today) return 'gone'
  if (expiresOn === today) return 'today'
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  if (expiresOn === localDay(tomorrow)) return 'tomorrow'
  const [y, m, d] = expiresOn.split('-').map(Number)
  const day = new Date(y, m - 1, d)
  return `${DAYS[day.getDay()]} ${d} ${MONTHS[m - 1]}`
}

/** The sign over its head: 'WATCH: <title> · until <day>'; nothing once watched, sent home or put off till later. */
export function watchSign(watch: WatchRecord | null | undefined, now: Date = new Date()): string | null {
  // 'Later' clears the sign at once (the owner, 5 Dec: the yellow bar never went away after Later).
  if (!watch || watch.watched || watch.state === 'watched' || watch.state === 'dismissed' || watch.state === 'later') return null
  const day = watchDay(watch.expiresOn, now)
  const until = day === 'gone' ? ' · expired' : day ? ` · until ${day}` : ''
  return `WATCH: ${watch.title}${until}`
}

/** It follows him now (the engine chose it). */
export function isWatchFollowing(agent: { watch?: WatchRecord | null } | null | undefined): boolean {
  return agent?.watch?.state === 'following'
}

/** The path of a URL, whatever its host, query or hash ('/files/abc'), decoded; '' when it can't be read. */
function pathOf(url: string): string {
  try { return decodeURIComponent(new URL(url, 'http://x.invalid').pathname).replace(/\/+$/, '') } catch { return '' }
}

/** Is this playing video the record's file? Same path, whichever host serves it (127.0.0.1 or localhost, a port). */
export function sameVideo(src: string | null | undefined, file: string): boolean {
  if (!src || !file) return false
  const a = pathOf(src)
  const b = pathOf(file)
  return Boolean(a) && a === b
}

/** Watched: this much played with sound, or the whole video when it is shorter. */
export const WATCH_SEEN = { seconds: 30, endSlack: 0.75, maxStep: 1.5 } as const

export interface WatchMeter { last: number; played: number }

/**
 * One timeupdate of a video: adds the time played since the last one when it is heard (not muted, volume up) and
 * playing forward in small steps (a seek adds nothing). -> true once it counts as watched.
 */
export function stepWatchMeter(meter: WatchMeter, video: { currentTime: number; duration: number; muted: boolean; volume: number; paused: boolean }, ended = false): boolean {
  const delta = video.currentTime - meter.last
  meter.last = video.currentTime
  const heard = !video.muted && video.volume > 0
  if (heard && !video.paused && delta > 0 && delta <= WATCH_SEEN.maxStep) meter.played += delta
  const length = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity
  const need = Math.min(WATCH_SEEN.seconds, Math.max(1, length - WATCH_SEEN.endSlack))
  return meter.played >= need || (ended && heard && meter.played > 0 && meter.played >= Math.min(need, length * 0.8))
}

/** Does he face this spot (within maxAngle of where he looks)? Ground plane: [x, z]. */
export function facesSpot(at: [number, number], forward: [number, number], spot: [number, number], maxAngle = Math.PI / 4): boolean {
  const dx = spot[0] - at[0]
  const dz = spot[1] - at[1]
  const d = Math.hypot(dx, dz)
  const f = Math.hypot(forward[0], forward[1])
  if (d < 1e-3 || f < 1e-3) return false
  return (dx * forward[0] + dz * forward[1]) / (d * f) >= Math.cos(maxAngle)
}

/** A video he has not watched yet, as Mindcraft lists it (mission watch-in-the-thread, Morrow's part). */
export interface VideoToWatch {
  agentId: string
  /** Its maker, the agent whose thread holds it. */
  name: string
  title: string
  /** Its last day in words ('today', 'Thu 10 Dec'), or null without one. */
  day: string | null
  expiresOn: string | null
  /** More of its videos waiting behind this one. */
  queued: number
}

/**
 * The videos he has not watched yet, one per maker (the engine puts each maker's first one on its snapshot), soonest
 * last day first, then by maker: the Watch rows of his Carbon tab. Not his to watch: watched, sent home, dismissed or
 * past its last day. Opening a row opens the maker's thread, where the video plays: no player of its own.
 */
export function videosToWatch(agents: Array<{ id: string; name: string; watch?: WatchRecord | null }>, now: Date = new Date()): VideoToWatch[] {
  const out: VideoToWatch[] = []
  for (const a of agents) {
    const w = a.watch
    if (!w || w.watched || !(['following', 'waiting', 'later'] as WatchState[]).includes(w.state)) continue
    const day = watchDay(w.expiresOn, now)
    if (day === 'gone') continue
    out.push({ agentId: a.id, name: a.name, title: w.title, day, expiresOn: w.expiresOn, queued: w.queued })
  }
  return out.sort((a, b) => {
    if (a.expiresOn !== b.expiresOn) return !a.expiresOn ? 1 : !b.expiresOn ? -1 : a.expiresOn < b.expiresOn ? -1 : 1
    return a.name.localeCompare(b.name)
  })
}
