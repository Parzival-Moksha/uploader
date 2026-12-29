// The intro overlay: "04515 / D3BU9 Y0UR531F" drawn over the live world for about three seconds.
// It replaced the full-screen splash, which hid the world for longer than loading took.
// Everything here is plain data and maths (glyphs, layout, timing, the saved choice) so it can be
// tested without a browser; IntroOverlay.tsx only draws it.
//
// The letters are a 5x7 dot-matrix font drawn as SVG paths: no web font, so it looks the same on
// Windows, Mac and Linux, and a dot-matrix letter is mostly holes, which is the point of the overlay.

// The owner's pick (19 Nov): Pixels stays, with Sunrise's sun behind it; Scanline, Sigil, Ghost and Sunrise go; a dense
// ASCII-art 04515 is new, and a generated picture with real transparency (the Forged emblem). A saved choice of a
// deleted one falls back to the default.
export type IntroVariantId = 'pixels' | 'ascii' | 'emblem'
export type IntroChoice = IntroVariantId | 'off'

export interface IntroVariant {
  id: IntroVariantId
  label: string
  blurb: string
}

export const INTRO_VARIANTS: IntroVariant[] = [
  { id: 'pixels', label: 'Pixels', blurb: 'White glass blocks over a striped sun rising, a cyan horizon.' },
  { id: 'ascii', label: 'ASCII', blurb: 'The title in dense characters with a faint halo, a terminal at dusk.' },
  { id: 'emblem', label: 'Forged emblem', blurb: 'Forged iron numbers with glowing cyan runes and embers: a painted title, see-through around it.' },
]

export const DEFAULT_INTRO_CHOICE: IntroChoice = 'emblem'
/**
 * The Forged emblem: generated 2026-11-23 (Gemini 3 Pro Image through OpenRouter, $0.14) on pure black, keyed by
 * brightness to real transparency, then alpha-cleaned and compressed into three WebP files: laptop (1024x545, ~74 kB),
 * phone (640x341, ~37 kB) and wide screens (1600x852, ~154 kB: at 1920x1080 the 1024 one loses the grain of the metal).
 */
export const INTRO_EMBLEM_URL = '/ui/intro/forged-emblem.webp'
export const INTRO_EMBLEM_MOBILE_URL = '/ui/intro/forged-emblem-mobile.webp'
export const INTRO_EMBLEM_WIDE_URL = '/ui/intro/forged-emblem-wide.webp'
export const INTRO_EMBLEM_SIZE = { width: 1024, height: 545 }
export const INTRO_EMBLEM_MOBILE_MAX_PX = 768
/** The emblem's width inside INTRO_VIEW. */
export const INTRO_EMBLEM_DRAWN_WIDTH = 1360
/** Drawn wider than this many real screen pixels, the 1024 px file is stretched by more than a quarter: take the wide one. */
export const INTRO_EMBLEM_WIDE_FROM_PX = 1280

/** The lightest emblem that stays sharp: phones (upright and sideways) the small one, big or dense screens the wide one. */
export function selectEmblemUrl(viewportWidth?: number, viewportHeight?: number, pixelRatio = 1): string {
  if (viewportWidth == null || viewportWidth <= 0) return INTRO_EMBLEM_URL
  const shortSide = viewportHeight != null && viewportHeight > 0
    ? Math.min(viewportWidth, viewportHeight)
    : viewportWidth
  if (viewportWidth <= INTRO_EMBLEM_MOBILE_MAX_PX || shortSide <= 500) return INTRO_EMBLEM_MOBILE_URL
  // The intro's SVG is fitted whole into the window (xMidYMid meet).
  const scale = Math.min(viewportWidth / INTRO_VIEW.width, (viewportHeight || viewportWidth) / INTRO_VIEW.height)
  return INTRO_EMBLEM_DRAWN_WIDTH * scale * pixelRatio > INTRO_EMBLEM_WIDE_FROM_PX ? INTRO_EMBLEM_WIDE_URL : INTRO_EMBLEM_URL
}

let emblemUrlOnPage: string | null = null
/** The file the intro loaded on this page. */
export function rememberEmblemUrl(url: string): void { emblemUrlOnPage = url }
/** The emblem for the main menu: the file the intro already loaded, so opening the menu downloads nothing. */
export function menuEmblemUrl(): string {
  return emblemUrlOnPage ?? selectEmblemUrl(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1)
}

