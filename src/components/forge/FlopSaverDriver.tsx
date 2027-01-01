'use client'

// ░▒▓ FLOP SAVER DRIVER — feeds the watcher every frame and applies what the canvas itself owns ▓▒░
// The level decides (src/lib/flop-saver.ts); effects read it through useGraphicsPrefs /
// useFlopCaps. The pixel ratio (resolution) belongs to the canvas and is applied here; the draw
// distance cap is applied with the view distance setting by CameraRange (SceneWarmup.tsx).

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'

import { useSavedGraphicsPrefs } from '../../lib/use-graphics-prefs'
import { useFlopCaps } from '../../lib/use-flop-caps'
import { FlopWatcher, PHONE_FLOOR_LEVEL, getFlopLevel, levelForMode, setFlopLevel } from '../../lib/flop-saver'
import { isProbablyMobileDevice } from '../../lib/mobile-controls'
import { questLiteFlatDpr, readDevicePixelRatio, useQuestLiteActive } from '../../lib/quest-lite'
import { useOasisVR } from '../../lib/vr-state'
import { VR_FLOP_CEILING, VR_FLOP_FLOOR } from '../../lib/vr-perf'
import { FLOP_HIGH_FPS } from '../../lib/flop-saver'
import { currentFrameCapFps } from './FrameCap'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export function FlopSaverDriver() {
  const { flopSaver: mode } = useSavedGraphicsPrefs()
  const caps = useFlopCaps()
  const setDpr = useThree(s => s.setDpr)
  const initialDpr = useThree(s => s.viewport.initialDpr)
  const viewportDpr = useThree(s => s.viewport.dpr)
  const watcher = useMemo(() => new FlopWatcher(), [])
  const last = useRef<number | null>(null)
  /** Dev: a level forced for measurements (null: the mode decides). */
  const forced = useRef<number | null>(null)
  const phoneFloor = useMemo(() => (typeof window !== 'undefined' && isProbablyMobileDevice() ? PHONE_FLOOR_LEVEL : 0), [])
  const questLite = useQuestLiteActive()
  // In VR two eyes are drawn at 72-90 a second: never below VR_FLOP_FLOOR there, whatever the mode (vr-perf.ts).
  // Quest Lite also holds tier 2 from boot so entering VR never jumps tiers or recompiles shader programs.
  const vrActive = useOasisVR(s => s.active)
  const floor = vrActive || questLite ? Math.max(phoneFloor, VR_FLOP_FLOOR) : phoneFloor
  const levelFor = (watcherLevel: number) => {
    const level = levelForMode(mode, watcherLevel, floor)
    return vrActive ? Math.min(VR_FLOP_CEILING, Math.max(level, VR_FLOP_FLOOR)) : level
  }

  useEffect(() => {
    if (mode !== 'auto') watcher.reset()
    setFlopLevel(forced.current ?? levelFor(watcher.level))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, watcher, floor, vrActive])

  useEffect(() => () => setFlopLevel(0), [])

  useFrame(() => {
    const now = performance.now()
    const duration = last.current === null ? 0 : now - last.current
    last.current = now
    if (forced.current !== null || (mode !== 'auto' && !vrActive)) return
    // Under a frame cap below FLOP_HIGH_FPS (30 while the window is not in front) the rate says nothing about the
    // machine: the watcher pauses (a gap of a second restarts its count) instead of stripping effects.
    const cap = currentFrameCapFps()
    if (cap !== null && cap < FLOP_HIGH_FPS) { watcher.frame(1000, now); return }
    const level = levelFor(watcher.frame(duration, now))
    if (level !== getFlopLevel()) setFlopLevel(level)
  }, -1) // Apply the new tier before this frame's lighting and draw.

  // Resolution: a multiplier on the true unscaled screen pixel ratio (never viewport.initialDpr, which captures a
  // pre-scaled Canvas dpr prop at mount and stays stale if devicePixelRatio changes). Quest Lite shares
  // questLiteFlatDpr with SceneCanvas so both agree on the exact same target without conflicting writes; phones start
  // from at most 1.5 and Standard desktop caps at 2 (matching R3F's default [1, 2]). Guard against viewportDpr drift
  // if a parent <Canvas> re-renders with a static dpr prop while saver tiers 4-5 are active.
  const deviceDpr = readDevicePixelRatio(initialDpr)
  // In VR the eyes' size is the XR framebuffer's (OasisVR); the desktop canvas is left alone (three refuses a resize
  // while presenting), and gets its own size back on exit.
  const resolution = vrActive ? 1 : caps.resolution
  const targetDpr = questLite
    ? questLiteFlatDpr(deviceDpr, resolution)
    : (phoneFloor > 0 ? Math.min(deviceDpr, 1.5) : Math.min(deviceDpr, 2)) * resolution
  useIsomorphicLayoutEffect(() => {
    if (vrActive) return
    if (Math.abs(viewportDpr - targetDpr) > 1e-4) setDpr(targetDpr)
  }, [targetDpr, viewportDpr, setDpr, vrActive])

  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return
    const host = window as unknown as { __oasisFlop?: unknown }
    host.__oasisFlop = {
      level: () => getFlopLevel(),
      /** Force a level for measurements; null hands it back to the setting. */
      force: (level: number | null) => { forced.current = level; setFlopLevel(level ?? levelFor(watcher.level)) },
    }
    return () => { delete host.__oasisFlop }
  }, [mode, watcher])

  return null
}
