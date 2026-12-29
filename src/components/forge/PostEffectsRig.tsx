'use client'

// Extracted postprocessing stack (EffectComposer + Bloom + Vignette + ChromaticAberration)
// so @react-three/postprocessing and postprocessing stay off the initial Scene chunk
// whenever all post effects are off (default on mobile / low-tier).

import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { useFrame } from '@react-three/fiber'
import { EffectComposer, Bloom, Vignette, ChromaticAberration } from '@react-three/postprocessing'
import { BlendFunction, CopyPass, type EffectComposer as Composer } from 'postprocessing'
import * as THREE from 'three'
import { useInputManager } from '@/lib/input-manager'
import { getFlopLevel, subscribeFlopLevel } from '@/lib/flop-saver'
import { sprintRef } from '../CameraController'
import { CHROMATIC_BASE, VIGNETTE_BASE, chromaticOffset, outputOnlySamples, sprintCanRun, sprintEffect, vignetteDarkness } from '@/lib/post-effects'

function OutputOnly() {
  const pass = useMemo(() => new CopyPass(), [])
  useEffect(() => () => pass.dispose(), [pass])
  return <primitive object={pass} />
}

export interface PostEffectsRigProps {
  bloomEnabled: boolean
  bloomIntensity: number
  vignetteEnabled: boolean
  chromaticEnabled: boolean
  mobileOasis: boolean
}

export function PostEffectsRig({
  bloomEnabled,
  bloomIntensity,
  vignetteEnabled,
  chromaticEnabled,
  mobileOasis,
}: PostEffectsRigProps) {
  const chromaticRef = useRef<any>(null)
  const vignetteRef = useRef<any>(null)
  const offsetVec = useRef(new THREE.Vector2())
  const composerRef = useRef<Composer>(null)
  const effectSamples = useRef<number | null>(null)
  const level = useSyncExternalStore(subscribeFlopLevel, getFlopLevel, () => 0)
  const outputOnly = !bloomEnabled && !vignetteEnabled && !chromaticEnabled

  useLayoutEffect(() => {
    const composer = composerRef.current
    if (!composer) return
    // The copy pass keeps the linear target with less smoothing than the
    // effects had. Restore the original AA when effects come back.
    if (outputOnly) {
      if (effectSamples.current === null) effectSamples.current = composer.multisampling
      const samples = outputOnlySamples(level, effectSamples.current)
      if (composer.multisampling !== samples) composer.multisampling = samples
    } else if (effectSamples.current !== null) {
      composer.multisampling = effectSamples.current
      effectSamples.current = null
    }
  }, [outputOnly, level])

  useFrame(() => {
    const input = useInputManager.getState()
    const si = sprintEffect(sprintRef.current.intensity, sprintCanRun(input.inputState, input._previousCameraState))

    // Imperatively update effect uniforms — no re-renders needed
    if (chromaticRef.current) {
      const val = chromaticOffset(chromaticEnabled, si, !mobileOasis)
      chromaticRef.current.offset = offsetVec.current.set(val, val)
    }
    if (vignetteRef.current) {
      const target = vignetteDarkness(vignetteEnabled, si, !mobileOasis)
      const u = vignetteRef.current.uniforms?.get?.('darkness')
      if (u) u.value = target
      else if ('darkness' in vignetteRef.current) (vignetteRef.current as any).darkness = target
    }
  })

  return (
    <EffectComposer ref={composerRef}>
      {outputOnly ? <OutputOnly /> : <></>}
      {bloomEnabled ? (
        <Bloom
          intensity={bloomIntensity}
          luminanceThreshold={0.85}
          luminanceSmoothing={0.4}
        />
      ) : <></>}
      {vignetteEnabled ? (
        <Vignette
          ref={vignetteRef}
          offset={0.3}
          darkness={VIGNETTE_BASE}
          blendFunction={BlendFunction.NORMAL}
        />
      ) : <></>}
      {chromaticEnabled ? (
        <ChromaticAberration
          ref={chromaticRef}
          offset={[CHROMATIC_BASE, CHROMATIC_BASE] as any}
          radialModulation
          modulationOffset={0.5}
        />
      ) : <></>}
    </EffectComposer>
  )
}
