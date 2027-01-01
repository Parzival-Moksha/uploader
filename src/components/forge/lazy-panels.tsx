'use client'

// The big panels a stranger never opens before walking, loaded only when they are drawn (Innkeeper, 4 Dec: the deployed
// Oasis's first load; Anorak: a walkable world inside 5 s). Measured on the live build's source maps: these files were
// about 1.1 MB of the 3.2 MB chunk every visitor downloaded and parsed before the first frame (AnorakPro 110 KB, Openclaw
// 97, WizardConsole 80, Hermes 60 + its relay 37, Realtime 48, Gemini Live 36, Lip Sync Lab 34, Merlin 32, the village
// world and session picker). Each becomes its own chunk, fetched the first time the panel is mounted.
//
// Shared resilient loader (Wave 2A, Merge Goat 5478 & 5513): every lazy panel and host goes through `createLazyPanel`
// instead of `next/dynamic` or `React.lazy`. When a chunk fails to load (e.g. a tab kept open across a new release, or
// a weak phone connection):
//   1. The 3D scene keeps running and the panel draws nothing (never crashes to "Application error").
//   2. A native Oasis notice tells the player the panel could not load, and to reload if it happens again.
//   3. The failed promise is NOT cached, so the next press calls `import()` again and recovers once reachable:
//      - Host-mounted panels (with `onLazyError`) unmount cleanly and retry on the next press.
//      - Always-mounted panels with an `isOpen` prop retry whenever `isOpen` flips from false to true.
//      - Always-mounted panels without `isOpen` retry with growing pauses (5 s, 15 s, 60 s) and one notice total.

