// ░▒▓ LOCAL ACADEMY PLAY — Agent 101 and the four little games on the local Oasis ▓▒░
// Browser-only play state for the five self-contained lessons in AcademyPlay.tsx:
//   agent101 (Build your first agent) + firstfilm, firstposter, firstaudit, firstmatch.
// Strictly excludes body (secret door) and firstapp (first app), which run AI-written HTML in a frame
// and wait for Hacker's local-origin review before ever mounting on the local address.
// Progress stays strictly in browser storage and never marks a skill on any of the owner's real agents.

import { ACADEMY_PLAY_TITLES } from './academy-play'
import { HOSTED_ACADEMY_CONTENT, buildHostedTraineeView } from './hosted-academy'
import {
  LOCAL_GAME_IDS,
  LOCAL_PLAY_IDS,
  isLocalAcademyPlay,
  isLocalGame,
  nextLocalPlayInvite,
  orderedLocalGames,
  type LocalGameId,
  type LocalPlayId,
} from './local-academy-play-ids'
import {
  ACADEMY_AGENTS,
  nodeLook,
  type AcademyContent,
  type AcademyNodeLook,
  type AcademySkill,
  type AcademyTraineeView,
} from './village-academy'

export {
  LOCAL_GAME_IDS,
  LOCAL_PLAY_IDS,
  isLocalAcademyPlay,
  isLocalGame,
  nextLocalPlayInvite,
  orderedLocalGames,
  type LocalGameId,
  type LocalPlayId,
}

const LOCAL_PLAY_BY_ID = new Map<LocalPlayId, AcademySkill>(
  LOCAL_PLAY_IDS
    .map(id => HOSTED_ACADEMY_CONTENT.skills.find(skill => skill.id === id))
    .filter((skill): skill is AcademySkill => Boolean(skill))
    .map(skill => [skill.id as LocalPlayId, skill]),
)

/** Browser-practice XP per local game: finishing all five totals 100 XP and reaches Apprentice in any order. */
const LOCAL_PLAY_XP: Record<LocalPlayId, number> = {
  agent101: 20,
  firstfilm: 20,
  firstposter: 20,
  firstaudit: 20,
  firstmatch: 20,
}

export const LOCAL_PLAY_SKILLS: readonly AcademySkill[] = LOCAL_PLAY_IDS
  .map(id => LOCAL_PLAY_BY_ID.get(id))
  .filter((skill): skill is AcademySkill => Boolean(skill))
  .map(skill => ({ ...skill, xp: LOCAL_PLAY_XP[skill.id as LocalPlayId] ?? skill.xp }))

/** Browser-only practice XP for AcademyPlay (all five together reach Apprentice at 100 XP). */
export function localPlayXp(skillId: LocalPlayId): number {
  return LOCAL_PLAY_XP[skillId] ?? LOCAL_PLAY_BY_ID.get(skillId)?.xp ?? 20
}

/**
 * Add the safe playable skills onto the local skill map for any lane that map already shows
 * (core + matching agent lanes). Never adds firstapp or mutates the server content object.
 */
export function withLocalPlaySkills(content: AcademyContent | null): AcademyContent | null {
  if (!content) return null
  const existingIds = new Set(content.skills.map(skill => skill.id))
  const existingLanes = new Set<string>([
    ...content.lanes.map(lane => lane.id),
    ...content.skills.map(skill => skill.lane),
  ])
  const additions = LOCAL_PLAY_SKILLS.filter(
    skill => !existingIds.has(skill.id) && (skill.lane === 'core' || existingLanes.has(skill.lane)),
  )
  if (additions.length === 0) return content
  return { ...content, skills: [...content.skills, ...additions] }
}

/**
 * Resolve the skill for an open local sheet: server set first, else one of the five safe
 * local playable lessons (so "Next game" works seamlessly even from the 30-skill starter set).
 */
export function resolveLocalSheetSkill(content: AcademyContent | null, skillId: string | null): AcademySkill | null {
  if (!skillId) return null
  const fromContent = content?.skills.find(skill => skill.id === skillId)
  if (fromContent) return fromContent
  return isLocalAcademyPlay(skillId) ? LOCAL_PLAY_BY_ID.get(skillId) ?? null : null
}

/** Browser-only trainee view for AcademyPlay's progress bar. Never linked to any real agent. */
export function localPlayBrowserTrainee(
  played: ReadonlySet<string>,
  levels = HOSTED_ACADEMY_CONTENT.levels,
): AcademyTraineeView {
  return buildHostedTraineeView(played, { skills: [...LOCAL_PLAY_SKILLS], levels })
}

/**
 * Visual look on the local wheel:
 * - Non-playable skills always follow the real agent (`nodeLook`).
 * - The four client-only games reflect browser practice (`played`) since real agents never hold them.
 * - Agent 101 follows the real agent when one is picked, and reflects browser practice when no agent is picked.
 */
export function localPlayNodeLook(
  trainee: AcademyTraineeView | null,
  skill: AcademySkill,
  played: ReadonlySet<string>,
): AcademyNodeLook {
  if (isLocalGame(skill.id)) return played.has(skill.id) ? 'verified' : 'available'
  if (skill.id === 'agent101' && !trainee) return played.has('agent101') ? 'verified' : 'available'
  return nodeLook(trainee, skill)
}

/** Unplayed safe games formatted for AcademyPlay's `paths` prop (drives the primary "Next game" button). */
export function localPlayPaths(
  currentId: LocalPlayId,
  played: ReadonlySet<string>,
  preferredLane: string | null,
  onOpen: (skillId: LocalPlayId) => void,
): Array<{ lane: string; name: string; what: string; skillId: LocalGameId; open: () => void }> {
  return orderedLocalGames(preferredLane)
    .filter(id => id !== currentId && !played.has(id))
    .map(id => {
      const skill = LOCAL_PLAY_BY_ID.get(id)!
      const agent = ACADEMY_AGENTS.find(item => item.lane === skill.lane)
      return {
        lane: skill.lane,
        name: agent?.name ?? skill.name,
        what: agent?.what ?? skill.what,
        skillId: id,
        open: () => onOpen(id),
      }
    })
}

/** What "Next:" opens after finishing Agent 101 (or all four games) locally. */
export function localPlayNext(
  currentId: LocalPlayId,
  played: ReadonlySet<string>,
  preferredLane: string | null,
  onOpen: (skillId: LocalPlayId) => void,
): { title: string; open: () => void } | null {
  if (currentId === 'agent101') {
    const target = orderedLocalGames(preferredLane).find(id => !played.has(id))
    return target ? { title: ACADEMY_PLAY_TITLES[target].title, open: () => onOpen(target) } : null
  }
  if (!played.has('agent101')) {
    return { title: ACADEMY_PLAY_TITLES.agent101.title, open: () => onOpen('agent101') }
  }
  return null
}
