'use client'

// Settings > Misc > Oasis services (moved from Agents on 22 Nov, where the owner did not find it): a green or red light
// for the agent engine and the page server, since when each runs, and a Restart button for
// each (the owner's click only; /api/oasis/services asks the supervisor, scripts/oasis-supervisor.mjs). Without the
// supervisor (the old two-window launcher) it says how to get it. The red warning when one is down is
// ConnectionWarning's; this is where to act on it. What it shows comes from useServicesView (services-view.ts): the
// supervisor's status as the engine relays it, at once, not a probe of the busy dev server.

import { useEffect, useState } from 'react'
import { KitChip, kitChoose, kitConfirm } from '@/components/ui-kit'
import { INVALID_ENGINE_URL, resolveAgentEngineUrl } from '@/lib/agent-engine-url'
import { idleWaitText, pokeUpdatePolling, startUpdatePolling, useOasisUpdate } from '@/lib/oasis-update-client'
import { ageText, useServicesView, type ServiceView } from './services-view'


const STATE_TEXT: Record<ServiceView['state'], string> = {
  running: 'running',
  starting: 'starting…',
  down: 'down: starting it again shortly',
  stopping: 'restarting…',
  'gave-up': 'down: it crashed five times in ten minutes; Restart tries again',
  unknown: '…',
}

/** Not known now: neither server answers. */
const GREY = '#6b7280'
export const UNREACHABLE_TEXT = 'The Oasis is not running on this computer right now (neither the engine nor the page server answers), so nothing here can restart it. Start it again from its desktop icon, or with node scripts/oasis.mjs start in its folder, then reload this page.'

const clock = (ms: number) => new Date(ms).toTimeString().slice(0, 5)

/** "08:54" today, "Fri 08:54" another day. */
export function sinceText(ms: number, now = Date.now()): string {
  const d = new Date(ms)
  return d.toDateString() === new Date(now).toDateString() ? clock(ms) : `${d.toLocaleDateString('en', { weekday: 'short' })} ${clock(ms)}`
}

/** Green running, amber on its way, red down. */
export function lightColor(state: string | null | undefined): string {
  if (state === 'running') return '#22c55e'
  if (state === 'starting' || state === 'stopping') return '#f59e0b'
  return '#ef4444'
}

export function Light({ color, title }: { color: string; title?: string }) {
  return <span aria-hidden title={title} className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
}