import React, { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { showNotice } from './GlobalNotice'

export const LAZY_RETRY_DELAYS_MS = [5_000, 15_000, 60_000] as const

export interface LazyLoader<T> {
  getResolved(): T | null
  load(): Promise<T>
  reset(): void
}

/**
 * Dynamic-import loader that caches only successful loads.
 * A rejected load clears the in-flight promise so the next attempt invokes `loader()` (`import()`) fresh.
 */
export function createLazyLoader<T>(loader: () => Promise<T>): LazyLoader<T> {
  let resolved: T | null = null
  let inflight: Promise<T> | null = null
  return {
    getResolved: () => resolved,
    load: () => {
      if (resolved !== null) return Promise.resolve(resolved)
      if (!inflight) {
        inflight = loader().then(
          (value) => {
            resolved = value
            inflight = null
            return value
          },
          (error) => {
            inflight = null
            throw error
          },
        )
      }
      return inflight
    },
    reset: () => {
      resolved = null
      inflight = null
    },
  }
}

export interface LazyRetryControllerOptions<T> {
  loader: LazyLoader<T>
  hasIsOpen: boolean
  hasErrorHandler: boolean
  retryDelaysMs?: readonly number[]
  onLoaded?: (value: T) => void
  onNotice?: () => void
  onError?: (error: unknown) => void
  schedule?: (fn: () => void, ms: number) => unknown
  cancelSchedule?: (handle: unknown) => void
}

export interface LazyRetryController {
  start(): void
  onIsOpenChange(isOpen: boolean): void
  dispose(): void
}

/**
 * Pure retry state machine shared by `createLazyPanel` and unit tests:
 * - Always-mounted panels with `isOpen`: retry when `isOpen` flips false -> true after a failure.
 * - Always-mounted panels without `isOpen` (and no `onLazyError` host): retry with `retryDelaysMs`
 *   and emit at most one failure notice across the whole sequence.
 * - Host-controlled panels (with `onLazyError`): emit notice and let the host unmount/retry on demand.
 */
export function createLazyRetryController<T>(opts: LazyRetryControllerOptions<T>): LazyRetryController {
  const delays = opts.retryDelaysMs ?? LAZY_RETRY_DELAYS_MS
  const schedule = opts.schedule ?? ((fn, ms) => window.setTimeout(fn, ms))
  const cancelSchedule = opts.cancelSchedule ?? ((h) => window.clearTimeout(h as number))
  const canAutoRetry = !opts.hasIsOpen && !opts.hasErrorHandler

  let disposed = false
  let loaded = opts.loader.getResolved() !== null
  let failed = false
  let prevIsOpen = false
  let autoRetries = 0
  let noticed = false
  let timer: unknown = null

  const clearTimer = () => {
    if (timer !== null) {
      cancelSchedule(timer)
      timer = null
    }
  }

  const runAttempt = () => {
    if (disposed || loaded) return
    clearTimer()
    failed = false
    opts.loader.load().then(
      (value) => {
        if (disposed) return
        loaded = true
        failed = false
        autoRetries = 0
        opts.onLoaded?.(value)
      },
      (error) => {
        if (disposed) return
        failed = true
        if (!canAutoRetry || !noticed) {
          noticed = true
          opts.onNotice?.()
        }
        opts.onError?.(error)
        if (canAutoRetry && autoRetries < delays.length) {
          const delay = delays[autoRetries]
          autoRetries += 1
          timer = schedule(() => {
            timer = null
            runAttempt()
          }, delay)
        }
      },
    )
  }

  return {
    start() {
      const existing = opts.loader.getResolved()
      if (existing !== null) {
        loaded = true
        opts.onLoaded?.(existing)
        return
      }
      runAttempt()
    },
    onIsOpenChange(isOpen: boolean) {
      const wasOpen = prevIsOpen
      prevIsOpen = isOpen
      if (opts.hasIsOpen && isOpen && !wasOpen && !loaded && failed) {
        runAttempt()
      }
    },
    dispose() {
      disposed = true
      clearTimer()
    },
  }
}

export function notifyLazyPanelLoadError(label?: string): void {
  const what = label ? `${label} could not load.` : 'That panel could not load.'
  showNotice(`${what} Reload the page if it happens again.`, 'warn')
}

export interface LazyPanelOptions {
  /** Human-readable name shown in the failure notice (e.g., "World menu", "Settings"). */
  label?: string
  /** Optional loading placeholder (defaults to null — safe both in DOM and inside R3F <Canvas>). */
  loading?: () => ReactNode
  /** Override auto-retry backoff schedule for always-mounted panels without `isOpen`. */
  retryDelaysMs?: readonly number[]
}

export interface LazyPanelExtraProps {
  /** Called once the lazy component has loaded and mounted. */
  onLazyLoaded?: () => void
  /** Called if loading the chunk fails (after the notice is shown), so hosts/callers can reset open state. */
  onLazyError?: (error: unknown) => void
  /** Per-instance loading fallback override (e.g., keeping a rail button mounted while a menu chunk loads). */
  lazyFallback?: ReactNode
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createLazyPanel<T extends ComponentType<any>>(
  loader: () => Promise<T>,
  options: LazyPanelOptions = {},
): ComponentType<React.ComponentProps<T> & LazyPanelExtraProps> & { preload: () => Promise<T> } {
  type P = React.ComponentProps<T>
  const lazyLoader = createLazyLoader(loader)

  function LazyPanel(allProps: P & LazyPanelExtraProps) {
    const { onLazyLoaded, onLazyError, lazyFallback, ...rest } = allProps
    const props = rest as P
    const hasIsOpen = 'isOpen' in props && typeof (props as { isOpen?: unknown }).isOpen === 'boolean'
    const isOpenProp = hasIsOpen ? Boolean((props as { isOpen?: boolean }).isOpen) : false
    const hasErrorHandler = typeof onLazyError === 'function'

    const [Comp, setComp] = useState<T | null>(() => lazyLoader.getResolved())
    const [failed, setFailed] = useState(false)
    const onLoadedRef = useRef(onLazyLoaded)
    const onErrorRef = useRef(onLazyError)
    const retryCtrlRef = useRef<LazyRetryController | null>(null)
    onLoadedRef.current = onLazyLoaded
    onErrorRef.current = onLazyError

    useEffect(() => {
      if (Comp) {
        onLoadedRef.current?.()
        return
      }
      const ctrl = createLazyRetryController({
        loader: lazyLoader,
        hasIsOpen,
        hasErrorHandler,
        retryDelaysMs: options.retryDelaysMs,
        onLoaded: (component) => {
          setFailed(false)
          setComp(() => component)
        },
        onNotice: () => notifyLazyPanelLoadError(options.label),
        onError: (error) => {
          setFailed(true)
          onErrorRef.current?.(error)
        },
      })
      retryCtrlRef.current = ctrl
      ctrl.onIsOpenChange(isOpenProp)
      ctrl.start()
      return () => {
        ctrl.dispose()
        if (retryCtrlRef.current === ctrl) retryCtrlRef.current = null
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `isOpenProp` updates go through `onIsOpenChange`
    }, [Comp, hasIsOpen, hasErrorHandler])

    useEffect(() => {
      if (hasIsOpen) retryCtrlRef.current?.onIsOpenChange(isOpenProp)
    }, [hasIsOpen, isOpenProp])

    if (Comp) return React.createElement(Comp, props)
    if (failed) return null
    if (lazyFallback !== undefined) return <>{lazyFallback}</>
    return options.loading ? <>{options.loading()}</> : null
  }

  LazyPanel.displayName = `LazyPanel(${options.label ?? 'Panel'})`
  return Object.assign(LazyPanel, { preload: lazyLoader.load })
}

export const WizardConsole = createLazyPanel(() => import('./WizardConsole').then((m) => m.WizardConsole), { label: 'Wizard console' })
export const MerlinPanel = createLazyPanel(() => import('./MerlinPanel').then((m) => m.MerlinPanel), { label: 'Merlin panel' })
export const AnorakProPanel = createLazyPanel(() => import('./AnorakProPanel').then((m) => m.AnorakProPanel), { label: 'Anorak Pro panel' })
export const HermesPanel = createLazyPanel(() => import('./HermesPanel').then((m) => m.HermesPanel), { label: 'Hermes panel' })
export const OpenclawPanel = createLazyPanel(() => import('./OpenclawPanel').then((m) => m.OpenclawPanel), { label: 'OpenClaw panel' })
export const RealtimePanel = createLazyPanel(() => import('./RealtimePanel').then((m) => m.RealtimePanel), { label: 'Realtime panel' })
// The one realtime agent panel (any provider, voice or video): its own chunk, off the first load.
export const RealtimeCallPanel = createLazyPanel(() => import('../realtime/RealtimeCallPanel').then((m) => m.RealtimeCallPanel), { label: 'Realtime call panel' })
export const GeminiLivePanel = createLazyPanel(() => import('./GeminiLivePanel').then((m) => m.GeminiLivePanel), { label: 'Gemini Live panel' })
export const LipSyncLabPanel = createLazyPanel(() => import('./LipSyncLabPanel').then((m) => m.LipSyncLabPanel), { label: 'Lip Sync Lab' })
// Inside the Canvas: its placeholder must draw nothing.
export const VillageWorld = createLazyPanel(() => import('../village/VillageWorld').then((m) => m.VillageWorld), { label: 'Village world' })
export const SessionPicker = createLazyPanel(() => import('../village/SessionPicker').then((m) => m.SessionPicker), { label: 'Session picker' })
// Wave 1 bundle split: heavy panels & optional 3D stacks kept off the initial Scene chunk.
export const ObjectInspector = createLazyPanel(() => import('./ObjectInspector').then((m) => m.ObjectInspector), { label: 'Object inspector' })
export const ConfigMenu = createLazyPanel(() => import('./config/ConfigMenu').then((m) => m.ConfigMenu), { label: 'Settings' })
export const HelpPanel = createLazyPanel(() => import('./HelpPanel').then((m) => m.HelpPanel), { label: 'Help panel' })
export const ConsolePanel = createLazyPanel(() => import('./ConsolePanel').then((m) => m.ConsolePanel), { label: 'Console' })
export const AgentSessionPanel = createLazyPanel(() => import('../village/AgentSessionPanel').then((m) => m.AgentSessionPanel), { label: 'Agent panel' })
export const FormsFrontDoor = createLazyPanel(() => import('./FormsFrontDoor').then((m) => m.FormsFrontDoor), { label: 'Forms panel' })
export const PillDeckLayer = createLazyPanel(() => import('./pill-deck/PillDeckLayer').then((m) => m.PillDeckLayer), { label: 'Pill deck' })
export const BooksWindow = createLazyPanel(() => import('../books/BooksWindow').then((m) => m.BooksWindow), { label: 'Receipts & Books' })
export const BooksScreen3D = createLazyPanel(() => import('../books/BooksScreen3D').then((m) => m.BooksScreen3D), { label: 'The books in the world' })
export const PostEffectsRig = createLazyPanel(() => import('./PostEffectsRig').then((m) => m.PostEffectsRig), { label: 'Post-processing' })
// Wave 2A bundle split: keep 3D agent windows (@zumer/snapdom), markdown reader (react-markdown/remark-gfm), and VR media controls off the boot chunk.
export const AgentWindowPortals = createLazyPanel(() => import('./AgentWindowPortals').then((m) => m.AgentWindowPortals), { label: '3D agent windows' })
export const AgentWindow3D = createLazyPanel(() => import('./AgentWindow3D').then((m) => m.AgentWindow3D), { label: '3D agent window' })
export const VRMediaControls = createLazyPanel(() => import('../vr/VRMediaControls').then((m) => m.VRMediaControls), { label: 'VR media controls' })
export const MarkdownReader = createLazyPanel(() => import('../village/MarkdownReader').then((m) => m.MarkdownReader), { label: 'Document reader' })
