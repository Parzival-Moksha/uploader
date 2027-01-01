'use client'

// ░▒▓ COME WHEN DONE (UI) — the switch under an agent's composer, and the strip of who is on the way ▓▒░
// The owner, 25 Nov: "tell agents: this is important, come to me when you're finished with X, and they would come."
// The switch: "come to me when this is done" (his words in a message turn it on too); the agent's next finished
// turn walks it to him, in whatever world he is, and the switch is off again. The strip: who is on the way to him
// and why: a click opens its thread, its own ✕ waves it off (it goes back). Rules and file: village-come.ts, lib/village/come-when-done.ts.
// Built from the shared kit (Hipster's); no colours of its own on kit parts.

import { useSyncExternalStore } from 'react'
import { KitChip, KitToggle } from '@/components/ui-kit'
import { useOasisStore } from '../../store/oasisStore'
import { clearVillageComing, comeWhenDoneWhat, getVillageComeVersion, isComeSwitchOn, isComeWhenDoneAsked, setComeSwitch, subscribeVillageCome, villageComingList } from './village-come'
import { focusVillageAgent } from './village-actions'

/** Under the composer, next to "urgent". */
export function ComeWhenDoneToggle({ agentId }: { agentId: string }) {
  const agent = useOasisStore(s => s.agentEngine.agents[agentId])
  useSyncExternalStore(subscribeVillageCome, getVillageComeVersion, () => 0)
  if (!agent) return null
  const key = agent.identity || agent.sessionId || agentId
  const asked = isComeWhenDoneAsked(key)
  // On for an agent that is with him by its role (a video it brought, something it came to tell him) until he unchecks it.
  const on = isComeSwitchOn(agent)
  const what = comeWhenDoneWhat(key)
  return (
    <span title={asked
      ? `When its turn ends with ${what ? `"${what}"` : 'this'} done, it walks to you wherever you are and says its line there.`
      : on
        ? 'It stays with you. Uncheck this and close its panel, and it goes back (with a video: never back for that one).'
        : 'Come to me when this is done: its next finished turn walks it to you (also: say "come to me when you\'re done with ...")'}
    >
      <KitToggle checked={on} onChange={next => setComeSwitch(agent, next)} label="come to me when done" data-come-when-done={on ? 'on' : 'off'} />
    </span>
  )
}

/**
 * Who is on the way to him (or waits in front of him). Each banner does what it looks like (the owner's friend, 6 Dec:
 * "Prophet is coming. The RSI Benchmark Scene." — "click it and look? Nothing happened at all"; Anorak 7 Dec: a banner
 * does what it says on click or has no click look): its words open that agent's thread, where what it brings is; its
 * own ✕ waves it off (it goes back). Nothing when nobody is.
 */
export function VillageComingStrip() {
  useSyncExternalStore(subscribeVillageCome, getVillageComeVersion, () => 0)
  const agents = useOasisStore(s => s.agentEngine.agents)
  const list = villageComingList()
    .map(([key, trip]) => {
      const entry = Object.values(agents).find(agent => agent && (agent.identity || agent.sessionId || agent.id) === key)
      return entry ? { key, trip, id: entry.id, name: entry.name || 'An agent' } : null
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
  if (!list.length) return null
  return (
    <div data-village-coming className="pointer-events-auto fixed left-1/2 top-14 z-[30] flex max-w-[92vw] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 max-[700px]:left-[116px] max-[700px]:right-2 max-[700px]:top-2 max-[700px]:max-w-none max-[700px]:translate-x-0 max-[700px]:justify-start">
      {list.map(({ key, trip, id, name }) => (
        <span key={key} data-coming={key} className="inline-flex max-w-full items-center gap-0.5">
          <KitChip
            data-coming-open={key}
            className="max-w-full truncate"
            onClick={() => focusVillageAgent(id)}
            title={`${name} is coming to you${trip.by === 'agent' ? ' (by itself)' : ' (you asked)'}: ${trip.why}. Click to open its thread and see what it brings.`}
          >
            {name} is coming: {trip.why}
          </KitChip>
          <KitChip data-coming-wave={key} aria-label={`Wave ${name} off`} onClick={() => clearVillageComing(key)} title={`Wave ${name} off: it goes back.`}>
            <span aria-hidden>✕</span>
          </KitChip>
        </span>
      ))}
    </div>
  )
}
