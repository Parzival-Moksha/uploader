'use client'

// ░▒▓ ONLINE COMPANIONS DEFAULT — Settings > Agents: default companion rule across local & online worlds ▓▒░
// Unifies the old "Agents live in one world / Agents come with me" and "Follow across worlds" rule into one clear
// default: either only agents with "Follow me" on travel with you across local and online worlds (default), or
// everyone comes along (subject to online room caps: 8 in your own online world, 4 as a guest).

import { useState } from 'react'
import { KitButton, KitTabs } from '@/components/ui-kit'
import { useOasisStore } from '../../store/oasisStore'
import { isStageWorldName } from '../../lib/village/village-stage'
import { showNotice } from '../forge/GlobalNotice'
import { currentVillageWorld, getVillageHomesFile, setVillageWorld } from './village-homes'
import { useVillageWorldsVersion, villageHomeWorld, villageWorldName } from './village-worlds'
import { VILLAGE_EVERYWHERE } from '../../lib/village/village-worlds'

type Mode = 'one' | 'with'

export function VillageWorldRow() {
  useVillageWorldsVersion()
  const [busy, setBusy] = useState(false)
  const worldName = useOasisStore(s => s.worldRegistry.find(entry => entry.id === (s.viewingWorldId || s.activeWorldId))?.name || '')
  const village = getVillageHomesFile().villageWorld
  // Unset is followers-only too (each agent stays in its home world); "with" brings everyone along.
  const mode: Mode = village === VILLAGE_EVERYWHERE ? 'with' : 'one'
  const here = currentVillageWorld()
  const hereIsStage = !here || isStageWorldName(worldName)
  const save = (world: string) => {
    setBusy(true)
    setVillageWorld(world)
      .catch(error => showNotice(`Could not change it: ${error instanceof Error ? error.message : String(error)}`, 'error'))
      .finally(() => setBusy(false))
  }
  const choose = (next: Mode) => {
    if (busy || next === mode) return
    if (next === 'with') { save(VILLAGE_EVERYWHERE); return }
    const world = villageHomeWorld() ?? (hereIsStage ? null : here)
    if (!world) { showNotice('Go to the world they should live in first.', 'warn', { hint: true }); return }
    save(world)
  }
  const elsewhere = mode === 'one' && village && village !== here && !hereIsStage
  return (
    <div className="py-1" data-online-companions-default={mode} data-village-world={village === VILLAGE_EVERYWHERE ? 'with-me' : village || 'one'}>
      <KitTabs<Mode>
        tabs={[
          { id: 'one', label: 'Followers only', title: 'Each agent stays in its home world; agents with Follow me on join you across local and online worlds' },
          { id: 'with', label: 'Bring everyone', title: 'Everyone follows you across local worlds and joins online worlds up to the room cap' },
        ]}
        active={mode}
        onChange={choose}
      />
      <div className="kit-hint mt-1.5">
        {mode === 'with'
          ? 'Everyone appears wherever you go locally; online worlds bring up to 8 companions in your own world (4 as a guest), followers first.'
          : `Agents live in ${village ? villageWorldName(village) : 'their home world'}. Those set to follow across worlds join you in other local and online worlds (up to 8 in your own online world, 4 as a guest); turning Follow me on in an agent's panel includes it.`}
      </div>
      {elsewhere && (
        <div className="mt-2">
          <KitButton
            onClick={() => { if (!busy && here) save(here) }}
            title={`Move agents without a home of their own from ${villageWorldName(village)} to ${worldName || 'this world'}`}
          >
            Move village home to {worldName || 'this world'}
          </KitButton>
        </div>
      )}
    </div>
  )
}
