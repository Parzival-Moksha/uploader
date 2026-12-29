'use client'

// The intro holds its picture while the world first draws, fades the backdrop under the title,
// then leaves the page. It never takes a click or a key (pointer-events: none, no focus), and
// it holds no timers once it has left. Data, layout and timing live in intro-overlay.ts.

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ASCII_CELL,
  INTRO_CHANGED_EVENT,
  INTRO_EMBLEM_DRAWN_WIDTH,
  INTRO_EMBLEM_SIZE,
  INTRO_FADE_IN_MS,
  HOME_FADE_OUT_MS,
  INTRO_FADE_OUT_MS,
  INTRO_PREVIEW_EVENT,
  INTRO_SUBTITLE,
  INTRO_TITLE,
  INTRO_VIEW,
  SUBTITLE_CELL,
  TITLE_CELL,
  asciiTitle,
  createEmblemLoader,
  cellsPath,
  emblemRenderMode,
  introLayout,
  introFadeAt,
  introHomeFadeAt,
  phaseOfFade,
  fadeFromFirstFrame,
  isIntroChoice,
  readIntroChoice,
  rememberEmblemUrl,
  selectEmblemUrl,
  textCells,
  type CellShape,
  type EmblemStatus,
  type IntroChoice,
  type IntroPhase,
  type IntroVariantId,
  BOOT_MS,
  introEtaSeconds,
  introWorldOnScreenAt,
} from './intro-overlay'
import { watchIntroDraw } from '../../../lib/travel-ready'
import { isProbablyMobileDevice } from '../../../lib/mobile-controls'
import { isHostedBuild } from '../../../lib/hosted-build'
import { isWorldWalkable } from '../../../lib/world-walkable'
import { bodyTurns } from '../../../lib/village/body-turns'
import { ViewComplete } from '../../../lib/forge/opening-view'

const L = introLayout()

interface VariantLook {
  titleShape: CellShape
  titleFill: number
  subtitleShape: CellShape
}

const LOOKS: Record<IntroVariantId, VariantLook> = {
  pixels: { titleShape: 'square', titleFill: 0.84, subtitleShape: 'square' },
  ascii: { titleShape: 'square', titleFill: 0.84, subtitleShape: 'square' },
  emblem: { titleShape: 'square', titleFill: 0.84, subtitleShape: 'square' },
}

function usePaths(variant: IntroVariantId) {
  return useMemo(() => {
    const look = LOOKS[variant]
    const title = textCells(INTRO_TITLE, L.titleX, L.titleY, TITLE_CELL)
      .map(cells => cellsPath(cells, TITLE_CELL, look.titleShape, look.titleFill))
    const subtitle = cellsPath(
      textCells(INTRO_SUBTITLE, L.subtitleX, L.subtitleY, SUBTITLE_CELL).flat(),
      SUBTITLE_CELL,
      look.subtitleShape,
      look.subtitleShape === 'diamond' ? 1 : 0.86,
    )
    return { title, subtitle }
  }, [variant])
}

/** The five title glyphs, each arriving a beat after the one before. */
function Title({ paths, ...rest }: { paths: string[] } & React.SVGProps<SVGPathElement>) {
  return (
    <>
      {paths.map((d, i) => (
        <path key={i} d={d} className="oasis-intro-glyph" style={{ animationDelay: `${90 + i * 70}ms` }} {...rest} />
      ))}
    </>
  )
}

/** Sunrise's striped sun (the owner, 19 Nov: keep its sun, in Pixels), rising behind the title to the horizon line. */
function Sun() {
  const cx = L.centerX
  const horizon = L.titleY + L.titleH + 29
  const radius = 330
  // Bands of the sun: thick at the top, thinner and wider apart towards the horizon.
  const bands: Array<{ y: number; h: number }> = []
  let y = horizon - radius
  let i = 0
  while (y < horizon) {
    const t = (y - (horizon - radius)) / radius
    const h = Math.max(5, 34 * (1 - t * 0.85))
    bands.push({ y, h: Math.min(h, horizon - y) })
    y += h + 6 + t * 16
    i += 1
    if (i > 40) break
  }
  return (
    <>
      <defs>
        <clipPath id="oasisIntroSun"><circle cx={cx} cy={horizon} r={radius} /></clipPath>
        <linearGradient id="oasisIntroSunFill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#ffe36b" stopOpacity="0.5" />
          <stop offset="1" stopColor="#ff4fb8" stopOpacity="0.42" />
        </linearGradient>
        <linearGradient id="oasisIntroHorizon" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#7de3ff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#7de3ff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#7de3ff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g clipPath="url(#oasisIntroSun)" className="oasis-intro-rise">
        {bands.map((band, k) => (
          <rect key={k} x={cx - radius} y={band.y} width={radius * 2} height={band.h} fill="url(#oasisIntroSunFill)" />
        ))}
      </g>
      <rect className="oasis-intro-late" x={L.titleX - 120} y={horizon - 1.5} width={L.titleW + 240} height={3} fill="url(#oasisIntroHorizon)" />
    </>
  )
}

