// A panel the Oasis opened by itself (the empty village's Agents list with its one invitation) is a suggestion, not
// something the person chose (Anorak, 1 Dec, Hustler's newcomer trap: a newcomer never opened that list and cannot
// know it holds the keys). It closes once they walk more than a few metres from where it opened, or go to another
// world. A panel the person opened stays as long as they want. Pure.

/** How far (metres, on the ground) the person walks before a panel that opened by itself folds away. */
export const SELF_OPENED_WALK_M = 4

export interface SelfOpenedAnchor { position: [number, number, number] | null; world: string | null }

export function selfOpenedPanelShouldClose(anchor: SelfOpenedAnchor, now: SelfOpenedAnchor, walk = SELF_OPENED_WALK_M): boolean {
  if (anchor.world !== null && now.world !== null && anchor.world !== now.world) return true
  if (!anchor.position || !now.position) return false
  return Math.hypot(now.position[0] - anchor.position[0], now.position[2] - anchor.position[2]) > walk
}

/** First quests whose hint says to use the Agents list: while one is current the list never folds (Anorak, 1 Dec). */
const QUESTS_USING_AGENTS_LIST = new Set<string>(['summon-agent', 'bring-session'])
export function questPointsAtAgentsList(currentQuest: string | null | undefined): boolean {
  return QUESTS_USING_AGENTS_LIST.has(currentQuest ?? '')
}