export type EmblemStatus = 'idle' | 'loading' | 'ready' | 'failed'
export type EmblemRenderMode = 'waiting' | 'emblem' | 'pixels'

/**
 * Only fall back to Pixels when the picture actually failed to load. While idle or loading, wait quietly on the
 * backdrop so there is never a flash of Pixels before the Forged emblem arrives.
 */
export function emblemRenderMode(status: EmblemStatus): EmblemRenderMode {
  if (status === 'ready') return 'emblem'
  if (status === 'failed') return 'pixels'
  return 'waiting'
}

/**
 * Loads the emblem picture once and says how it went. 'failed' (a package without the file, offline) falls back to
 * Pixels so the intro is never a broken image. `load` is the browser's image decode, passed in so this is testable.
 */
export function createEmblemLoader(load: () => Promise<unknown>) {
  let status: EmblemStatus = 'idle'
  const waiters = new Set<() => void>()
  const settle = (next: EmblemStatus) => { status = next; waiters.forEach(fn => fn()); waiters.clear() }
  return {
    status: () => status,
    start(): void {
      if (status !== 'idle') return
      status = 'loading'
      load().then(() => settle('ready'), () => settle('failed'))
    },
    /** Called once when the load settles (at once if it already has). Returns an unsubscribe. */
    onSettled(fn: () => void): () => void {
      if (status === 'ready' || status === 'failed') { fn(); return () => {} }
      waiters.add(fn)
      return () => { waiters.delete(fn) }
    },
  }
}
export const INTRO_TITLE = '04515'
export const INTRO_SUBTITLE = 'D3BU9 Y0UR531F'

const STORAGE_KEY = 'oasis-intro-overlay'
export const INTRO_PREVIEW_EVENT = 'oasis:intro-overlay-preview'
export const INTRO_CHANGED_EVENT = 'oasis:intro-overlay-changed'

export function isIntroChoice(value: unknown): value is IntroChoice {
  return value === 'off' || INTRO_VARIANTS.some(v => v.id === value)
}

/** URL `?intro=<id|off>` wins, then the saved choice, then the default. */
export function readIntroChoice(): IntroChoice {
  if (typeof window === 'undefined') return DEFAULT_INTRO_CHOICE
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('intro')
    if (isIntroChoice(fromUrl)) return fromUrl
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (isIntroChoice(saved)) return saved
  } catch { /* private mode: fall through */ }
  return DEFAULT_INTRO_CHOICE
}

export function saveIntroChoice(choice: IntroChoice): void {
  try { window.localStorage.setItem(STORAGE_KEY, choice) } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent(INTRO_CHANGED_EVENT, { detail: { choice } }))
}

// ── Timing ────────────────────────────────────────────────────────────────────────────────────

export const INTRO_FADE_IN_MS = 350
export const INTRO_VISIBLE_MS = 3000
export const INTRO_FADE_OUT_MS = 700
/** At home the picture waits until everything big stands (introHomeFadeAt); after that a long fade is only more waiting. */
export const HOME_FADE_OUT_MS = 400
export const INTRO_SHADER_CAP_MS = 2500
/** If the canvas never shows up (a failed load), the overlay still leaves after this long. */
export const INTRO_HARD_CAP_MS = 10000

// ── "About N s" on the deployed Oasis's intro (Anorak, 4 Dec: strangers leave during the first load; give them something
// that says how long). Measured on the live demo after compression (the Innkeeper, 4 Dec): about 2.8 MB arrive before
// the world is walkable on a laptop and on a phone alike, then the app starts (about 1.5 s on a laptop, 3 s on a phone).
/** Bytes a stranger downloads before the world is walkable (the Innkeeper, live 6458fcc after the code split, 4 Dec: 3.13 MB laptop, 3.11 MB phone, compressed). */
export const FIRST_LOAD_BYTES = 3.1 * 1048576
export const BOOT_MS = { laptop: 1500, phone: 3000 } as const

/**
 * Seconds left until the world is walkable, from what has arrived so far: the rest of FIRST_LOAD_BYTES at the rate seen,
 * plus the app's start. At least 1; never more than `previous` + 1 (it counts down, it does not jump up).
 */
