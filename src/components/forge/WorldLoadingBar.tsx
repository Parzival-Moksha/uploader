'use client'

// The loading bar: 200 px at the bottom centre, and under it what is loading and what took long (the owner, 2026-11-24:
// "it'd be cool if it was like a 200px wide bar on the bottom center instead. and if it gave max info on whats being
// loaded. in megabytes or in type of asset or stuff, im just curious to see what takes so long at load time").
// The detail and the phase come from Perf's load-tracker.ts (agreed shape: getLoadSnapshot / subscribeLoad); the 3D
// loaders' count (world-load-progress.ts) still says a world is loading. When a load ends,
// a one-line summary with the slowest files stays a few seconds, then the bar leaves the page.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useKitStyle } from '@/components/ui-kit'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'
import { getWorldLoadState, subscribeWorldLoad, type WorldLoadState } from '../../lib/world-load-progress'
import { getLoadSnapshot, subscribeLoad, type LoadItem, type LoadKind, type LoadSnapshot } from '../../lib/load-tracker'
import { formatMb, slowest } from '../../lib/load-insight'

const KIND_LABEL: Record<LoadKind, string> = {
  world: 'world', model: 'model', texture: 'texture', sky: 'sky', avatar: 'avatar', animation: 'animation',
  audio: 'sound', ui: 'menu art', code: 'code', data: 'data', other: 'file',
}
const KIND_COLOUR_DARK: Record<LoadKind, string> = {
  world: '#fde68a', model: '#a78bfa', texture: '#7dd3fc', sky: '#f9a8d4', avatar: '#86efac', animation: '#fdba74',
  audio: '#c4b5fd', ui: '#e9cf8f', code: '#94a3b8', data: '#cbd5e1', other: '#cbd5e1',
}
const KIND_COLOUR_PARCHMENT: Record<LoadKind, string> = {
  world: '#854d0e', model: '#5b21b6', texture: '#0369a1', sky: '#9d174d', avatar: '#166534', animation: '#9a3412',
  audio: '#4c1d95', ui: '#6b3a08', code: '#334155', data: '#475569', other: '#475569',
}
const PHASE_LABEL = { page: 'the Oasis itself', world: 'the world', assets: 'models and textures', warming: 'warming up the scene', ready: 'ready' } as const
/** How long the summary stays after a load. */
const SUMMARY_MS = 5000

interface LoadingBarTheme {
  textShadow: string
  trackStyle: React.CSSProperties
  fillStyle: React.CSSProperties
  pctStyle: React.CSSProperties
  cardStyle: React.CSSProperties
  primaryText: string
  secondaryText: string
  mutedText: string
  dotText: string
  kindColours: Record<LoadKind, string>
}

