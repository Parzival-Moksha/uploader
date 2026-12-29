// A gift button (lib/spatial-web.ts, action 'gift') is pressed in the store; the hands are the carry's
// (components/forge/CarryObject.tsx), which imports the store. This is the wire between them.
let giver: ((patternId: string) => boolean) | null = null

export function setGiftGiver(fn: ((patternId: string) => boolean) | null): void { giver = fn }
/** Puts a copy of the crafted thing with this id into the player's hands. True when they hold that gift now. */
export function giveGift(patternId: string): boolean { return giver?.(patternId) ?? false }
