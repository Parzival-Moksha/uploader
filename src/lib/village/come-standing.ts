// ░▒▓ THE SWITCH THAT KEEPS AN AGENT BY HIM — 'come to me when done', standing (the owner, 6 Dec) ▓▒░
// "Come to me when done, that button that already exists, actually be green, if you already know that that's what you
// do because you're that kind of agent ... You go when I uncheck the Come to me when done and I close the agent panel.
// That's when you walk away from me ... the best for all agents who want to talk to me and have important shit to tell
// me." A visit: a video agent following him with its video (engine: snapshot.comes, Citizens), or an agent that came to
// him by itself. During a visit the switch is on unless he unchecked it for THAT visit; the agent leaves only when the
// switch is off AND he closes its panel. Pure: tested (come-standing.test.ts).

export interface VisitAgent {
  /** The engine says this agent comes to him by its role (Citizens, 6 Dec); undefined on an engine without the field. */
  comes?: boolean | null
  watch?: { id: string; state: string } | null
}

export interface VisitTrip { at: number; by: 'owner' | 'agent' }

/** The visit it is on now, as a token ('watch:<id>' or 'come:<ms>'), or null when it is not visiting him. */
export function visitToken(agent: VisitAgent, trip: VisitTrip | null | undefined): string | null {
  // Following him with its video: a visit unless the engine says this agent does not come by role.
  if (agent.watch?.state === 'following' && agent.comes !== false) return `watch:${agent.watch.id}`
  // It came by itself with something to tell him.
  if (trip && trip.by === 'agent') return `come:${trip.at}`
  return null
}

/** Is the switch on: he asked it ('come to me when this is done'), or it visits him and he did not uncheck this visit. */
export function comeSwitchOn(asked: boolean, token: string | null, letGo: string | null | undefined): boolean {
  return asked || (token !== null && letGo !== token)
}

/**
 * He closed its panel: with the switch on it stays; with it off it goes back (its trip clears) and, when it was
 * following him with a video, the engine lets it go for good (watchRelease).
 */
export function onPanelClosed(switchOn: boolean, following: boolean): { clearTrip: boolean; release: boolean } {
  if (switchOn) return { clearTrip: false, release: false }
  return { clearTrip: true, release: following }
}