export function introEtaSeconds(i: { elapsedMs: number; receivedBytes: number; bootMs: number; previous?: number | null }): number {
  const rate = i.elapsedMs > 300 && i.receivedBytes > 0 ? i.receivedBytes / i.elapsedMs : null // bytes per ms
  const left = Math.max(0, FIRST_LOAD_BYTES - i.receivedBytes)
  const downloadMs = rate ? left / rate : left / 1000 // unknown rate: assume 8 Mbit/s
  const boot = i.receivedBytes >= FIRST_LOAD_BYTES * 0.9 ? i.bootMs / 2 : i.bootMs
  let s = Math.max(1, Math.ceil((downloadMs + boot) / 1000))
  if (i.previous != null) s = Math.min(s, i.previous + 1)
  return s
}

/** After the walkable world, the intro waits at most this long for the sky and the settled camera. */
export const WORLD_ON_SCREEN_CAP_MS = 1500

/**
 * When the deployed Oasis's intro may fade (Perf, 4 Dec: the film walk showed a dark sky with glowing blobs and the camera
 * still tilting for about a second after the intro): the world walkable, the sky's first picture on, the camera settled;
 * at the latest WORLD_ON_SCREEN_CAP_MS after walkable. Null while it should still show.
 */
export function introWorldOnScreenAt(i: { nowMs: number; walkableAt: number | null; skyAt: number | null; settledAt: number | null }): number | null {
  if (i.walkableAt === null) return null
  if (i.skyAt !== null && i.settledAt !== null) return Math.max(i.walkableAt, i.skyAt, i.settledAt)
  const cap = i.walkableAt + WORLD_ON_SCREEN_CAP_MS
  return i.nowMs >= cap ? cap : null
}

export type IntroPhase = 'showing' | 'leaving' | 'gone'

/**
 * At home: the longest the picture stays once you can walk, for the drawn world and the bodies of the agents near you.
 * Not longer than this on purpose: in a full village three quick frames in a row, or the last near body, can take
 * seconds, and a picture that waits for them only keeps you from the world (27 Dec: 4 s after you could walk).
 */
export const HOME_READY_CAP_MS = 750

/**
 * At home: how long the picture waits for the big things in your first view (a house whose file is still being read, or
 * whose shaders are not ready). A file that never comes holds it no longer than this: until 5.6 s after the picture came
 * up, or 3.5 s after you can walk on a PC that gets there late. In nine measured starts of the homes world everything
 * stood between 4.1 and 5.6 s, whether you could walk at 1.1 or at 2 s (27 Dec).
 */
export const HOME_VIEW_UNTIL_MS = 5600
export const HOME_VIEW_CAP_MS = 3500

/**
 * When the picture of a home Oasis starts to fade: nothing big missing in the first view (up to the limit
 * above), and the world drawn and the agents near you there (at most HOME_READY_CAP_MS). Never before its normal
 * time (the title is read), never before you can walk, and never past the hard cap: a slow PC does not sit in front of it.
 */
export function introHomeFadeAt(i: { mountedAt: number; sceneAt: number | null; playableAt: number | null; readyAt: number | null; viewAt: number | null }): number {
  const last = i.mountedAt + INTRO_HARD_CAP_MS - HOME_FADE_OUT_MS
  if (i.playableAt === null || i.sceneAt === null) return last
  const first = Math.max(i.playableAt, i.sceneAt + INTRO_VISIBLE_MS - INTRO_FADE_OUT_MS)
  const near = Math.min(i.readyAt ?? Infinity, i.playableAt + HOME_READY_CAP_MS)
  const view = Math.min(i.viewAt ?? Infinity, Math.max(i.mountedAt + HOME_VIEW_UNTIL_MS, i.playableAt + HOME_VIEW_CAP_MS))
  return Math.min(last, Math.max(first, near, view))
}

/** The phase that belongs to a fade that starts at `fadeAt` and lasts `fadeMs`. */
export function phaseOfFade(nowMs: number, fadeAt: number, fadeMs = INTRO_FADE_OUT_MS): IntroPhase {
  if (nowMs >= fadeAt + fadeMs) return 'gone'
  return nowMs >= fadeAt ? 'leaving' : 'showing'
}

