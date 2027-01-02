import { skillNeeds, subscribeSkillNeeds } from '../village/academy-store'
import { STUDIO_STATIONS } from '../../lib/studio/studio-ids'
import { setStudioSkillNeeds, type SkillNeeds } from '../../lib/studio/studio-locks'

/** Local machine checks never run for a hosted visitor. Unknown needs leave stations usable. */
export function startStudioSkillNeedsFeed(hosted: boolean): (() => void) | undefined {
  if (hosted) {
    setStudioSkillNeeds(null)
    return
  }
  const feed = () => {
    const map: Record<string, SkillNeeds> = {}
    for (const station of STUDIO_STATIONS) {
      if (!station.skill) continue
      const answer = skillNeeds(station.skill)
      if (answer) map[station.skill] = { met: answer.met, ...(answer.missing ? { why: answer.missing } : {}), ...(answer.setup ? { setup: answer.setup } : {}), ...(answer.notice ? { notice: answer.notice } : {}) }
    }
    setStudioSkillNeeds(map)
  }
  feed()
  const stop = subscribeSkillNeeds(feed)
  return () => { stop(); setStudioSkillNeeds(null) }
}
