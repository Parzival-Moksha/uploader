'use client'

import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { useSlideShow } from '@/lib/slide-show'
import { directSlideStep } from '@/lib/slide-steps'
import { registerSlideStepDirector } from '@/lib/slide-step-hook'
import { slideOptics, type StepOptics } from '@/lib/slide-optics'
import { createSlideSound } from '@/lib/slide-sound'
import { useOasisStore } from '@/store/oasisStore'

function glassFor(canvas: HTMLCanvasElement) {
  const panel = document.createElement('div')
  panel.style.cssText = 'pointer-events:none;position:absolute;inset:0;overflow:hidden'
  panel.setAttribute('aria-hidden', 'true')
  const style = canvas.style
  let before: { filter: string; transform: string } | null = null
  return (fx: StepOptics | null) => {
    if (!fx) {
      if (before) {
        Object.assign(style, before)
        panel.remove()
        before = null
      }
      return
    }
    before ??= { filter: style.filter, transform: style.transform }
    style.filter = fx.filter ?? before.filter
    style.transform = fx.transform ?? before.transform
    if (fx.background) {
      if (!panel.isConnected) canvas.parentElement?.appendChild(panel)
      panel.style.background = fx.background
      panel.style.opacity = String(fx.opacity ?? 1)
      panel.style.clipPath = fx.clip ?? ''
    } else panel.remove()
  }
}

export function SlideStepEffects() {
  const gl = useThree(s => s.gl)
  const paint = useRef<ReturnType<typeof glassFor> | null>(null)
  const sound = useRef<ReturnType<typeof createSlideSound> | null>(null)
  const step = useRef({ id: '', direction: 1 as 1 | -1 })
  const enabled = useOasisStore(s => s.slidePlaces.length > 0)
  useEffect(() => {
    if (!enabled) return
    const glass = glassFor(gl.domElement)
    paint.current = glass
    const sfx = createSlideSound()
    sound.current = sfx
    const unregister = registerSlideStepDirector((...args) => {
      const view = directSlideStep(...args)
      sfx.measure(view, args[3])
      return view
    })
    const unsubscribe = useSlideShow.subscribe(({ deck, worldKey }, prev) => {
      if (deck === prev.deck) return
      const flight = deck.flight
      if (worldKey !== prev.worldKey || (prev.deck.flight && !flight && deck.index === prev.deck.index)) {
        sfx.stop()
      } else if (flight && flight !== prev.deck.flight) {
        // Snapshot the choice on the keypress. Editing the picker while
        // moving must never change a flight already in progress.
        const { transitionId, direction } = flight
        step.current = {
          id: transitionId ?? useOasisStore.getState().slideTransition,
          direction: direction ?? (flight.toIndex < flight.fromIndex ? -1 : 1),
        }
        sfx.start(flight.seconds)
      } else if (!flight && deck.index !== prev.deck.index && deck.index !== prev.deck.flight?.toIndex) {
        sfx.start(0)
      }
      if (!flight) glass(null)
    })
    return () => {
      unsubscribe()
      glass(null)
      unregister()
      sfx.dispose()
      sound.current = null
      paint.current = null
    }
  }, [gl, enabled])

  useFrame(() => {
    if (!enabled) return
    const flight = useSlideShow.getState().deck.flight
    if (!flight) return
    const t = (performance.now() - flight.started) / (1000 * flight.seconds)
    const { id, direction } = step.current
    paint.current?.(gl.xr.isPresenting ? null : slideOptics(id, t, direction, flight.seconds))
    sound.current?.update(t)
  }, -0.5)
  return null
}