function Subtitle({ d }: { d: string }) {
  return (
    <>
      <path className="oasis-intro-late" d={d} fill="rgba(4,10,24,0.4)" transform="translate(2 2)" />
      <path className="oasis-intro-late" d={d} fill="rgba(125,227,255,0.92)" />
    </>
  )
}

function Pixels({ title, subtitle }: { title: string[]; subtitle: string }) {
  return (
    <>
      <Sun />
      <g transform="translate(4 4)"><Title paths={title} fill="rgba(4,10,24,0.38)" /></g>
      <Title paths={title} fill="rgba(255,255,255,0.72)" />
      <Subtitle d={subtitle} />
    </>
  )
}

const ASCII_FONT = "Consolas, 'Cascadia Mono', Menlo, 'DejaVu Sans Mono', 'Courier New', monospace"

/** The title in dense characters (intro-overlay.ts, asciiTitle), each row stretched to the title's width so the letters line up whatever the monospace font. */
function Ascii({ subtitle }: { subtitle: string }) {
  const art = useMemo(() => asciiTitle(INTRO_TITLE), [])
  const rowH = TITLE_CELL / ASCII_CELL.rows
  const rows = (lines: string[], fill: string, dx = 0, dy = 0) => lines.map((line, i) => (
    <text
      key={i}
      className="oasis-intro-row"
      style={{ animationDelay: `${60 + i * 32}ms` }}
      x={L.titleX + dx}
      y={L.titleY + (i + 1) * rowH - rowH * 0.18 + dy}
      textLength={L.titleW}
      lengthAdjust="spacingAndGlyphs"
      xmlSpace="preserve"
      fill={fill}
    >
      {line}
    </text>
  ))
  const cursorX = L.subtitleX + L.subtitleW + SUBTITLE_CELL * 1.4
  return (
    <>
      <g fontFamily={ASCII_FONT} fontSize={rowH * 1.34} fontWeight={700}>
        {rows(art.halo, 'rgba(125,227,255,0.42)')}
        {rows(art.core, 'rgba(4,10,24,0.42)', 3, 3)}
        {rows(art.core, 'rgba(232,255,248,0.9)')}
      </g>
      <Subtitle d={subtitle} />
      <rect className="oasis-intro-cursor" x={cursorX} y={L.subtitleY} width={SUBTITLE_CELL * 3} height={L.subtitleH} fill="rgba(125,227,255,0.85)" />
    </>
  )
}

// The emblem picture is loaded once per URL and kept: no high fetchPriority so it never competes with critical
// world-boot requests, and while it decodes we stay on the backdrop (zero Pixels flash; Pixels only on real failure).
type EmblemLoader = ReturnType<typeof createEmblemLoader>
const emblemLoaders = new Map<string, EmblemLoader>()

function currentEmblemUrl(): string {
  if (typeof window === 'undefined') return selectEmblemUrl()
  return selectEmblemUrl(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1)
}

function loadEmblemImage(url: string): Promise<unknown> {
  const img = new Image()
  img.decoding = 'async'
  img.src = url
  if (typeof img.decode === 'function') {
    return img.decode().catch(() => new Promise<void>((resolve, reject) => {
      if (img.complete && img.naturalWidth > 0) resolve()
      else reject(new Error('emblem decode failed'))
    }))
  }
  return new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error('emblem load failed'))
  })
}

function getEmblemLoader(url: string): EmblemLoader {
  let loader = emblemLoaders.get(url)
  if (!loader) {
    loader = createEmblemLoader(() => loadEmblemImage(url))
    emblemLoaders.set(url, loader)
  }
  return loader
}

export function preloadEmblem(url = currentEmblemUrl()): void {
  if (typeof window === 'undefined') return
  rememberEmblemUrl(url)
  getEmblemLoader(url).start()
}

export function resetEmblemLoadersForTests(): void {
  emblemLoaders.clear()
}

/**
 * The generated picture, centred where the title stands; it settles in from slightly larger, a flash on the runes.
 * While it downloads/decodes, render nothing so Pixels never flashes; fall back to Pixels only if the picture fails.
 */
