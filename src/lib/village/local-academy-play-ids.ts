// ░▒▓ LOCAL ACADEMY PLAY IDS — zero-dependency allowlist & banner invites for the local Oasis ▓▒░
// Kept free of catalog/UI imports so Scene.tsx, academy-store.ts, VillageAcademyReader.tsx, and
// AcademyGuide.tsx never pull academy-public-catalog.json, academy-sample.ts, or AcademyPlay.tsx
// into the initial startup bundle.

/** The four self-contained two-minute games (no AI chat, no pasted HTML, no iframe). */
export const LOCAL_GAME_IDS = ['firstfilm', 'firstposter', 'firstaudit', 'firstmatch'] as const
export type LocalGameId = (typeof LOCAL_GAME_IDS)[number]

/** The five safe lessons allowed to mount AcademyPlay locally in this step (excludes body and firstapp). */
export const LOCAL_PLAY_IDS = ['agent101', ...LOCAL_GAME_IDS] as const
export type LocalPlayId = (typeof LOCAL_PLAY_IDS)[number]

const LOCAL_GAME_META: Record<LocalGameId, { lane: string; title: string; invite: string }> = {
  firstfilm: { lane: 'tyler', title: 'Direct a rescue film', invite: 'Direct a seven-second film with Tyler.' },
  firstposter: { lane: 'creator', title: 'Design a moon race poster', invite: 'Design your first poster with Creator.' },
  firstaudit: { lane: 'sally', title: 'Catch the double scan', invite: 'Catch the double scan with Sally.' },
  firstmatch: { lane: 'sales', title: 'Light the night market', invite: 'Find a customer at the night market.' },
}

/** Ordered list of all five safe playable games for the persistent Games menu (zero catalog/UI imports). */
export const LOCAL_PLAY_LIST: ReadonlyArray<{ id: LocalPlayId; title: string; lane: string }> = [
  { id: 'agent101', title: 'Build your first agent', lane: 'core' },
  { id: 'firstfilm', title: LOCAL_GAME_META.firstfilm.title, lane: LOCAL_GAME_META.firstfilm.lane },
  { id: 'firstposter', title: LOCAL_GAME_META.firstposter.title, lane: LOCAL_GAME_META.firstposter.lane },
  { id: 'firstaudit', title: LOCAL_GAME_META.firstaudit.title, lane: LOCAL_GAME_META.firstaudit.lane },
  { id: 'firstmatch', title: LOCAL_GAME_META.firstmatch.title, lane: LOCAL_GAME_META.firstmatch.lane },
]

export function isLocalGame(skillId: string): skillId is LocalGameId {
  return (LOCAL_GAME_IDS as readonly string[]).includes(skillId)
}

export function isLocalAcademyPlay(skillId: string): skillId is LocalPlayId {
  return (LOCAL_PLAY_IDS as readonly string[]).includes(skillId)
}

/** Order the four local games with the picked agent's game first. */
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
  if (!played.has('agent101')) {
    return {
      id: 'agent101',
      title: 'Build your first agent',
      invite: 'No agent yet? Play: build your first agent (four parts, one minute).',
      inviteWithAgents: 'New here? Play: build your first agent. Or pick one of your agents above.',
      button: 'Play',
    }
  }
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
