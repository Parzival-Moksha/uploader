'use client'

import { KitButton, KitCard, KitSelectField, KitSlider, KitToggle } from '@/components/ui-kit'
import { useEffect, useState } from 'react'
import {
  DEFAULT_PORTAL_TRANSITION_SETTINGS,
  PORTAL_TRANSITION_EFFECTS,
  PORTAL_TRANSITION_START_EVENT,
  patchPortalTransitionSettings,
  preloadPortalRevealRoll,
  readPortalTransitionSettings,
  subscribePortalTransitionSettings,
  type PortalTransitionEffect,
  type PortalTransitionSettings,
} from '../../lib/portal-transition-settings'

const EFFECT_OPTIONS = PORTAL_TRANSITION_EFFECTS.map(effect => ({ value: effect.id, label: effect.label }))

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  suffix = '',
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  suffix?: string
  onChange: (value: number) => void
}) {
  return (
    <KitSlider
      label={<span className="text-[10px] font-mono">{label}</span>}
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={onChange}
      format={v => <span className="text-[10px] font-mono">{v.toFixed(step < 1 ? 2 : 0)}{suffix}</span>}
    />
  )
}

function EffectSelect({
  label,
  value,
  onChange,
}: {
  label: string
  value: PortalTransitionEffect
  onChange: (value: PortalTransitionEffect) => void
}) {
  return (
    <KitSelectField
      label={label}
      value={value}
      onChange={event => onChange(event.target.value as PortalTransitionEffect)}
      options={EFFECT_OPTIONS}
      className="!px-2 !py-1 !text-[11px]"
    />
  )
}

export function PortalTransitionSettingsPanel() {
  const [settings, setSettings] = useState<PortalTransitionSettings>(() => readPortalTransitionSettings())
  const [rollReady, setRollReady] = useState(false)

  useEffect(() => subscribePortalTransitionSettings(setSettings), [])

  useEffect(() => {
    if (!settings.rollReveal) return
    let cancelled = false
    preloadPortalRevealRoll().then(ok => {
      if (!cancelled) setRollReady(ok)
    })
    return () => { cancelled = true }
  }, [settings.rollReveal])

  const patch = (next: Partial<PortalTransitionSettings>) => {
    setSettings(patchPortalTransitionSettings(next))
  }

  const preview = () => {
    if (typeof window === 'undefined') return
    window.dispatchEvent(new CustomEvent(PORTAL_TRANSITION_START_EVENT, {
      detail: {
        settings,
        gateLabel: 'Preview Gate',
        targetWorldName: 'Target World',
      },
    }))
  }

  const reset = () => {
    setSettings(patchPortalTransitionSettings(DEFAULT_PORTAL_TRANSITION_SETTINGS))
  }

  return (
    <KitCard className="p-2.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider font-mono opacity-90">Portal Transition Lab</div>
          <div className="text-[9px] opacity-60">Swallow, tunnel, reveal</div>
        </div>
        <KitToggle checked={settings.enabled} onChange={next => patch({ enabled: next })} label="Enabled" data-setting="portal-transition" />
      </div>

      <KitCard className="flex items-center justify-between gap-2 px-2 py-1.5">
        <div>
          <div className="text-[10px] opacity-90">Change worlds through a portal</div>
          <div className="text-[9px] opacity-60">
            {settings.walkThroughPortal
              ? 'World menu: a portal opens a step ahead, you walk in, roll out in the new world. Escape skips.'
              : 'World menu: a plain cut to the new world.'}
          </div>
        </div>
        <KitToggle checked={settings.walkThroughPortal} onChange={next => patch({ walkThroughPortal: next })} label="Walk through" data-setting="portal-walk-through" />
      </KitCard>

      <div className="grid grid-cols-3 gap-1.5">
        <EffectSelect label="Swallow" value={settings.swallowEffect} onChange={value => patch({ swallowEffect: value })} />
        <EffectSelect label="Tunnel" value={settings.tunnelEffect} onChange={value => patch({ tunnelEffect: value })} />
        <EffectSelect label="Reveal" value={settings.revealEffect} onChange={value => patch({ revealEffect: value })} />
      </div>

      <div className="space-y-1">
        <SliderRow label="Swallow" value={settings.swallowSeconds} min={0.15} max={1.5} step={0.05} suffix="s" onChange={value => patch({ swallowSeconds: value })} />
        <SliderRow label="Tunnel" value={settings.tunnelSeconds} min={0.4} max={4.5} step={0.05} suffix="s" onChange={value => patch({ tunnelSeconds: value })} />
        <SliderRow label="Reveal" value={settings.revealSeconds} min={0.15} max={1.75} step={0.05} suffix="s" onChange={value => patch({ revealSeconds: value })} />
        <SliderRow label="FOV boost" value={settings.fovBoost} min={0} max={45} step={1} onChange={value => patch({ fovBoost: value })} />
        <SliderRow label="Camera pull" value={settings.cameraPull} min={0} max={1.6} step={0.05} onChange={value => patch({ cameraPull: value })} />
        <SliderRow label="Intensity" value={settings.intensity} min={0.25} max={2.5} step={0.05} onChange={value => patch({ intensity: value })} />
        <SliderRow label="Particle speed" value={settings.particleSpeed} min={0.25} max={3.5} step={0.05} onChange={value => patch({ particleSpeed: value })} />
        <SliderRow label="Shake" value={settings.shake} min={0} max={0.7} step={0.01} onChange={value => patch({ shake: value })} />
      </div>

      {/* WebGL wormhole tuning — affects bobbyroe / infinite-tubes /
          wormhole-extreme / tsl-vortex. Ignored by CSS variants. */}
      <div className="space-y-1 pt-1.5 border-t border-[color-mix(in_srgb,currentColor_15%,transparent)]">
        <div className="text-[9px] font-bold uppercase tracking-wider font-mono opacity-70 pb-0.5">WebGL wormhole knobs</div>
        <SliderRow label="WH hue" value={settings.wormholeHue} min={0} max={1} step={0.01} onChange={value => patch({ wormholeHue: value })} />
        <SliderRow label="WH noise" value={settings.wormholeNoiseAmp} min={0} max={1.5} step={0.02} onChange={value => patch({ wormholeNoiseAmp: value })} />
        <SliderRow label="WH radius" value={settings.wormholeRadius} min={1} max={6} step={0.1} onChange={value => patch({ wormholeRadius: value })} />
        <SliderRow label="WH bob" value={settings.wormholeBob} min={0} max={3} step={0.05} onChange={value => patch({ wormholeBob: value })} />
      </div>

      <div className="flex items-center gap-2">
        <KitButton variant="primary" onClick={preview} className="!py-1 !px-2.5 !text-[10px]">
          Preview
        </KitButton>
        <KitButton onClick={reset} className="!py-1 !px-2.5 !text-[10px]">
          Reset
        </KitButton>
        <span className="ml-auto"><KitToggle checked={settings.rollReveal} onChange={next => patch({ rollReveal: next })} label="Roll reveal" data-setting="portal-roll-reveal" /></span>
        <span className="text-[9px] opacity-60 font-mono">{settings.rollReveal ? (rollReady ? 'ready' : 'loading') : 'off'}</span>
      </div>
    </KitCard>
  )
}
