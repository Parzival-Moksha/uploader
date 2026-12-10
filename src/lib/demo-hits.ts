// What visitors do inside the deployed Oasis, as counts (the owner, 2 Dec 07:32: "a bit more than just visits... spells
// cast... distance covered"; "No cookies, no addresses"; Anorak's list 07:34). Each count is one GET to the doorman's
// /api/demo/hit with an event word and at most a few fixed words (scripts/demo/world-hits.mjs keeps only those). On the
// hosted Oasis only; startDemoHits() runs once per page, and demoHit() from anywhere does nothing until then.
import { getPlayerAvatarPose } from './player-avatar-runtime'
import { deviceClass } from './device-class'

let started = false
const sentOnce = new Set<string>()
/** The window event library code fires to count something (see startDemoHits); a no-op where nothing listens. */
export const DEMO_HIT_EVENT = 'oasis:demo-hit'
export function signalDemoHit(e: string, fields: Record<string, string> = {}, once = false): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(DEMO_HIT_EVENT, { detail: { e, fields, once } }))
}

/** One count. Fields carry fixed words only; the server drops anything else. */
export function demoHit(event: string, fields: Record<string, string> = {}): void {
  if (!started || typeof window === 'undefined') return
  const q = new URLSearchParams({ e: event, ...fields })
  // Same-origin with the visitor's own cookie (Hacker, 2 Dec): the hit then counts against that visitor's own budget,
  // not the address budget a hall's first loads share. The doorman reads it for the limit only, as for every request.
  try { void fetch(`/api/demo/hit?${q}`, { method: 'GET', keepalive: true, cache: 'no-store' }).catch(() => {}) } catch { /* counts are best effort */ }
}
/** The same event at most once per page. */
export function demoHitOnce(event: string, fields: Record<string, string> = {}): void {
  if (!started || sentOnce.has(event)) return
  sentOnce.add(event)
  demoHit(event, fields)
}
/** The first world would not load. Once it has, a later refusal (a preview's own 3D canvas) is not a failed load. */
export function demoLoadFailed(kind: 'webgl'): void {
  if (!sentOnce.has('loaded')) demoHitOnce('fail', { k: kind })
}

/** Where a visit came from, as one word (the same words as the front page's, plus 'front' for its Enter). */
export function referrerWord(referrer: string, ownHost: string): string {
  if (!referrer) return 'direct'
  let host = ''
  try { host = new URL(referrer).hostname.toLowerCase() } catch { return 'other' }
  if (host === ownHost) return 'direct'
  if (host === '04515.xyz' || host === 'www.04515.xyz') return 'front'
  const is = (...names: string[]) => names.some((n) => host === n || host.endsWith(`.${n}`))
  // An app's own referrer (android-app://com.twitter.android) has the app's package as its host.
  if (is('x.com', 't.co', 'twitter.com', 'com.twitter.android')) return 'x'
  if (is('github.com')) return 'github'
  if (is('youtube.com', 'youtu.be', 'com.google.android.youtube')) return 'youtube'
  if (is('lu.ma', 'luma.com')) return 'luma'
  if (is('t.me', 'telegram.org', 'telegram.me', 'org.telegram.messenger')) return 'telegram'
  if (is('facebook.com', 'fb.com', 'fb.me', 'messenger.com', 'com.facebook.katana', 'com.facebook.orca', 'com.facebook.lite')) return 'facebook'
  if (is('instagram.com', 'com.instagram.android')) return 'instagram'
  if (is('linkedin.com', 'lnkd.in', 'com.linkedin.android')) return 'linkedin'
  if (is('reddit.com', 'redd.it', 'com.reddit.frontpage')) return 'reddit'
  if (is('news.ycombinator.com')) return 'hn'
  if (is('substack.com')) return 'substack'
  if (is('mail.google.com', 'outlook.live.com', 'outlook.office.com', 'mail.yahoo.com', 'com.google.android.gm')) return 'mail'
  if (/(^|\.)(google|bing|duckduckgo|ecosia)\./.test(host)) return 'search'
  return 'other'
}
export function loadBucket(ms: number): string { return ms < 3000 ? 'lt3' : ms < 10_000 ? 'lt10' : ms < 30_000 ? 'lt30' : 'more' }
export function walkBucket(m: number): string { return m < 1 ? '0' : m < 50 ? 'lt50' : m < 250 ? 'lt250' : 'more' }

