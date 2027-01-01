'use client'

import { useCachedJson } from '../../lib/cached-json'
import type { AcademySkill, AcademyTraineeView } from '../../lib/village/village-academy'

/** Your own level and XP, and how many skills your Oasis has. */
export function AcademyProfileProgress({ trainee, skills }: {
  trainee: AcademyTraineeView | null
  skills: readonly AcademySkill[]
}) {
  const profile = useCachedJson<{ xp: number; level: number }>('/api/profile', 30_000)
  const done = skills.filter(skill => trainee?.skills[skill.id]?.state === 'verified').length
  return (
    <span data-academy-profile className="flex flex-wrap items-baseline gap-1.5">
      {profile && <span className="whitespace-nowrap font-bold">Level {profile.level} · {profile.xp} XP</span>}
      {trainee && <span className="whitespace-nowrap opacity-75">{done} of {skills.length} skills</span>}
    </span>
  )
}
