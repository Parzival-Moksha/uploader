// ░▒▓ LOCAL ACADEMY PLAY IDS — zero-dependency allowlist & banner invites for the local Oasis ▓▒░
// Kept free of catalog/UI imports so Scene.tsx, academy-store.ts, VillageAcademyReader.tsx, and
// AcademyGuide.tsx never pull academy-public-catalog.json, academy-sample.ts, or AcademyPlay.tsx
// into the initial startup bundle.

/** The four self-contained two-minute games (no AI chat, no pasted HTML, no iframe). */
export const LOCAL_GAME_IDS = ['firstaudit', 'firstmatch'] as const
export type LocalGameId = (typeof LOCAL_GAME_IDS)[number]

/** The five safe lessons allowed to mount AcademyPlay locally in this step (excludes body and firstapp). */
export const LOCAL_PLAY_IDS = LOCAL_GAME_IDS
export type LocalPlayId = (typeof LOCAL_PLAY_IDS)[number]

const LOCAL_GAME_META: Record<LocalGameId, { lane: string; title: string; invite: string }> = {
  firstaudit: { lane: 'sally', title: 'Catch the double scan', invite: 'Catch the double scan with Sally.' },
  firstmatch: { lane: 'sales', title: 'Light the night market', invite: 'Find a customer at the night market.' },
}

/** Ordered list of both safe playable games for the persistent Games menu (zero catalog/UI imports). */
export const LOCAL_PLAY_LIST: ReadonlyArray<{ id: LocalPlayId; title: string; lane: string }> = [
  { id: 'firstaudit', title: LOCAL_GAME_META.firstaudit.title, lane: LOCAL_GAME_META.firstaudit.lane },
  { id: 'firstmatch', title: LOCAL_GAME_META.firstmatch.title, lane: LOCAL_GAME_META.firstmatch.lane },
]

export function isLocalGame(skillId: string): skillId is LocalGameId {
  return (LOCAL_GAME_IDS as readonly string[]).includes(skillId)
}

export function isLocalAcademyPlay(skillId: string): skillId is LocalPlayId {
  return (LOCAL_PLAY_IDS as readonly string[]).includes(skillId)
}

/** Order the two local games with the picked agent's game first. */
export function orderedLocalGames(preferredLane: string | null): LocalGameId[] {
  if (!preferredLane) return [...LOCAL_GAME_IDS]
  const match = LOCAL_GAME_IDS.find(id => LOCAL_GAME_META[id].lane === preferredLane)
  return match ? [match, ...LOCAL_GAME_IDS.filter(id => id !== match)] : [...LOCAL_GAME_IDS]
}

/** One-click play invite for the map banner when no agent is picked yet. */
export function nextLocalPlayInvite(
  played: ReadonlySet<string>,
  preferredLane: string | null,
): { id: LocalPlayId; title: string; invite: string; inviteWithAgents: string; button: string } | null {
  const nextGame = orderedLocalGames(preferredLane).find(id => !played.has(id))
  if (!nextGame) return null
  const meta = LOCAL_GAME_META[nextGame]
  return {
    id: nextGame,
    title: meta.title,
    invite: `Play without an agent: ${meta.invite}`,
    inviteWithAgents: `Play: ${meta.title.toLowerCase()}. Or pick one of your agents above.`,
    button: 'Play',
  }
}