export function ServicesSettings() {
  const { data, slow, error: readError, unreachable } = useServicesView()
  // The supervisor (or its cached status) can report a running engine this page cannot use.
  const invalidEngineUrl = !resolveAgentEngineUrl()
  const [restartError, setError] = useState<string | null>(null)
  const error = restartError || readError
  const [asked, setAsked] = useState<string | null>(null)
  // "Restart when everyone is idle" pressed here: what it still waits for, under this button (the owner, 6 Dec 14:27:
  // it never fired and the only line saying why was in the Upgrade section, not where he pressed).
  useEffect(() => startUpdatePolling(), [])
  const idleRestart = useOasisUpdate(s => s.status?.engine?.idleRestart ?? null)
  const engineWhenIdle = useOasisUpdate(s => s.engineWhenIdle)
  const idleLine = idleWaitText(idleRestart)
  // Why a restart would be refused right now (the update route runs the engine folder check), under the engine row.
  const engineBlocked = useOasisUpdate(s => s.status?.engine?.blocked ?? null)

  const restart = async (service: ServiceView) => {
    // The Oasis's own dialog, not the browser's (the owner, 2026-11-24).
    const page = service.name === 'world'
    // An engine restart ends every agent's process, and with it what runs under it (subagents, a render, an encode):
    // name them first (27 Nov: Tyler's final encode was cut off by a restart).
    let lost = ''
    if (!page) {
      const helpers = await fetch('/api/oasis/services?helpers=1', { cache: 'no-store' }).then(r => r.json()).then(j => j.helpers as Record<string, string[]> | null).catch(() => null)
      const lines = helpers ? Object.entries(helpers).map(([agent, list]) => `${agent}: ${list.join(', ')}`) : []
      lost = lines.length ? ` These are working now and would be stopped: ${lines.join('; ')}.` : ''
    }
    // Work in flight (29 Nov): a third way, the engine restarts itself at the first moment no agent is working.
    if (!page && lost) {
      const choice = await kitChoose({
        title: 'Restart the agent engine? Work would be lost',
        body: `Agents in the middle of a turn are stopped and told to carry on when it is back (about ten seconds).${lost} Or let it restart by itself when everyone is idle.`,
        alternative: 'Restart when everyone is idle',
        confirm: 'Restart now',
        danger: true,
      })
      if (!choice) return
      if (choice === 'alternative') {
        const res = await fetch('/api/oasis/update', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'engine-when-idle' }) }).catch(() => null)
        const answer = res ? await res.json().catch(() => ({})) as { error?: string } : { error: 'the page server did not answer' }
        setError(res?.ok ? null : answer.error || 'The engine did not take "restart when idle"')
        pokeUpdatePolling()
        return
      }
    }
    const ok = (!page && lost) ? true : await kitConfirm({
      title: page ? 'Restart the page server?' : lost ? 'Restart the agent engine? Work would be lost' : 'Restart the agent engine?',
      body: page
        ? 'This window goes blank for about half a minute, then reloads by itself. Agents keep working.'
        : `Agents in the middle of a turn are stopped and told to carry on when it is back (about ten seconds).${lost}`,
      confirm: 'Restart',
      danger: true,
    })
    if (!ok) return
    setAsked(service.name)
    fetch('/api/oasis/services', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ service: service.name }) })
      .then(async res => { if (!res.ok) setError((await res.json().catch(() => ({}))).error || `Restart failed (${res.status})`) })
      .catch(() => { /* the page server's own restart ends this request: expected */ })
      .finally(() => window.setTimeout(() => setAsked(null), 4000))
  }

  return (
    <section data-services-settings>
      <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Oasis services</div>
      {error && !unreachable && <div className="flex items-center gap-2 text-[11px] text-amber-300 mb-1"><Light color={lightColor('down')} />{error}</div>}
      {/* Nothing answers (the owner's install film, 4 Dec 22:06: both servers had died with the installing agent's
          session, the lights stayed green and Restart could reach nobody). A page cannot start a program: say who can. */}
      {unreachable && <div className="flex items-start gap-2 text-[11px] text-amber-300 mb-1" data-services-unreachable><Light color={GREY} /><span>{UNREACHABLE_TEXT}</span></div>}
      {data && data.services.map(service => {
        const offline = service.name === 'engine' && invalidEngineUrl
        const state = offline ? 'offline' : service.state
        return (
          <div key={service.name} className="flex items-center justify-between gap-2 py-1" data-service={service.name} data-service-state={state}>
            <div className="flex min-w-0 items-center gap-2">
              <Light color={unreachable ? GREY : lightColor(state)} />
              <div className="min-w-0">
                <div className="text-sm text-gray-300">{service.label}</div>
                {offline ? <div className="text-[10px] text-amber-300">Offline. {INVALID_ENGINE_URL}</div> : <>
                  <div className={`text-[10px] ${service.state === 'running' ? 'text-gray-500' : 'text-amber-300'}`} title={service.log ? `Log: ${service.log}` : undefined}>
                    {STATE_TEXT[service.state] || service.state}
                    {service.state === 'running' && (service.startedAt || service.since) ? ` since ${sinceText((service.startedAt || service.since)!)}` : ''}
                    {service.bytes ? ` · ${(service.bytes / 1024 ** 3).toFixed(1)} GB` : ''}
                    {data.supervisor ? (service.managed ? ' · no window' : ' · in its own window') : ''}
                    {service.restarts ? ` · restarted ${service.restarts}×` : ''}
                  </div>
                  {service.name === 'engine' && idleLine && (
                    <div className="text-[10px] text-amber-200" data-service-idle-wait>
                      Restarts by itself when everyone is idle: {idleLine}
                      {idleRestart?.helperGraceMin ? ` (helper programs hold it ${idleRestart.helperGraceMin} min at most)` : ''}.
                      <button type="button" className="ml-1 underline" data-service-idle-cancel onClick={() => { void engineWhenIdle(true).then(pokeUpdatePolling) }}>Cancel</button>
                    </div>
                  )}
                  {service.name === 'engine' && engineBlocked && <div className="text-[10px] text-red-200" data-service-engine-blocked>It can&apos;t restart yet: {engineBlocked}.</div>}
                  {service.tired && <div className="text-[10px] text-amber-300" data-service-tired>restart me: {service.tired}. A restart takes about half a minute; a page open on it reloads by itself.</div>}
                </>}
              </div>
            </div>
            <KitChip
              disabled={offline || unreachable || !data.supervisor || asked === service.name || service.state === 'stopping'}
              onClick={() => restart(service)}
              data-service-restart={service.name}
              className="shrink-0"
            >
              {asked === service.name ? 'Restarting…' : 'Restart'}
            </KitChip>
          </div>
        )
      })}
      {/* The third one: this tab itself (the owner, 27 Nov: "what do we call the page itself? The restart would be
          equivalent to hitting F5"; F5 cured a one-to-two-second freeze on E and F that evening). */}
      <div className="flex items-center justify-between gap-2 py-1" data-service="page">
        <div className="flex min-w-0 items-center gap-2">
          <Light color={lightColor('running')} />
          <div className="min-w-0">
            <div className="text-sm text-gray-300">This page</div>
            <div className="text-[10px] text-gray-500">the view in this tab; reload it if it feels slow or stale (the same as F5)</div>
          </div>
        </div>
        <KitChip
          onClick={() => window.location.reload()}
          data-service-restart="page"
          className="shrink-0"
        >
          Reload
        </KitChip>
      </div>
      {data && data.source === 'cache' && <div className="text-[10px] text-gray-500" data-services-age>as last seen, {ageText(data.at)}{slow ? ' · slow to answer' : ''}</div>}
      {!data && !error && <div className="text-[11px] text-gray-500" data-services-waiting>{slow ? 'slow to answer…' : 'reading…'}</div>}
      {data && <div className="text-[10px] text-gray-500 mt-1">
        {data.supervisor
          ? 'The supervisor runs both without windows, keeps their logs in the logs folder of your Oasis and starts one again if it stops.'
          : 'The servers run in windows of their own (the OASIS launcher). Start the Oasis from the "Oasis app" desktop icon to run them hidden and restart them from here.'}
      </div>}
    </section>
  )
}