const LOADING_BAR_THEME: Record<MenuStyleId, LoadingBarTheme> = {
  glass: {
    textShadow: '0 1px 2px rgba(0,0,0,0.9)',
    trackStyle: {
      borderRadius: 9999,
      border: '1px solid rgba(143,211,255,0.35)',
      background: 'rgba(18,28,40,0.58)',
      backdropFilter: 'blur(6px)',
    },
    fillStyle: {
      borderRadius: 9999,
      background: 'linear-gradient(90deg, rgba(34,211,238,0.88) 0%, rgba(167,139,250,0.95) 50%, rgba(244,114,182,0.9) 100%)',
      boxShadow: '0 0 8px rgba(167,139,250,0.7), 0 0 16px rgba(34,211,238,0.45)',
    },
    pctStyle: { color: '#d7f3ff' },
    cardStyle: {
      borderRadius: 10,
      border: '1px solid rgba(143,211,255,0.38)',
      background: 'rgba(18,28,40,0.52)',
      boxShadow: '0 12px 32px rgba(0,0,0,0.42), inset 0 1px 0 rgba(255,255,255,0.2)',
      backdropFilter: 'blur(8px)',
    },
    primaryText: 'rgba(244,251,255,0.92)',
    secondaryText: 'rgba(215,243,255,0.76)',
    mutedText: 'rgba(215,243,255,0.54)',
    dotText: 'rgba(215,243,255,0.38)',
    kindColours: KIND_COLOUR_DARK,
  },
  forged: {
    textShadow: '0 1px 2px rgba(0,0,0,0.9)',
    trackStyle: {
      borderRadius: 3,
      border: '1px solid rgba(201,162,86,0.6)',
      background: '#0b0907',
      boxShadow: 'inset 0 1px 3px #000',
    },
    fillStyle: {
      borderRadius: 2,
      background: 'linear-gradient(90deg, #9a6a24 0%, #f5c96a 100%)',
      boxShadow: '0 0 8px rgba(245,201,106,0.55)',
    },
    pctStyle: { color: '#f1dca8' },
    cardStyle: {
      borderRadius: 5,
      border: '1px solid rgba(201,162,86,0.55)',
      background: 'linear-gradient(180deg, rgba(38,31,21,0.92) 0%, rgba(16,13,10,0.95) 100%)',
      boxShadow: 'inset 0 1px 0 rgba(255,225,160,0.16), 0 8px 24px rgba(0,0,0,0.55)',
    },
    primaryText: '#f6f1e6',
    secondaryText: '#e9cf8f',
    mutedText: 'rgba(233,207,143,0.66)',
    dotText: 'rgba(201,162,86,0.5)',
    kindColours: KIND_COLOUR_DARK,
  },
  parchment: {
    textShadow: 'none',
    trackStyle: {
      borderRadius: 2,
      border: '1px solid #6e4a22',
      background: '#c8b083',
      boxShadow: 'inset 0 1px 2px rgba(60,35,10,0.55)',
    },
    fillStyle: {
      borderRadius: 1,
      background: 'linear-gradient(90deg, #7b1d14 0%, #b53524 100%)',
    },
    pctStyle: {
      color: '#3f270c',
      background: 'rgba(243,228,194,0.92)',
      border: '1px solid #6e4a22',
      borderRadius: 3,
      textAlign: 'center',
      lineHeight: '14px',
    },
    cardStyle: {
      borderRadius: 4,
      border: '1px solid #6e4a22',
      background: 'linear-gradient(180deg, rgba(243,228,194,0.95) 0%, rgba(216,188,134,0.96) 100%)',
      boxShadow: 'inset 0 1px 0 rgba(255,248,224,0.85), 0 8px 20px rgba(60,35,10,0.4)',
    },
    primaryText: '#34230f',
    secondaryText: '#5d3a10',
    mutedText: '#6b4a1e',
    dotText: 'rgba(107,74,30,0.55)',
    kindColours: KIND_COLOUR_PARCHMENT,
  },
  terminal: {
    textShadow: '0 0 8px rgba(74,222,128,0.25)',
    trackStyle: {
      borderRadius: 0,
      border: '1px solid #22c55e',
      background: '#030805',
      boxShadow: 'inset 0 1px 2px #000',
    },
    fillStyle: {
      borderRadius: 0,
      background: 'repeating-linear-gradient(90deg, #22c55e 0 8px, #050b07 8px 10px)',
      boxShadow: '0 0 8px rgba(34,197,94,0.45)',
    },
    pctStyle: { color: '#4ade80' },
    cardStyle: {
      borderRadius: 0,
      border: '1px solid #22c55e',
      background: 'rgba(5,11,7,0.96)',
      boxShadow: 'inset 0 0 0 1px rgba(34,197,94,0.22), 0 10px 24px rgba(0,0,0,0.72)',
    },
    primaryText: '#dcfce7',
    secondaryText: '#fbbf24',
    mutedText: '#86efac',
    dotText: 'rgba(34,197,94,0.6)',
    kindColours: KIND_COLOUR_DARK,
  },
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`

function Kind({ kind, colours }: { kind: LoadKind; colours: Record<LoadKind, string> }) {
  return <span style={{ color: colours[kind] }}>{KIND_LABEL[kind]}</span>
}

function SlowList({ items, theme }: { items: LoadItem[]; theme: LoadingBarTheme }) {
  if (!items.length) return null
  return (
    <div className="mt-0.5 flex flex-col items-center gap-[2px] text-[11px] leading-tight" style={{ color: theme.mutedText }} data-load-slowest="">
      {items.map(item => (
        <div key={item.id} className="flex max-w-[480px] gap-1.5 whitespace-nowrap">
          <span className="tabular-nums" style={{ color: theme.secondaryText }}>{seconds(item.endMs! - item.startMs)}</span>
          <Kind kind={item.kind} colours={theme.kindColours} />
          <span className="truncate">{item.name}</span>
          {item.bytes ? <span className="tabular-nums" style={{ color: theme.mutedText }}>{formatMb(item.bytes)}</span> : null}
        </div>
      ))}
    </div>
  )
}

export function WorldLoadingBar() {
  const kit = useKitStyle()
  const theme = LOADING_BAR_THEME[kit]
  const [state, setState] = useState<WorldLoadState>(() => getWorldLoadState())
  useEffect(() => subscribeWorldLoad(setState), [])
  const snap = useSyncExternalStore(subscribeLoad, getLoadSnapshot, getLoadSnapshot)

  // After a load: the summary stays a few seconds.
  const [summary, setSummary] = useState<LoadSnapshot | null>(null)
  const wasLoading = useRef(false)
  // A world loading, or the tracker's load still going (it also sees the page itself and the scene warm-up).
  const loading = state.isLoading || state.progress < 1 || (snap.active && snap.phase !== 'ready')
  useEffect(() => {
    if (loading) { wasLoading.current = true; setSummary(null); return }
    if (!wasLoading.current) return
    wasLoading.current = false
    setSummary(getLoadSnapshot())
    const timer = window.setTimeout(() => setSummary(null), SUMMARY_MS)
    return () => window.clearTimeout(timer)
  }, [loading])

  if (!loading && !summary) return null

  const shown = summary ?? snap
  // Files done of the files known so far (more are found as the world unpacks: held under 97% until it is done); while
  // the scene warms up, its objects ready of waiting.
  const pct = !loading ? 1
    : shown.phase === 'warming' && shown.warm && shown.warm.total > 0 ? Math.min(0.99, shown.warm.done / shown.warm.total)
    : Math.max(0, Math.min(0.97, shown.itemsDone / Math.max(1, shown.itemsTotal)))
  const now = typeof performance !== 'undefined' ? performance.now() : 0
  const lastEnd = shown.done.reduce((m, i) => Math.max(m, i.endMs ?? 0), shown.startedMs)
  const elapsed = (summary ? lastEnd : now) - shown.startedMs
  const current = summary ? null : shown.inFlight[0] ?? null
  const top = slowest(shown, 3)

  return (
    <div
      data-world-loading-bar=""
      data-kit-style={kit}
      data-world-loading-progress={pct.toFixed(3)}
      data-world-loading-legacy={state.total > 0 ? `${state.loaded}/${state.total}` : ''}
      data-world-loading-done={summary ? '1' : '0'}
      className="fixed bottom-[120px] max-[700px]:bottom-[84px] left-1/2 z-[calc(var(--z-notice)_+_5)] flex -translate-x-1/2 flex-col items-center font-mono pointer-events-none select-none transition-opacity duration-700"
      style={{ textShadow: theme.textShadow }}
    >
      <div className="flex items-center gap-2">
        <div className="h-[6px] w-[200px] overflow-hidden" style={theme.trackStyle}>
          <div
            className="h-full transition-[width] duration-150 ease-out"
            style={{
              width: `${pct * 100}%`,
              ...theme.fillStyle,
            }}
          />
        </div>
        <span className="w-[38px] text-[11px] tabular-nums" style={theme.pctStyle}>{(pct * 100).toFixed(0)}%</span>
      </div>
      <div className="mt-1 px-2 py-1 text-center" style={{ minWidth: 240, ...theme.cardStyle }}>
        <div className="flex max-w-[520px] items-center justify-center gap-1.5 whitespace-nowrap text-[12px] leading-tight" style={{ color: theme.primaryText }} data-load-now="">
          {summary ? (
            <span>Loaded {shown.itemsDone} files · {formatMb(shown.bytesDone)} · {seconds(elapsed)}</span>
          ) : shown.phase === 'warming' && shown.warm ? (
            <span className="tabular-nums">{PHASE_LABEL.warming}: {shown.warm.done}/{shown.warm.total} · shaders and textures to the GPU</span>
          ) : (
            <>
              {current ? <><Kind kind={current.kind} colours={theme.kindColours} /><span className="truncate">{current.name}</span>{current.bytesDone > 0 && current.bytes ? <span className="tabular-nums" style={{ color: theme.mutedText }}>{formatMb(current.bytesDone)}/{formatMb(current.bytes)}</span> : null}<span style={{ color: theme.dotText }}>·</span></> : null}
              <span className="tabular-nums">{formatMb(shown.bytesDone)}{shown.bytesTotal ? ` of ${formatMb(shown.bytesTotal)}` : ''}</span>
              <span style={{ color: theme.dotText }}>·</span>
              <span className="tabular-nums">{shown.itemsDone}/{Math.max(shown.itemsTotal, shown.itemsDone)} files</span>
              <span style={{ color: theme.dotText }}>·</span>
              <span className="tabular-nums">{seconds(elapsed)}</span>
            </>
          )}
        </div>
        {top.length > 0 && <div className="mt-1 text-[9.5px] uppercase tracking-[0.14em]" style={{ color: theme.mutedText }}>{summary ? 'took longest' : 'slowest so far'}</div>}
        <SlowList items={top} theme={theme} />
      </div>
    </div>
  )
}
