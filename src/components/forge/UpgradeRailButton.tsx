'use client'

// The rail's Build / Update button (the owner, 27 Nov & 23 Dec: "it should be build. and when its built, update"):
//   commits wait            "Build · 39 newer"            a press starts the build beside the running copy
//   building / proving      "Building · ..."              not pulsing; nothing to press
//   a proven copy waits     "Update · ready"              pulsing; a press swaps and reloads
//   swapping                "Updating · back in seconds"  disabled while the new copy takes over
//   it failed               "Build failed · ..."          red; the title says why; a press tries the build again
//   same copy ready         "Restart · same version"      reloads on the same version
// Nothing waiting (up to date) or no update route (the hosted Oasis, an older copy): no button.

import { useEffect } from 'react'

import { GameMenuButton } from '@/components/forge/GameMenuButton'
import { pokeUpdatePolling, startUpdatePolling, upgradeReady, useOasisUpdate, type OasisUpdateStatus } from '@/lib/oasis-update-client'

/** A line break for the tooltip (the browser shows each line). */
const NL = String.fromCharCode(10)

const hhmm = (t: string | number | null | undefined): string | null => {
  if (t === null || t === undefined || t === '') return null
  const d = new Date(t)
  return Number.isNaN(d.getTime()) ? null : d.toTimeString().slice(0, 5)
}

/**
 * What the button means, as its tooltip only: three short lines, never drawn over the world (the owner, 1 Dec 21:33:
 * the line under it sat in the middle of his screen, "it needs to get deleted"). Running / now / not built yet.
 */
const STAGES = ['waiting', 'building', 'checking', 'ready'] as const
const STAGE_WORD: Record<(typeof STAGES)[number], string> = { waiting: 'waiting', building: 'building', checking: 'checking', ready: 'ready' }

/**
 * The build's progress inside the button's own small line (the owner, 1 Dec: a progress bar while a build runs;
 * Citizens' stage, 61407a7c): four steps as a strip, then the step's word, e.g. '▰▰▱▱ building'. Inside the button,
 * so nothing is placed over the world. Builds started before the stage existed fall back to the phase.
 */
export function buildProgress(status: OasisUpdateStatus): string {
  // A stage word outside the four (a newer route) falls back to the phase, never 'undefined' (Merge Goat's nit).
  const fromPhase = status.phase === 'proving' ? 'checking' : status.phase === 'building' ? 'building' : 'waiting'
  const stage = status.stage && (STAGES as readonly string[]).includes(status.stage) ? status.stage : fromPhase
  const at = Math.max(0, STAGES.indexOf(stage))
  return `${'▰'.repeat(at + 1)}${'▱'.repeat(STAGES.length - at - 1)} ${STAGE_WORD[stage]}`
}

/**
 * The ready copy is the one already running (same commit, or built no later than it): pressing only restarts the page,
 * so the button says RESTART, not Upgrade (the owner, 3 Dec: "from upgrade, it goes to restart").
 */
export function upgradeIsRestart(status: OasisUpdateStatus): boolean {
  const ready = status.ready, running = status.running
  if (!ready) return false
  if (ready.commit && running?.commit) return ready.commit === running.commit
  const r = ready.at ? Date.parse(ready.at) : NaN, n = running?.at ? Date.parse(running.at) : NaN
  return Number.isFinite(r) && Number.isFinite(n) && r <= n
}

export function upgradeTooltip(status: OasisUpdateStatus, state: 'ready' | 'switching' | 'building' | 'failed' | 'newer'): string {
  const run = hhmm(status.running?.at)
  const lines = [run ? `Running: build from ${run}` : 'Running: the build you started']
  if (state === 'switching') lines.push('Updating now: back in about 15 s')
  else if (state === 'ready') { const at = hhmm(status.ready?.at); lines.push(`Ready: build from ${at ?? 'just now'}, press Update (~15 s)`) }
  else if (state === 'building') {
    const at = hhmm(status.startedAt)
    lines.push(status.stage === 'waiting' ? `Waiting for another job${status.step && /cool/.test(status.step) ? ' (the laptop cools first)' : ''}` : `${status.stage === 'checking' ? 'Checking the new build' : 'Building now'}${at ? `, started ${at}` : ''}`)
  }
  else if (state === 'failed') lines.push('Last build failed: Settings > Misc says why')
  else if (state === 'newer') lines.push('Press Build to build beside the running copy')
  const n = status.unbuilt ?? status.newer?.count ?? 0
  if (n > 0 && state !== 'switching') lines.push(`${n} newer change${n === 1 ? '' : 's'}, not built yet`)
  return lines.join(NL)
}

