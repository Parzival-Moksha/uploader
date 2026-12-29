// What a world a visitor makes themselves starts with on the public demo: plain ground and a light sky, once, at its
// birth. Until 28 Dec it was space with a gate in it, and the friend who got its link stood in nothing.
// Never a changed fallback: a stored world without a ground stays as it is. Only where the server is told so
// (OASIS_NEW_WORLD_GROUND=1, the demo server) and only for a page's own "make a world" (it asks with ground: true):
// an import, an agent's tool or a template can bring a floor of its own, and two floors fight.

export interface NewWorldStart {
  groundPresetId: string
  skyBackgroundId: string
}

/** The same ground a kept world gets (lib/keep/keep-it.ts). */
export const NEW_WORLD_START: NewWorldStart = { groundPresetId: 'grass', skyBackgroundId: 'clear_day' }

export function newWorldStart(asked: unknown): NewWorldStart | undefined {
  return asked === true && process.env.OASIS_NEW_WORLD_GROUND === '1' ? NEW_WORLD_START : undefined
}