/** A fade that starts right now runs from the first frame that shows it: a long frame just then would otherwise swallow a
 * short fade, and the picture would be gone at one stroke. A page that draws nothing (a hidden tab) waits this long. */
export const UNSEEN_FADE_MS = 3000

export function fadeFromFirstFrame(exit: Pick<Animation, 'ready' | 'startTime'>, nowMs: number, begins: (atMs: number) => void): void {
  begins(nowMs + UNSEEN_FADE_MS)
  exit.ready.then(() => { if (typeof exit.startTime === 'number') begins(exit.startTime) }, () => undefined)
}

/** The normal fade starts at the same time on a ready page. A late draw can
 * postpone it once, by at most 2.5 s, and never past the overall hard cap. */
export function introFadeAt(mountedAtMs: number, sceneAtMs: number | null, playableAtMs?: number | null, drawnAtMs: number | null = 0): number {
  const cap = mountedAtMs + INTRO_HARD_CAP_MS
  const fade = playableAtMs !== undefined
    ? playableAtMs ?? cap
    : sceneAtMs === null ? cap : sceneAtMs + INTRO_VISIBLE_MS - INTRO_FADE_OUT_MS
  const release = Math.max(fade, Math.min(drawnAtMs ?? cap, fade + INTRO_SHADER_CAP_MS))
  return Math.min(cap - INTRO_FADE_OUT_MS, release)
}

export function introPhase(nowMs: number, mountedAtMs: number, sceneAtMs: number | null, playableAtMs?: number | null, drawnAtMs?: number | null): IntroPhase {
  return phaseOfFade(nowMs, introFadeAt(mountedAtMs, sceneAtMs, playableAtMs, drawnAtMs))
}

// ── Glyphs ────────────────────────────────────────────────────────────────────────────────────

const GLYPH_W = 5
const GLYPH_H = 7

