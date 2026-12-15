// ░▒▓ THE 3D PILL DECK — Anorak, 12 Dec 2026 (the owner's go, 15:36): a Daily Pill issue as a walkable world ▓▒░
// One card per story of the issue (its leads, then every desk in order), each the story's first harvested source:
// the source's own title, site, page shot or tweet, and full text. Same reading as innermost/pill_deck.py, so the
// flat deck and the walkable one show the same articles. Pure: no fs, no fetch (lib/pill-deck/deck-server.ts reads
// the files; components/forge/pill-deck/ draws them). Full article texts stay on this machine: the world in the
// database holds only its name, sky and lights; the cards come from a localhost-only route at walk time.

export const PILL_DESK_NAMES: Record<string, string> = {
  superhacker: 'The Superhacker',
  curve: 'Intelligence Explosion',
  algoprog: 'Algoprog',
  leash: 'Whisperer News',
  walls: 'AI Solving Everything',
  money: 'The Money',
  markets: 'The Markets',
  chain: 'The Chains',
  drama: 'The Drama',
  open: 'The Open Frontier',
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export const PILL_WORLD_PREFIX = 'ASI Pill '

export function isPillDate(date: unknown): date is string {
  if (typeof date !== 'string' || !DATE_RE.test(date)) return false
  const t = Date.parse(`${date}T00:00:00Z`)
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === date
}

export function pillWorldName(date: string): string {
  return `${PILL_WORLD_PREFIX}${date}`
}

/** The issue date a world shows, from its name ("ASI Pill 2026-12-12"), or null for any other world. */
export function pillDateOfWorldName(name: unknown): string | null {
  if (typeof name !== 'string' || !name.startsWith(PILL_WORLD_PREFIX)) return null
  const date = name.slice(PILL_WORLD_PREFIX.length).trim()
  return isPillDate(date) ? date : null
}

/** v2 room (not drawn in v1): a floating emblem or avatar above the card. */
export interface PillEmblem {
  kind: 'avatar' | 'image' | 'glb'
  src: string
}

export interface PillCard {
  id: string
  index: number
  desk: string
  section: string
  /** The issue's own headline and words for the story. */
  story: string
  storyBody: string
  soWhat: string
  lead: boolean
  url: string
  label: string
  kind: 'x' | 'web'
  shape: 'wide' | 'portrait'
  title: string
  site: string
  author: string
  handle: string
  when: string
  /** The harvested full text ('' when not harvested: the card shows the issue's words). */
  text: string
  verdict: string
  /** Asset paths, served by /api/pill-deck/<date>/asset/<path>: 'pages/12.png', 'avatars/sama.jpg', 'media/69_0.jpg', 'lead/lockcase.png'. */
  shot: string
  avatar: string
  media: string[]
  leadImage: string
  leadImageAlt: string
  /** v2: per-card emblem. Always null in v1. */
  emblem: PillEmblem | null
}

export interface PillDeck {
  date: string
  name: string
  issue: number | null
  headline: string
  cards: PillCard[]
}

type Json = Record<string, unknown>
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

export function normUrl(u: string): string {
  return (u || '').split('#')[0].replace(/\/+$/, '').replace('://www.', '://').replace('twitter.com', 'x.com').toLowerCase()
}

/** A harvested file path we will serve: one plain file name under pages/, avatars/ or media/ (no '..', no slashes beyond the folder). */
export function cleanAssetPath(p: unknown): string {
  const s = str(p).replace(/\\/g, '/')
  return /^(pages|avatars|media)\/[A-Za-z0-9][A-Za-z0-9._-]*\.(png|jpe?g|webp|gif)$/i.test(s) ? s : ''
}

interface StoryRef { desk: string; title: string; body: string; soWhat: string; lead: boolean; sources: unknown[]; image: string; alt: string }

function storiesOf(issue: Json): StoryRef[] {
  const out: StoryRef[] = []
  for (const l of arr(issue.leads)) {
    const lead = obj(l)
    const body = Array.isArray(lead.body) ? lead.body.map(str).join(' ') : str(lead.body)
    out.push({ desk: str(lead.desk), title: str(lead.title), body, soWhat: str(lead.so_what), lead: true, sources: arr(lead.sources), image: str(lead.image), alt: str(lead.alt) })
  }
  for (const [key, d] of Object.entries(obj(issue.desks))) {
    for (const it of arr(obj(d).items)) {
      const item = obj(it)
      out.push({ desk: key, title: str(item.head), body: str(item.body), soWhat: str(item.so_what), lead: false, sources: arr(item.sources), image: '', alt: '' })
    }
  }
  return out
}

const WIDE_TEXT = 900

/** The deck for one issue: drop/<date>.json and dose_<date>/sources.json, already parsed. */
export function buildPillDeck(date: string, issueRaw: unknown, sourcesRaw: unknown, opts: { max?: number } = {}): PillDeck {
  const issue = obj(issueRaw)
  const max = Math.max(1, Math.min(80, opts.max ?? 40))
  const byUrl = new Map<string, Json>()
  for (const v of Object.values(obj(sourcesRaw))) {
    const h = obj(v)
    for (const u of [str(h.url), str(h.final_url)]) if (u && !byUrl.has(normUrl(u))) byUrl.set(normUrl(u), h)
  }
  const cards: PillCard[] = []
  const seen = new Set<string>()
  for (const story of storiesOf(issue)) {
    if (cards.length >= max) break
    for (const s of story.sources) {
      const url = typeof s === 'string' ? s : str(obj(s).url)
      if (!url || !/^https?:\/\//i.test(url) || seen.has(normUrl(url))) continue
      seen.add(normUrl(url))
      const h = byUrl.get(normUrl(url)) || {}
      const kind: 'x' | 'web' = str(h.kind) === 'x' || (!h.kind && /\/\/(x|twitter)\.com\//i.test(url)) ? 'x' : 'web'
      const text = str(h.text)
      const media = arr(h.media).map(m => cleanAssetPath(typeof m === 'string' ? m : obj(m).file)).filter(Boolean).slice(0, 4)
      const index = cards.length
      cards.push({
        id: `c${String(index + 1).padStart(2, '0')}`,
        index,
        desk: story.desk,
        section: PILL_DESK_NAMES[story.desk] || story.desk.toUpperCase(),
        story: story.title,
        storyBody: story.body,
        soWhat: story.soWhat,
        lead: story.lead,
        url,
        label: str(obj(s).label) || str(h.site),
        kind,
        shape: story.lead || (kind === 'web' && text.length >= WIDE_TEXT) ? 'wide' : 'portrait',
        title: str(h.title) || str(h.headline),
        site: str(h.site),
        author: str(h.author),
        handle: str(h.handle),
        when: str(h.published) || str(h.created_at),
        text,
        verdict: str(h.verdict) || 'not harvested',
        shot: cleanAssetPath(h.screenshot),
        avatar: cleanAssetPath(h.avatar),
        media,
        leadImage: /^[A-Za-z0-9][A-Za-z0-9._-]*\.(png|jpe?g|webp)$/i.test(story.image) ? `lead/${story.image}` : '',
        leadImageAlt: story.alt,
        emblem: null,
      })
      break // one source per story: the first, the primary
    }
  }
  // Grouped by section, in the order the issue first shows each one; a section's lead story heads it.
  const deskOrder = new Map<string, number>()
  for (const c of cards) if (!deskOrder.has(c.desk)) deskOrder.set(c.desk, deskOrder.size)
  const grouped = cards
    .map((c, k) => ({ c, k }))
    .sort((a, b) => (deskOrder.get(a.c.desk)! - deskOrder.get(b.c.desk)!) || (Number(b.c.lead) - Number(a.c.lead)) || a.k - b.k)
    .map(({ c }, index) => ({ ...c, index, id: `c${String(index + 1).padStart(2, '0')}` }))
  const issueNo = typeof issue.issue === 'number' ? issue.issue : null
  return { date, name: pillWorldName(date), issue: issueNo, headline: str(issue.headline), cards: grouped }
}

// ─── The aisle: a gentle left-hand curve, cards on both sides facing the walkway, a gap and a sign between sections ───

export const PILL_CARD_SIZE = { wide: { w: 2.4, h: 1.5 }, portrait: { w: 1.2, h: 1.6 } } as const
export const PILL_AISLE = { radius: 42, side: 2.6, gap: 0.7, sectionGap: 3.2, cardY: 1.75, start: 3 } as const

export interface PillPose { position: [number, number, number]; yaw: number }
export interface PillCardPlace extends PillPose { id: string; side: -1 | 1; s: number }
export interface PillSectionPlace extends PillPose { desk: string; section: string; s: number; count: number }
export interface PillLayout { cards: PillCardPlace[]; sections: PillSectionPlace[]; length: number; spawn: PillPose; path: Array<[number, number]> }

/** Point and heading on the aisle's centre line at arc length s (s = 0 at the first sign, heading -z, curving to +x). */
export function aislePoint(s: number, radius: number = PILL_AISLE.radius): { x: number; z: number; tx: number; tz: number } {
  const th = s / radius
  return { x: radius - radius * Math.cos(th), z: -radius * Math.sin(th), tx: Math.sin(th), tz: -Math.cos(th) }
}

/** yaw that turns a plane's +z face toward (dx, dz). */
const yawToward = (dx: number, dz: number) => Math.atan2(dx, dz)

export function layoutPillDeck(cards: Array<Pick<PillCard, 'id' | 'desk' | 'section' | 'shape'>>): PillLayout {
  const { radius, side, gap, sectionGap, cardY, start } = PILL_AISLE
  const places: PillCardPlace[] = []
  const sections: PillSectionPlace[] = []
  let s = start
  let i = 0
  while (i < cards.length) {
    const desk = cards[i].desk
    let j = i
    while (j < cards.length && cards[j].desk === desk) j++
    const sign = aislePoint(s, radius)
    sections.push({ desk, section: cards[i].section, s, count: j - i, position: [sign.x, 3.4, sign.z], yaw: yawToward(-sign.tx, -sign.tz) })
    s += 1.2
    // Each side has its own cursor; cards alternate right, left.
    const cursor: Record<-1 | 1, number> = { [-1]: s, [1]: s } as Record<-1 | 1, number>
    for (let k = i; k < j; k++) {
      const sd: -1 | 1 = (k - i) % 2 === 0 ? 1 : -1
      const w = PILL_CARD_SIZE[cards[k].shape].w
      const mid = cursor[sd] + w / 2
      cursor[sd] += w + gap
      const p = aislePoint(mid, radius)
      // the walker's right is (-tz, tx) for heading (tx, tz)
      const nx = -p.tz, nz = p.tx
      const x = p.x + sd * side * nx, z = p.z + sd * side * nz
      places.push({ id: cards[k].id, side: sd, s: mid, position: [x, cardY, z], yaw: yawToward(-sd * nx, -sd * nz) })
    }
    s = Math.max(cursor[-1], cursor[1]) + sectionGap
    i = j
  }
  const path: Array<[number, number]> = []
  for (let t = -2; t <= s + 0.01; t += 1) { const p = aislePoint(t, radius); path.push([p.x, p.z]) }
  return { cards: places, sections, length: s, spawn: { position: [0, 0, 1], yaw: Math.PI }, path }
}