export function UpgradeRailButton() {
  const status = useOasisUpdate(s => s.status)
  const local = useOasisUpdate(s => s.local)
  const localError = useOasisUpdate(s => s.localError)
  const switchNow = useOasisUpdate(s => s.switchNow)
  const build = useOasisUpdate(s => s.build)
  useEffect(() => startUpdatePolling(), [])

  if (!status) return null
  const ready = upgradeReady(status)
  const switching = local === 'switching' || status.phase === 'swapping'
  const building = local === 'starting' || status.phase === 'building' || status.phase === 'proving'
  const failed = (local === 'failed' && localError) || (status.phase === 'failed' && status.error) || ''
  const count = status.newer?.count ?? 0

  // Nothing newer to switch to: it only restarts the page (the agent engine has its own restart).
  // Only with a ready copy to switch to (the switch needs one: with none it ends as a failed upgrade).
  if (!switching && !building && !failed && status.phase === 'ready' && status.ready && upgradeIsRestart(status)) {
    return (
      <GameMenuButton
        label="Restart"
        sublabel="same version"
        accent="#94a3b8"
        aria-label="Restart the page on the version you already run"
        title={`${upgradeTooltip(status, 'ready').split(NL)[0]}${NL}Restart: the page reloads on the same version (about 15 s). The agent engine restarts on its own, from Settings > Misc.`}
        data-rail-button="upgrade"
        data-upgrade-state="restart"
        onClick={() => { void switchNow() }}
      />
    )
  }
  if (ready || switching) {
    return (
      <GameMenuButton
        label={switching ? 'Updating' : 'Update'}
        sublabel={switching ? 'back in seconds' : 'ready'}
        accent="#34D399"
        active={!switching}
        disabled={switching}
        aria-label={switching ? 'Updating to the new version' : 'Update ready: switch to the new version'}
        title={upgradeTooltip(status, switching ? 'switching' : 'ready')}
        data-rail-button="upgrade"
        data-upgrade-state={switching ? 'switching' : 'ready'}
        className={switching ? '' : 'animate-pulse'}
        onClick={() => { if (!switching) void switchNow() }}
      />
    )
  }
  if (building) {
    return (
      <GameMenuButton
        label="Building"
        sublabel={buildProgress(status)}
        accent="#7DD3FC"
        disabled
        aria-label="The new version is being built beside the one you run"
        title={upgradeTooltip(status, 'building')}
        data-rail-button="upgrade"
        data-upgrade-state="building"
      />
    )
  }
  if (failed) {
    return (
      <GameMenuButton
        label="Build failed"
        sublabel={count ? 'press to try again' : 'see Settings'}
        accent="#F87171"
        aria-label="The build failed"
        title={`${upgradeTooltip(status, 'failed')}${NL}${failed}`}
        data-rail-button="upgrade"
        data-upgrade-state="failed"
        onClick={() => { if (count) void build().then(pokeUpdatePolling) }}
      />
    )
  }
  if (count > 0 && !status.busy) {
    return (
      <GameMenuButton
        label="Build"
        sublabel={`${count} newer`}
        accent="#7DD3FC"
        aria-label={`Build: ${count} newer ${count === 1 ? 'commit' : 'commits'}`}
        title={upgradeTooltip(status, 'newer')}
        data-rail-button="upgrade"
        data-upgrade-state="newer"
        onClick={() => { void build().then(pokeUpdatePolling) }}
      />
    )
  }
  return null
}