const GLYPHS: Record<string, string[]> = {
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  D: ['###..', '#..#.', '#...#', '#...#', '#...#', '#..#.', '###..'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
}

export type CellShape = 'square' | 'bars' | 'diamond' | 'dot'

export interface Cell { x: number; y: number }

/** Top-left corners of the lit cells of `text`, one list per character (a space gives an empty list). */
export function textCells(text: string, originX: number, originY: number, cell: number): Cell[][] {
  return Array.from(text).map((ch, index) => {
    const rows = GLYPHS[ch]
    if (!rows) return []
    const out: Cell[] = []
    const left = originX + index * (GLYPH_W + 1) * cell
    for (let r = 0; r < GLYPH_H; r++) {
      for (let c = 0; c < GLYPH_W; c++) {
        if (rows[r][c] === '#') out.push({ x: left + c * cell, y: originY + r * cell })
      }
    }
    return out
  })
}

export function textWidth(text: string, cell: number): number {
  const n = Array.from(text).length
  return n === 0 ? 0 : (n * (GLYPH_W + 1) - 1) * cell
}

export function textHeight(cell: number): number {
  return GLYPH_H * cell
}

const r2 = (n: number) => Math.round(n * 100) / 100

/** One SVG path for a list of cells. `fill` is the share of the cell the mark covers along each axis. */
export function cellsPath(cells: Cell[], cell: number, shape: CellShape, fill = 0.82): string {
  const s = cell * fill
  const pad = (cell - s) / 2
  let d = ''
  for (const { x, y } of cells) {
    const px = r2(x + pad)
    const py = r2(y + pad)
    if (shape === 'square') {
      d += `M${px} ${py}h${r2(s)}v${r2(s)}h${r2(-s)}z`
    } else if (shape === 'bars') {
      // Three thin bars with gaps as tall as the bars: a cell is 3/5 lit.
      const bar = s / 5
      for (let i = 0; i < 3; i++) d += `M${px} ${r2(py + i * 2 * bar)}h${r2(s)}v${r2(bar)}h${r2(-s)}z`
    } else if (shape === 'diamond') {
      const h = s / 2
      d += `M${r2(px + h)} ${py}l${r2(h)} ${r2(h)}l${r2(-h)} ${r2(h)}l${r2(-h)} ${r2(-h)}z`
    } else {
      const rad = r2(s / 2)
      d += `M${px} ${r2(py + s / 2)}a${rad} ${rad} 0 1 0 ${r2(s)} 0a${rad} ${rad} 0 1 0 ${r2(-s)} 0z`
    }
  }
  return d
}

// ── Layout (SVG user units; the SVG scales to fit any screen) ─────────────────────────────────

export const INTRO_VIEW = { width: 1600, height: 900 }
export const TITLE_CELL = 36
export const SUBTITLE_CELL = 10
const TITLE_GAP = 58

export interface IntroLayout {
  titleX: number
  titleY: number
  titleW: number
  titleH: number
  subtitleX: number
  subtitleY: number
  subtitleW: number
  subtitleH: number
  centerX: number
  centerY: number
}

export function introLayout(): IntroLayout {
  const titleW = textWidth(INTRO_TITLE, TITLE_CELL)
  const titleH = textHeight(TITLE_CELL)
  const subtitleW = textWidth(INTRO_SUBTITLE, SUBTITLE_CELL)
  const subtitleH = textHeight(SUBTITLE_CELL)
  const blockH = titleH + TITLE_GAP + subtitleH
  const titleY = Math.round((INTRO_VIEW.height - blockH) / 2) - 20
  return {
    titleX: Math.round((INTRO_VIEW.width - titleW) / 2),
    titleY,
    titleW,
    titleH,
    subtitleX: Math.round((INTRO_VIEW.width - subtitleW) / 2),
    subtitleY: titleY + titleH + TITLE_GAP,
    subtitleW,
    subtitleH,
    centerX: INTRO_VIEW.width / 2,
    centerY: titleY + blockH / 2,
  }
}

// ── ASCII ─────────────────────────────────────────────────────────────────────────────────────

/** Characters per lit cell of the 5x7 font: 4 across, 3 down (a monospace character is a bit under twice as tall as wide). */
export const ASCII_CELL = { cols: 4, rows: 3 }
const ASCII_DENSE = '@#%&8$B0MW'
const ASCII_SPARSE = ".:'`-~^,"
/** Share of the halo positions (unlit, next to a lit cell) that get a character. */
const ASCII_HALO = 0.32

/** A fixed hash of a position, 0..1: the same picture on every run. */
function grain(r: number, c: number, salt: number): number {
  let h = (r * 73856093) ^ (c * 19349663) ^ (salt * 83492791)
  h = (h ^ (h >>> 13)) * 1274126177
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/**
 * The title as rows of characters: `core` has the letters (every lit cell a dense block), `halo` a sparse scatter in the
 * unlit cells that touch a letter. Both have the same rows and width, spaces elsewhere, so they can be drawn on top of
 * each other in two colours.
 */
export function asciiTitle(text: string): { core: string[]; halo: string[]; cols: number } {
  const chars = Array.from(text)
  const cellCols = chars.length * (GLYPH_W + 1) - 1
  const lit = (r: number, c: number): boolean => {
    if (r < 0 || r >= GLYPH_H || c < 0 || c >= cellCols) return false
    const g = Math.floor(c / (GLYPH_W + 1))
    const gc = c % (GLYPH_W + 1)
    if (gc >= GLYPH_W) return false
    return GLYPHS[chars[g]]?.[r]?.[gc] === '#'
  }
  const cols = cellCols * ASCII_CELL.cols
  const core: string[] = []
  const halo: string[] = []
  for (let r = 0; r < GLYPH_H; r++) {
    for (let sub = 0; sub < ASCII_CELL.rows; sub++) {
      let a = ''
      let b = ''
      for (let c = 0; c < cellCols; c++) {
        const on = lit(r, c)
        const near = !on && (lit(r - 1, c) || lit(r + 1, c) || lit(r, c - 1) || lit(r, c + 1))
        for (let k = 0; k < ASCII_CELL.cols; k++) {
          const R = r * ASCII_CELL.rows + sub
          const C = c * ASCII_CELL.cols + k
          if (on) {
            a += ASCII_DENSE[Math.floor(grain(R, C, 1) * ASCII_DENSE.length)]
            b += ' '
          } else {
            a += ' '
            b += near && grain(R, C, 2) < ASCII_HALO ? ASCII_SPARSE[Math.floor(grain(R, C, 3) * ASCII_SPARSE.length)] : ' '
          }
        }
      }
      core.push(a)
      halo.push(b)
    }
  }
  return { core, halo, cols }
}
