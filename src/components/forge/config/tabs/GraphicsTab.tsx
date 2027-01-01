'use client'

// ═══════════════════════════════════════════════════════════════════════════════
// GRAPHICS TAB — Performance (flop saver, frame cap, view distance), Effects, Shadows, then FOV, grid, opacity, FPS counter.
// One home for the saver and what it holds down (docs/missions/flop-saver.md step 4): each setting it lowers says so.
// ═══════════════════════════════════════════════════════════════════════════════

import { useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { SettingsContext } from '@/components/scene-lib/contexts'
import type { SharedTabProps } from '../types'
import { canRequestFullscreen, isFullscreenActive, setOasisFullscreen } from '@/lib/fullscreen-controls'
import { setGraphicsPref, type FlopSaverMode, type GroundSharpness, type QuestLiteMode, type ShadowMode, type ShadowQuality, type ShadowRefresh } from '@/lib/graphics-prefs'
import { useSavedGraphicsPrefs } from '@/lib/use-graphics-prefs'
import { useFlopCaps } from '@/lib/use-flop-caps'
import { flopHeld, flopStatusLine } from '@/lib/flop-held'
import { questLiteNeedsReload, useQuestLiteBoot } from '@/lib/quest-lite'
import { deckBloomOn, displayedDeckId, getDeckBloomHand, getDeckOnScreen, setDeckBloomHand, subscribeDeckBloom } from '@/lib/deck-bloom'
import { useOasisStore } from '@/store/oasisStore'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { useOasisVR } from '@/lib/vr-state'
import { restNow } from '@/lib/away-mode'
import type { ViewDistance } from '@/lib/forge/camera-range'
import { KitButton, KitSelectField, KitToggle } from '@/components/ui-kit'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import type { FrameCap } from '@/lib/frame-cap'
import { htmlInCanvasSupported } from '@/components/forge/HtmlInScene'

/** The small amber word beside a setting the flop saver is holding down right now (docs/missions/flop-saver.md step 4). */
function HeldTag({ name, at }: { name: string; at: string }) {
  return <span data-flop-held={name} className="ml-2 rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">held by the saver: {at}</span>
}

/** A line under a switch the saver holds down. */
function Held({ id, text = 'held off by the saver' }: { id: string; text?: string }) {
  return <div data-flop-held={id} className="-mt-0.5 mb-1 pl-1 text-[10px] font-semibold text-amber-300">{text}</div>
}

function Choice<T extends string | number>({ label, hint, value, options, name, held, onChange }: {
  label: string
  hint: string
  /** The flop saver is holding this one down: what it is held at (shown beside the label). */
  held?: string
  value: T
  options: Array<{ value: T; label: string }>
  name: string
  onChange: (value: T) => void
}) {
  return (
    <div className="py-1.5">
      <div className="flex items-center justify-between gap-3 mb-1">
        <span className="text-sm text-gray-300">{label}{held !== undefined && <HeldTag name={name} at={held} />}</span>
        <div className="flex overflow-hidden rounded-md border border-white/15" role="radiogroup" aria-label={label}>
          {options.map(option => (
            <button
              key={String(option.value)}
              type="button"
              role="radio"
              aria-checked={value === option.value}
              data-graphics-choice={`${name}:${option.value}`}
              onClick={() => onChange(option.value)}
              className={`px-3 py-1 text-xs font-semibold transition-colors ${value === option.value ? 'bg-purple-600 text-white' : 'bg-transparent text-gray-400 hover:bg-white/10 hover:text-white'}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <div className="text-[10px] text-gray-500">{hint}</div>
    </div>
  )
}

const VIEW_DISTANCE_OPTIONS: Array<{ value: ViewDistance; label: string }> = [
  { value: 250, label: '250 m' }, { value: 500, label: '500 m' }, { value: 1000, label: '1 km' }, { value: 2000, label: '2 km' },
]
const VIEW_DISTANCE_HINT = 'How far the world is drawn; beyond it things are not drawn at all. Farther costs frame time only in worlds that reach that far.'
const SHARPNESS_OPTIONS: Array<{ value: GroundSharpness; label: string }> = [
  { value: 1, label: 'Standard' }, { value: 2, label: '2x' }, { value: 4, label: '4x' },
]
const SHARPNESS_HINT: Record<GroundSharpness, string> = {
  1: 'The ground as it was: one soft texture, blurry at a low angle.',
  2: 'Twice the detail and sharp at a low angle. Free: the graphics card does it.',
  4: 'Four times the detail. Still free; up close the ground looks busier.',
}
const SHADOW_OPTIONS: Array<{ value: ShadowMode; label: string }> = [
  { value: 'off', label: 'Off' }, { value: 'avatars', label: 'Avatars' }, { value: 'all', label: 'All' },
]
const SHADOW_QUALITY_OPTIONS: Array<{ value: ShadowQuality; label: string }> = [
  { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' },
]
const SHADOW_QUALITY_HINT: Record<ShadowQuality, string> = {
  low: 'A 1024 px shadow map: 6 cm of ground per pixel. Blocky up close.',
  medium: '2048 px: 3 cm per pixel.',
  high: '4096 px: 1.6 cm per pixel. Clean edges; costs graphics memory, not frame time.',
}
const SHADOW_REFRESH_OPTIONS: Array<{ value: ShadowRefresh; label: string }> = [
  { value: 'auto', label: 'Auto' }, { value: 'frame', label: 'Every frame' }, { value: '60', label: '60/s' }, { value: '30', label: '30/s' },
]
export const SHADOW_REFRESH_HINT: Record<ShadowRefresh, string> = {
  auto: 'Smooth on fast screens while something moves, 60 times a second when nothing does.',
  frame: 'Redrawn on every frame. Smoothest, costs the most.',
  '60': 'At most 60 times a second: a moving shadow steps a little on a fast screen.',
  '30': 'At most 30 times a second: cheapest, visibly steps behind moving bodies.',
}
const FLOP_OPTIONS: Array<{ value: FlopSaverMode; label: string }> = [
  { value: 'auto', label: 'Auto' }, { value: 'all', label: 'Everything on' }, { value: 'saver', label: 'Saver' },
]
const FLOP_HINT: Record<FlopSaverMode, string> = {
  auto: 'All effects on; if the frame rate stays under 30, effects switch off one tier at a time, cheapest loss first, and come back when it recovers.',
  all: 'All effects stay on, however slow it gets.',
  saver: 'The heavy effects stay off: post effects, bloom, shadows, sharper ground, particles, and 75% resolution.',
}
const QUEST_LITE_OPTIONS: Array<{ value: QuestLiteMode; label: string }> = [
  { value: 'auto', label: 'Auto' }, { value: 'lite', label: 'Quest Lite' }, { value: 'standard', label: 'Standard' },
]
const QUEST_LITE_HINT: Record<QuestLiteMode, string> = {
  auto: 'Activates Quest Lite automatically on standalone Meta Quest Browser; desktop Link and phones stay on Standard.',
  lite: 'Always boots in Quest Lite: flat DPR 1.0, shadows and post-FX off from start, 1 sun + 1 hemi light, VR default Faster (0.6).',
  standard: 'Always boots in Standard profile even on standalone Quest Browser.',
}
const SHADOW_HINT: Record<ShadowMode, string> = {
  off: 'No shadows.',
  avatars: 'You and the agents cast soft shadows from the world\'s sun. Cheap.',
  all: 'World objects cast shadows too. Costs the most per frame.',
}

/** An on/off row: the kit switch (the design picked in Settings > Experiments > Switches). */
function Toggle({ label, active, onChange }: { label: string; active: boolean; onChange: () => void; accent?: string }) {
  return <KitToggle checked={active} onChange={onChange} label={label} data-setting-switch={label} />
}

function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  display,
  accent = 'accent-purple-500',
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  display?: string
  accent?: string
  onChange: (next: number) => void
}) {
  return (
    <div className="py-1.5">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-sm text-gray-300">{label}</span>
        <span className="text-xs text-purple-400 font-mono">{display ?? value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
        className={`w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer ${accent}`}
      />
    </div>
  )
}

export function GraphicsTab({ menuOpacity, onMenuOpacityChange }: SharedTabProps) {
  const hosted = useIsHostedOasis()
  const { settings: savedSettings, updateSetting } = useContext(SettingsContext)
  // After mount only (the page's first render runs on the server, which has no canvas to ask).
  const [panelsDrawable, setPanelsDrawable] = useState(false)
  useEffect(() => { setPanelsDrawable(htmlInCanvasSupported()) }, [])
  const graphics = useSavedGraphicsPrefs()
  const flop = useFlopCaps()
  const questLiteBoot = useQuestLiteBoot()
  const questLiteReload = questLiteNeedsReload(graphics.questLite, questLiteBoot)
  // Where it is drawn decides what the saver can be blamed for: a phone draws no sun shadows, a headset no post effects.
  const [phone, setPhone] = useState(false)
  useEffect(() => { setPhone(isProbablyMobileDevice()) }, [])
  const xr = useOasisVR(state => state.active)
  // While a deck is up, the switch shows this deck's bloom. Flipping it does not write the saved Graphics switch.
  const displayedId = useOasisStore(displayedDeckId)
  const deckOn = useSyncExternalStore(subscribeDeckBloom, getDeckOnScreen, () => false)
  const hand = useSyncExternalStore(subscribeDeckBloom, () => getDeckBloomHand(displayedId), () => null)
  const settings = deckOn ? { ...savedSettings, bloomEnabled: deckBloomOn(true, savedSettings.bloomEnabled, hand) } : savedSettings
  const held = flopHeld(settings, graphics, flop, { phone, xr })
  const [fullscreenActive, setFullscreenActive] = useState(false)
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false)

  useEffect(() => {
    const sync = () => setFullscreenActive(isFullscreenActive())
    setFullscreenAvailable(canRequestFullscreen())
    sync()
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
    }
  }, [])

  return (
    <div className="space-y-3">
      <section>
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Display</div>
        <Toggle
          label="Fullscreen"
          active={fullscreenActive}
          onChange={() => {
            void setOasisFullscreen(!fullscreenActive).finally(() => {
              setFullscreenActive(isFullscreenActive())
            })
          }}
        />
        {!fullscreenAvailable && (
          <div className="px-1 pb-1 text-[10px] text-gray-500">This browser may already be in standalone app mode.</div>
        )}
        <div className="mt-2">
          <div className="mb-1.5 text-sm text-gray-300">Camera Mode</div>
          <select
            value={settings.controlMode}
            onChange={e => updateSetting('controlMode', e.target.value as 'orbit' | 'noclip' | 'third-person' | 'third-person-free')}
            className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1.5 text-sm text-gray-300 hover:border-emerald-500 focus:border-emerald-500 focus:outline-none transition-colors"
          >
            <option value="third-person-free">Third Person, free mouse (RMB to turn)</option>
            <option value="third-person">Third Person, mouse-look</option>
            <option value="orbit">Orbit (Classic)</option>
            <option value="noclip">Noclip (fly)</option>
          </select>
        </div>
      </section>

      <section className="border-t border-white/10 pt-3" data-graphics-section="performance">
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Performance</div>
        <Choice
          label="Flop saver"
          name="flopSaver"
          value={graphics.flopSaver}
          options={FLOP_OPTIONS}
          hint={`${FLOP_HINT[graphics.flopSaver]} In VR it stays at tier 2 whatever is chosen here (no glow; tiers 3 and 4 would freeze the headset while every surface recompiles).`}
          onChange={value => setGraphicsPref('flopSaver', value)}
        />
        <div data-flop-status className={`mb-1.5 rounded-md border px-2 py-1 text-[11px] leading-snug ${flop.level > 0 ? 'border-amber-400/30 bg-amber-400/10 text-amber-200' : 'border-white/10 bg-white/5 text-gray-400'}`}>
          {flopStatusLine(flop.level, held)}
        </div>
        <Choice
          label="Quest Lite profile"
          name="questLite"
          value={graphics.questLite}
          options={QUEST_LITE_OPTIONS}
          hint={QUEST_LITE_HINT[graphics.questLite]}
          onChange={value => setGraphicsPref('questLite', value)}
        />
        <div data-quest-lite-status className={`mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-md border px-2 py-1 text-[11px] leading-snug ${questLiteBoot.active ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' : 'border-white/10 bg-white/5 text-gray-400'}`}>
          <span>
            {questLiteBoot.active
              ? 'Quest Lite active for this session (flat DPR 1.0, shadows & post-FX off, 1 sun + 1 hemi light, VR default Faster 0.6).'
              : 'Standard profile active for this session.'}
          </span>
          {questLiteReload && (
            <KitButton type="button" onClick={() => window.location.reload()}>Reload to apply</KitButton>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-2 py-1.5">
          <div className="min-w-[180px] flex-1">
            <KitSelectField
              label="Rest when away"
              hint={hosted
                ? 'With no mouse or key for this long, or with the window hidden or covered, the 3D world stops drawing (no graphics card or processor spent on it). World audio keeps going. Any move wakes it.'
                : 'With no mouse or key for this long, or with the window hidden or covered, the 3D world stops drawing (no graphics card or processor spent on it). Sounds, replies and the chime keep going. Any move wakes it.'}
              value={String(graphics.restAfter)}
              options={[
                { value: '1', label: 'After 1 minute' }, { value: '3', label: 'After 3 minutes' }, { value: '5', label: 'After 5 minutes' },
                { value: '10', label: 'After 10 minutes' }, { value: '0', label: 'Only when hidden or on F8' },
              ]}
              onChange={event => setGraphicsPref('restAfter', Number(event.target.value) as 0 | 1 | 3 | 5 | 10)}
            />
          </div>
          <KitButton onClick={() => restNow()} title="Stops drawing until you move (F8 does the same)">Rest now (F8)</KitButton>
        </div>
        <KitSelectField
          label="Frame cap"
          hint="The most frames drawn a second. Above 60 the world looks a little smoother on a fast screen, but the processor and graphics card work harder and a laptop runs hot. While the window is not in front it draws 30 a second. VR is never capped."
          value={String(graphics.frameCap)}
          options={[
            { value: '30', label: '30 a second' }, { value: '60', label: '60 a second (default)' }, { value: '90', label: '90 a second' },
            { value: '120', label: '120 a second' }, { value: '144', label: '144 a second' }, { value: '0', label: 'No cap (as fast as the screen)' },
          ]}
          onChange={event => setGraphicsPref('frameCap', Number(event.target.value) as FrameCap)}
        />
        <Choice
          label="View distance"
          name="viewDistance"
          value={graphics.viewDistance}
          options={VIEW_DISTANCE_OPTIONS}
          hint={VIEW_DISTANCE_HINT}
          held={held.viewDistance ? `${flop.drawDistance} m` : undefined}
          onChange={value => setGraphicsPref('viewDistance', value)}
        />
        {held.resolution && <Held id="resolution" text={`Picture sharpness is at ${Math.round(flop.resolution * 100)}% (the saver)`} />}
      </section>

      <section className="border-t border-white/10 pt-3" data-graphics-section="effects">
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Effects</div>
        <Toggle label="Bloom" active={settings.bloomEnabled} onChange={() => {
          if (deckOn) setDeckBloomHand(!settings.bloomEnabled)
          else updateSetting('bloomEnabled', !savedSettings.bloomEnabled)
        }} />
        {held.bloom && <Held id="bloom" />}
        {settings.bloomEnabled && (
          <Slider
            label="Bloom Intensity"
            value={settings.bloomIntensity ?? 0.4}
            min={0.05} max={2.0} step={0.05}
            display={(settings.bloomIntensity ?? 0.4).toFixed(2)}
            onChange={v => updateSetting('bloomIntensity', v)}
          />
        )}
        <Toggle label="Vignette" active={settings.vignetteEnabled} onChange={() => updateSetting('vignetteEnabled', !settings.vignetteEnabled)} />
        {held.vignette && <Held id="vignette" />}
        <Toggle label="Chromatic Aberration" active={settings.chromaticEnabled} onChange={() => updateSetting('chromaticEnabled', !settings.chromaticEnabled)} />
        {held.chromatic && <Held id="chromatic" />}
        <Toggle label="Firebolt smoke trail" active={settings.boltSmoke !== false} onChange={() => updateSetting('boltSmoke', settings.boltSmoke === false)} />
        {held.boltSmoke && <Held id="boltSmoke" text="thinned by the saver (fewer particles)" />}
        <Choice
          label="Smooth UI animations"
          name="smoothUi"
          value={graphics.smoothUi ? 'on' : 'off'}
          options={[{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]}
          hint="Menus, pills and sections roll open and shut. Off: they change at once and cost a little less."
          held={held.smoothUi ? 'off' : undefined}
          onChange={value => setGraphicsPref('smoothUi', value === 'on')}
        />
        <Choice
          label="Ground sharpness"
          name="groundSharpness"
          value={graphics.groundSharpness}
          options={SHARPNESS_OPTIONS}
          hint={SHARPNESS_HINT[graphics.groundSharpness]}
          held={held.groundSharpness ? `${flop.maxGroundSharpness === 1 ? 'Standard' : `${flop.maxGroundSharpness}x`}` : undefined}
          onChange={value => setGraphicsPref('groundSharpness', value)}
        />
      </section>

      <section className="border-t border-white/10 pt-3" data-graphics-section="shadows">
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Shadows</div>
        <Choice
          label="Shadows"
          name="shadows"
          value={graphics.shadows}
          options={SHADOW_OPTIONS}
          hint={`${SHADOW_HINT[graphics.shadows]} Needs a directional light in the world (the sun).`}
          held={held.shadows ? SHADOW_OPTIONS.find(option => option.value === flop.maxShadows)?.label : undefined}
          onChange={value => setGraphicsPref('shadows', value)}
        />
        {graphics.shadows !== 'off' && (
          <>
            <Choice
              label="Shadow quality"
              name="shadowQuality"
              value={graphics.shadowQuality}
              options={SHADOW_QUALITY_OPTIONS}
              hint={SHADOW_QUALITY_HINT[graphics.shadowQuality]}
              held={held.shadowQuality ? SHADOW_QUALITY_OPTIONS.find(option => option.value === flop.maxShadowQuality)?.label : undefined}
              onChange={value => setGraphicsPref('shadowQuality', value)}
            />
            <Slider
              label="Shadow softness"
              value={Math.round(graphics.shadowSoftness * 100)}
              min={0} max={100} step={5}
              display={`${Math.round(graphics.shadowSoftness * 100)}%`}
              onChange={v => setGraphicsPref('shadowSoftness', v / 100)}
            />
            <Slider
              label="Shadow strength"
              value={Math.round(graphics.shadowStrength * 100)}
              min={0} max={100} step={5}
              display={`${Math.round(graphics.shadowStrength * 100)}%`}
              onChange={v => setGraphicsPref('shadowStrength', v / 100)}
            />
            <Choice
              label="Shadow refresh"
              name="shadowRefresh"
              value={graphics.shadowRefresh}
              options={SHADOW_REFRESH_OPTIONS}
              hint={SHADOW_REFRESH_HINT[graphics.shadowRefresh]}
              held={held.shadowRefresh ? SHADOW_REFRESH_OPTIONS.find(option => option.value === flop.maxShadowRefresh)?.label : undefined}
              onChange={value => setGraphicsPref('shadowRefresh', value)}
            />
          </>
        )}
      </section>

      <section className="border-t border-white/10 pt-3">
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">View</div>
        <Slider
          label="Field of View"
          value={settings.fov}
          min={30} max={120} step={5}
          display={`${settings.fov}°`}
          accent="accent-green-500"
          onChange={v => updateSetting('fov', Math.round(v))}
        />
        <Toggle label="Helper Grid" active={settings.showGrid} onChange={() => updateSetting('showGrid', !settings.showGrid)} />
        <Toggle label="Show Orbit Pivot" active={settings.showOrbitTarget} onChange={() => updateSetting('showOrbitTarget', !settings.showOrbitTarget)} />
        <Toggle label="Panels inside the 3D world" active={settings.panelsInScene !== false} onChange={() => updateSetting('panelsInScene', settings.panelsInScene === false)} />
        <div className="text-[10px] text-gray-500 leading-snug mb-1.5">
          {panelsDrawable
            ? 'On: Studio stations and the agent and desk windows sit in the world, hidden behind whatever stands in front. Off: they float on top, always sharp. Browser windows always float.'
            : 'This browser cannot draw panels into the world (Chrome or Brave 157 and up can), so they float on top.'}
        </div>
      </section>

      <section className="border-t border-white/10 pt-3">
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">UI</div>
        <Toggle label="FPS Counter" active={settings.fpsCounterEnabled} onChange={() => updateSetting('fpsCounterEnabled', !settings.fpsCounterEnabled)} />
        {settings.fpsCounterEnabled && (
          <Slider
            label="FPS Font Size"
            value={settings.fpsCounterFontSize}
            min={10} max={24}
            display={`${settings.fpsCounterFontSize}px`}
            onChange={v => updateSetting('fpsCounterFontSize', Math.round(v))}
          />
        )}
        <Slider
          label="UI Opacity"
          value={settings.uiOpacity}
          min={0.1} max={1.0} step={0.05}
          display={`${Math.round(settings.uiOpacity * 100)}%`}
          accent="accent-orange-500"
          onChange={v => updateSetting('uiOpacity', Math.round(v * 20) / 20)}
        />
        {/* Settings' own see-through, blur and colour sit in its top right (SettingsLookControls). */}
      </section>
    </div>
  )
}
