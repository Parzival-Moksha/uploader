// What a world made from the page starts with: plain ground and a light sky, once, at its birth. Until 28 Dec it was
// space with a gate in it, and the friend who got its link stood in nothing. Since 1 Jan 2027 the ground grid is gone,
// so on every Oasis, the demo or one's own, a new world needs a floor of its own (the owner's order, point 1).
// Never a changed fallback: a stored world without a ground stays as it is (some float on purpose). And only for a
// page's own "make a world" (it asks with ground: true): an import, an agent's tool or a template can bring a floor of
// its own, and two floors fight.

export interface NewWorldStart {
  groundPresetId: string
  skyBackgroundId: string
}

/** The same ground a kept world gets (lib/keep/keep-it.ts). */
export const NEW_WORLD_START: NewWorldStart = { groundPresetId: 'grass', skyBackgroundId: 'clear_day' }

export function newWorldStart(asked: unknown): NewWorldStart | undefined {
  return asked === true ? NEW_WORLD_START : undefined
}
