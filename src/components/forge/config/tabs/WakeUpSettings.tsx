'use client'

// Settings > Agents > Wake-ups: quiet hours and the daily cap for every agent's schedule (engine schedule.js).
// Each agent's own rhythm and prompt are in its settings menu (Schedule). The engine keeps these, next to the roster,
// because it is the one that wakes the agents, with the page open or not.

import { useEffect, useState } from 'react'
import { KitTextField, KitToggle, useKitStyle } from '@/components/ui-kit'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import type { EngineScheduleSettings } from '@/lib/agent-engine-types'

export function WakeUpSettings() {
  const kit = useKitStyle()
  const [settings, setSettings] = useState<EngineScheduleSettings | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getAgentEngineClient().scheduleSettings()
      .then(reply => setSettings((reply as { data?: { settings?: EngineScheduleSettings } })?.data?.settings || null))
      .catch(e => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  const save = (patch: { quiet?: EngineScheduleSettings['quiet']; dailyCap?: number }) => {
    getAgentEngineClient().scheduleSettings(patch)
      .then(reply => { setSettings((reply as { data?: { settings?: EngineScheduleSettings } })?.data?.settings || null); setError(null) })
      .catch(e => setError(e instanceof Error ? e.message : String(e)))
  }

  const warnClass = kit === 'parchment' ? 'text-[#8b2500] font-semibold' : 'text-amber-300'

  return (
    <section data-wake-settings className="space-y-2.5">
      <div className="kit-label">Wake-ups</div>
      <div className="kit-hint">
        Scheduled agents wake up on their own and spend plan tokens. Appointments (such as the Council) always run on time.
      </div>
      {error && <div className={`text-[11px] ${warnClass}`}>{error}</div>}
      {settings && (
        <div className="space-y-2.5">
          <KitToggle
            checked={settings.quiet !== null}
            onChange={checked => save({ quiet: checked ? { from: '01:00', to: '08:00' } : null })}
            label="Quiet hours"
            hint="Hold scheduled wake-ups during these hours; due wake-ups go out when quiet hours end."
            data-wake-quiet-on={settings.quiet !== null ? 'on' : 'off'}
          />
          {settings.quiet && (
            <div className="grid grid-cols-2 gap-2">
              <KitTextField
                label="Quiet from"
                type="time"
                value={settings.quiet.from}
                style={{ colorScheme: kit === 'parchment' ? 'light' : 'dark' }}
                onChange={event => event.target.value && save({ quiet: { from: event.target.value, to: settings.quiet!.to } })}
                aria-label="Quiet from"
                data-wake-quiet-from
              />
              <KitTextField
                label="Quiet until"
                type="time"
                value={settings.quiet.to}
                style={{ colorScheme: kit === 'parchment' ? 'light' : 'dark' }}
                onChange={event => event.target.value && save({ quiet: { from: settings.quiet!.from, to: event.target.value } })}
                aria-label="Quiet until"
                data-wake-quiet-to
              />
            </div>
          )}
          <KitTextField
            label="Max wake-ups per agent / day"
            type="number"
            min={0}
            max={200}
            value={settings.dailyCap}
            onChange={event => {
              const n = Math.round(Number(event.target.value))
              if (Number.isFinite(n) && n >= 0 && n <= 200) save({ dailyCap: n })
            }}
            hint="Counts recurring wake-ups and appointments; only recurring ones are held back by this cap."
            data-wake-cap
          />
        </div>
      )}
    </section>
  )
}
