// How long the craft model may think before it builds (Anorak, 1 Dec 22:04). Measured that night with five prompts
// (a pirate ship, a campfire, a small house, a tree, a robot) on DeepSeek V4.1 Flash: with its default reasoning the
// first piece came after 32-101 s; with reasoning off after 1.3-1.9 s, the whole craft in 6-17 s, about half the
// pieces, every craft still recognisable and whole. A visitor on the deployed Oasis stays about 45 s, so a hosted
// Oasis crafts with reasoning off; the owner's own keeps the model's default (richer crafts, he waits).
// OASIS_CRAFT_REASONING=off|default overrides either way.

import { isHostedOasis } from './oasis-profile'

type EnvLike = Record<string, string | undefined>

/** The extra OpenRouter request fields for a craft: {} (the model's default) or reasoning switched off. */
export function craftReasoningFields(env: EnvLike = process.env): { reasoning?: { enabled: false } } {
  const set = env.OASIS_CRAFT_REASONING?.trim().toLowerCase()
  if (set === 'off') return { reasoning: { enabled: false } }
  if (set === 'default' || set === 'on') return {}
  return isHostedOasis(env) ? { reasoning: { enabled: false } } : {}
}
