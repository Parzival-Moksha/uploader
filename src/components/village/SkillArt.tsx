// A skill's own picture beside its words (the map prints the same one on its node). Nothing for a skill without one.
import { skillArtStyle } from '../../lib/village/skill-art'

export function SkillArt({ id, color, size }: { id: string; color: string; size: number }) {
  const art = skillArtStyle(id)
  if (!art) return null
  return <span aria-hidden data-skill-art={id} className="block shrink-0 rounded-lg border-2" style={{ width: size, height: size, borderColor: color, ...art }} />
}