function Emblem({ title, subtitle }: { title: string[]; subtitle: string }) {
  const width = INTRO_EMBLEM_DRAWN_WIDTH
  const height = Math.round(width * INTRO_EMBLEM_SIZE.height / INTRO_EMBLEM_SIZE.width)
  // Settled once per showing: a window resized meanwhile does not swap the file and blank the picture.
  const [url] = useState(currentEmblemUrl)
  const [status, setStatus] = useState<EmblemStatus>(() => getEmblemLoader(url).status())
  useEffect(() => {
    const loader = getEmblemLoader(url)
    preloadEmblem(url)
    setStatus(loader.status())
    return loader.onSettled(() => setStatus(loader.status()))
  }, [url])
  const mode = emblemRenderMode(status)
  if (mode === 'pixels') return <Pixels title={title} subtitle={subtitle} />
  if (mode !== 'emblem') return null
  return (
    <image
      className="oasis-intro-emblem"
      href={url}
      x={(INTRO_VIEW.width - width) / 2}
      y={Math.round((INTRO_VIEW.height - height) / 2) - 10}
      width={width}
      height={height}
      preserveAspectRatio="xMidYMid meet"
    />
  )
}

/** The drawing alone, for the overlay and for the picker's thumbnails. */
export function IntroArt({ variant }: { variant: IntroVariantId }) {
  const paths = usePaths(variant)
  return (
    <svg
      viewBox={`0 0 ${INTRO_VIEW.width} ${INTRO_VIEW.height}`}
      preserveAspectRatio="xMidYMid meet"
      width="100%"
      height="100%"
      aria-hidden
      data-variant={variant}
    >
      {variant === 'pixels' && <Pixels {...paths} />}
      {variant === 'ascii' && <Ascii subtitle={paths.subtitle} />}
      {variant === 'emblem' && <Emblem {...paths} />}
    </svg>
  )
}

const INTRO_CSS = `
.oasis-intro {
  position: fixed; inset: 0; z-index: var(--z-splash);
  pointer-events: none; user-select: none;
  opacity: 1;
  transition: opacity ${INTRO_FADE_OUT_MS}ms ease-in;
}
/* While the first question is open, QuestTracker makes this drawing shorter, so the runes move up and clear of it. */
.oasis-intro > svg { display: block; animation: oasisIntroIn ${INTRO_FADE_IN_MS}ms ease-out; transition: height 420ms cubic-bezier(0.2, 0.85, 0.25, 1); }
.oasis-intro[data-cover]::before {
  content: ""; position: absolute; inset: 0; z-index: -1;
  background: radial-gradient(ellipse at 50% 55%, #172f42, #070e1b 72%);
  transition: opacity 240ms ease-out;
}
.oasis-intro[data-cover="ready"]::before { opacity: 0; }
.oasis-intro[data-phase="leaving"] { opacity: 0; }
.oasis-intro-eta {
  position: absolute; left: 0; right: 0; bottom: 9vh; text-align: center;
  padding: 0 16px;
  font: 600 15px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: 0.08em;
  color: rgba(226, 232, 240, 0.78); text-shadow: 0 1px 6px rgba(0, 0, 0, 0.6);
}
@media (max-width: 700px) {
  .oasis-intro-eta { bottom: max(22vh, 178px); font-size: 13.5px; }
}
@media (max-height: 500px) and (orientation: landscape) {
  .oasis-intro-eta { bottom: 118px; font-size: 13px; }
}
@keyframes oasisIntroIn { from { opacity: 0; } to { opacity: 1; } }
.oasis-intro-glyph { animation: oasisIntroGlyph 520ms cubic-bezier(0.2, 0.9, 0.25, 1.15) both; }
@keyframes oasisIntroGlyph { from { opacity: 0; transform: translateY(26px); } to { opacity: 1; transform: none; } }
.oasis-intro-late { animation: oasisIntroLate 600ms ease-out 480ms both; }
@keyframes oasisIntroLate { from { opacity: 0; } to { opacity: 1; } }
.oasis-intro-row { animation: oasisIntroRow 380ms steps(4, end) both; }
@keyframes oasisIntroRow { from { opacity: 0; transform: translateX(-14px); } to { opacity: 1; transform: none; } }
.oasis-intro-cursor { animation: oasisIntroCursor 1060ms steps(1, end) 700ms infinite both; }
@keyframes oasisIntroCursor { 0% { opacity: 1; } 50% { opacity: 0; } }
.oasis-intro-emblem { transform-box: fill-box; transform-origin: center; animation: oasisIntroEmblem 900ms cubic-bezier(0.2, 0.85, 0.25, 1) both; }
@keyframes oasisIntroEmblem { 0% { opacity: 0; transform: scale(1.08); filter: brightness(2.2); } 60% { opacity: 1; filter: brightness(1.25); } 100% { opacity: 1; transform: none; filter: none; } }
.oasis-intro-rise { animation: oasisIntroRise 900ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
@keyframes oasisIntroRise { from { opacity: 0; transform: translateY(60px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .oasis-intro > svg { transition: none; }
  .oasis-intro-glyph, .oasis-intro-late, .oasis-intro-row, .oasis-intro-cursor, .oasis-intro-rise, .oasis-intro-emblem { animation: none; }
}
`