/**
 * Starts the counts for this page: the world loaded (device, load-time bucket, where from), the first step, still
 * there at 5 and 15 minutes, worlds entered after the first, how far it walked (once, when the page is hidden or at
 * 15 minutes), and a world that would not load (no WebGL, not ready after a minute, a page error first).
 */
export function startDemoHits(): void {
  if (started || typeof window === 'undefined') return
  started = true
  const born = performance.now()
  // Counts from library code that should not import this module (quests, portals, chat, uploads): a window event
  // 'oasis:demo-hit' with { e, fields?, once? }. Words only; the server keeps fixed ones.
  window.addEventListener(DEMO_HIT_EVENT, (event) => {
    const d = (event as CustomEvent<{ e?: unknown; fields?: Record<string, unknown>; once?: boolean }>).detail || {}
    if (typeof d.e !== 'string' || !/^[a-z0-9]{1,12}$/.test(d.e)) return
    const fields: Record<string, string> = {}
    for (const [k, v] of Object.entries(d.fields || {})) if (/^[a-z]$/.test(k) && typeof v === 'string' && /^[a-z0-9-]{1,16}$/.test(v)) fields[k] = v
    if (d.once) demoHitOnce(d.e, fields); else demoHit(d.e, fields)
  })
  let loadedWorld: string | null = null

  // No WebGL: the world can't be drawn at all.
  try {
    const c = document.createElement('canvas')
    if (!(c.getContext('webgl2') || c.getContext('webgl'))) demoHitOnce('fail', { k: 'webgl' })
  } catch { demoHitOnce('fail', { k: 'webgl' }) }
  const timeout = window.setTimeout(() => { if (!loadedWorld) demoHitOnce('fail', { k: 'timeout' }) }, 60_000)
  // Only the Oasis's own errors (Hacker, 2 Dec): a browser extension's or another site's script error is not a failed load.
  const onError = (event: ErrorEvent) => {
    if (loadedWorld) return
    const file = event?.filename || ''
    if (file && !file.startsWith(location.origin)) return
    demoHitOnce('fail', { k: 'other' })
  }
  window.addEventListener('error', onError)

  // Walking: the avatar's position once a second; jumps over 30 m (a world change, a teleport) are not walking.
  let last: [number, number, number] | null = null
  let start: [number, number, number] | null = null
  let walked = 0
  const poll = window.setInterval(() => {
    const pose = getPlayerAvatarPose()
    if (!pose || !loadedWorld) return
    const p = pose.position
    if (!start) start = p
    if (last) {
      const d = Math.hypot(p[0] - last[0], p[2] - last[2])
      if (d < 30) walked += d
    }
    last = p
    if (Math.hypot(p[0] - start[0], p[2] - start[2]) > 1.5) demoHitOnce('step')
  }, 1000)
  const sendWalked = () => demoHitOnce('walked', { b: walkBucket(walked) })
  const onHide = () => { if (document.visibilityState === 'hidden' && loadedWorld) sendWalked() }
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('pagehide', () => { if (loadedWorld) sendWalked() })

  // The first quests (lib/first-quests/state.ts) say so with their own event.
  window.addEventListener('oasis:quest-complete', () => demoHitOnce('quest'))
  window.addEventListener('oasis:world-playable', (event) => {
    const worldId = (event as CustomEvent<{ worldId?: string }>).detail?.worldId || ''
    if (!loadedWorld) {
      loadedWorld = worldId || 'world'
      window.clearTimeout(timeout)
      window.removeEventListener('error', onError)
      const ua = navigator.userAgent || ''
      demoHitOnce('loaded', { d: deviceClass(ua, navigator.maxTouchPoints || 0), t: loadBucket(performance.now() - born), r: referrerWord(document.referrer, location.hostname) })
      window.setTimeout(() => demoHitOnce('stay5'), 5 * 60_000)
      window.setTimeout(() => { demoHitOnce('stay15'); sendWalked(); window.clearInterval(poll) }, 15 * 60_000)
      return
    }
    if (worldId && worldId !== loadedWorld) { loadedWorld = worldId; last = null; demoHit('world') }
  })
}