/** At home: something that moves while the world opens. The dots breathe on the browser's own thread, also while a model is read. */
function Opening() {
  const dots = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const running = [...(dots.current?.children ?? [])].map((dot, i) => dot.animate?.(
      [{ opacity: 0.15 }, { opacity: 1 }, { opacity: 0.15 }], { duration: 1200, delay: i * 200, iterations: Infinity, easing: 'ease-in-out', fill: 'backwards' }))
    return () => running.forEach(a => a?.cancel())
  }, [])
  return <div className="oasis-intro-eta">Opening the world <span ref={dots}>{['·', '·', '·'].map((dot, i) => <span key={i} style={{ willChange: 'opacity' }}>{dot}</span>)}</span></div>
}

interface Run { key: number; variant: IntroVariantId; phase: IntroPhase; preview?: boolean; drawn?: boolean }

/** The deployed Oasis (a stranger's first load): the intro ends at the walkable world. */
const HOSTED = isHostedBuild()

function canvasOnScreen(): boolean {
  return typeof document !== 'undefined' && document.querySelector('canvas') !== null
}

export function IntroOverlay() {
  const [run, setRun] = useState<Run | null>(null)
  const nextKeyRef = useRef(1)
  const rootRef = useRef<HTMLDivElement>(null)
  // "About N s" on the deployed Oasis (introEtaSeconds; Anorak, 4 Dec): what has arrived, from the browser's own timing.
  const [eta, setEta] = useState<number | null>(null)

  // The first run, on page load, with the saved choice.
  useEffect(() => {
    const choice = readIntroChoice()
    if (choice === 'emblem') preloadEmblem()
    if (choice !== 'off') setRun({ key: nextKeyRef.current++, variant: choice, phase: 'showing' })
  }, [])

  // The picker in Settings plays a variant again without reloading the page.
  useEffect(() => {
    const onPreview = (event: Event) => {
      const choice = (event as CustomEvent<{ choice?: IntroChoice }>).detail?.choice
      if (!isIntroChoice(choice)) return
      if (choice === 'emblem') preloadEmblem()
      setRun(choice === 'off' ? null : { key: nextKeyRef.current++, variant: choice, phase: 'showing', preview: true })
    }
    const onChanged = (event: Event) => {
      if ((event as CustomEvent<{ choice?: IntroChoice }>).detail?.choice === 'off') setRun(null)
    }
    window.addEventListener(INTRO_PREVIEW_EVENT, onPreview)
    window.addEventListener(INTRO_CHANGED_EVENT, onChanged)
    return () => {
      window.removeEventListener(INTRO_PREVIEW_EVENT, onPreview)
      window.removeEventListener(INTRO_CHANGED_EVENT, onChanged)
    }
  }, [])

  // The draw check runs alongside the normal local or hosted countdown.
  const runKey = run?.key ?? 0
  const preview = run?.preview
  useEffect(() => {
    if (!runKey) return
    const mountedAt = performance.now()
    let sceneAt: number | null = canvasOnScreen() ? mountedAt : null
    const hosted = HOSTED && !preview
    let walkableAt: number | null = null, skyAt: number | null = null, settledAt: number | null = null
    let playableAt: number | null = null
    const home = !HOSTED && !preview
    const fadeMs = home ? HOME_FADE_OUT_MS : INTRO_FADE_OUT_MS
    let drawnAt: number | null = hosted || home ? null : 0
    /** At home: the world is drawn and the agents near you have their bodies. */
    let readyAt: number | null = null
    /** At home: nothing big is missing in the first view any more. */
    let viewAt: number | null = null
    const view = new ViewComplete()
    let stop: (() => void) | undefined
    let stopBodies: (() => void) | undefined
    let lookFrame = 0
    const fadeAt = () => home
      ? introHomeFadeAt({ mountedAt, sceneAt, playableAt: walkableAt, readyAt, viewAt })
      : introFadeAt(mountedAt, sceneAt, hosted ? playableAt : undefined, drawnAt)
    const el = rootRef.current
    let exit: Animation | undefined
    let deadline = Infinity
    let begun = false
    const check = () => {
      const now = performance.now()
      if (hosted) playableAt ??= introWorldOnScreenAt({ nowMs: now, walkableAt, skyAt, settledAt })
      const at = fadeAt()
      // The fade is planned ahead, so that a long draw cannot hold it up. One that has begun is never taken back.
      if (at !== deadline && !(home && (begun || now >= deadline))) {
        deadline = at
        exit?.cancel()
        exit = el?.animate?.([{ opacity: 1 }, { opacity: 0 }], {
          duration: fadeMs, easing: 'ease-in', fill: 'forwards',
        })
        begun = home && at <= now
        if (exit && begun) fadeFromFirstFrame(exit, now, from => { deadline = from })
        else if (exit) exit.startTime = at
      }
      if (now >= deadline && el?.dataset.phase === 'showing') el.dataset.phase = 'leaving'
    }
    check()
    const onPlayable = () => {
      if (walkableAt !== null) return
      walkableAt = performance.now()
      const lift = () => setRun(current => current?.key === runKey ? { ...current, drawn: true } : current)
      const nearIn = () => {
        if (drawnAt === null || readyAt !== null || bodyTurns.nearLeft() > 0) return
        readyAt = performance.now()
        lift()
        check()
      }
      if (home) {
        stopBodies = bodyTurns.subscribe(nearIn)
        const look = () => {
          if (!view.look()) { lookFrame = requestAnimationFrame(look); return }
          viewAt = performance.now()
          check()
        }
        look()
      }
      stop = watchIntroDraw(at => {
        drawnAt = at
        if (home) { nearIn(); return }
        lift()
        check()
      })
      check()
    }
    const onSky = () => { if (skyAt === null) skyAt = performance.now(); check() }
    const onSettled = () => { if (settledAt === null) settledAt = performance.now(); check() }
    if (!preview) window.addEventListener('oasis:world-playable', onPlayable)
    if (home && isWorldWalkable()) onPlayable() // started again after the world was there
    if (hosted) {
      window.addEventListener('oasis:sky-preview', onSky)
      window.addEventListener('oasis:camera-settled', onSettled)
    }
    let ticks = 0
    const bootMs = isProbablyMobileDevice() ? BOOT_MS.phone : BOOT_MS.laptop
    const timer = window.setInterval(() => {
      const now = performance.now()
      if (sceneAt === null && canvasOnScreen()) sceneAt = now
      check()
      if (hosted && playableAt === null && ticks++ % 5 === 0) {
        let received = 0
        for (const entry of performance.getEntriesByType('navigation').concat(performance.getEntriesByType('resource'))) {
          received += (entry as PerformanceResourceTiming).transferSize || 0
        }
        setEta(previous => introEtaSeconds({ elapsedMs: now, receivedBytes: received, bootMs, previous }))
      }
      const phase = phaseOfFade(now, home ? deadline : fadeAt(), fadeMs)
      if (phase === 'gone') {
        window.clearInterval(timer)
        setRun(current => (current && current.key === runKey ? null : current))
      } else {
        setRun(current => (current && current.key === runKey && current.phase !== phase ? { ...current, phase } : current))
      }
    }, 100)
    return () => {
      window.clearInterval(timer)
      stop?.()
      stopBodies?.()
      cancelAnimationFrame(lookFrame)
      exit?.cancel()
      window.removeEventListener('oasis:world-playable', onPlayable)
      window.removeEventListener('oasis:sky-preview', onSky)
      window.removeEventListener('oasis:camera-settled', onSettled)
    }
  }, [runKey, preview])

  if (!run) return null
  return (
    <div
      ref={rootRef} className="oasis-intro" key={run.key} aria-hidden
      data-cover={run.preview ? undefined : run.drawn ? 'ready' : 'waiting'}
      data-phase={run.phase} data-variant={run.variant}
      style={HOSTED || run.preview ? undefined : { transitionDuration: `${HOME_FADE_OUT_MS}ms` }}
    >
      <style dangerouslySetInnerHTML={{ __html: INTRO_CSS }} />
      <IntroArt variant={run.variant} />
      {!HOSTED && !run.preview && <Opening />}
      {HOSTED && !run.preview && eta !== null && <div className="oasis-intro-eta">Opening the world · about {eta} s</div>}
    </div>
  )
}
