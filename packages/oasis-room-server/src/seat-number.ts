// A seat number per person in a room of the demo, so that people who arrive in the same moment each have a place of
// their own at the landing (Anorakdev, 24 Dec: ten who came together stood inside each other). The smallest number
// nobody in the room has, from 1. A dropped seat keeps its number while it is held. Only where the commons copies are
// set up (commons-copies.ts): any other room server numbers nobody (0), and its pages land as before.
export function freeSeatNumber(taken: Iterable<{ seat: number }>): number {
  const numbers = new Set<number>()
  for (const { seat } of taken) numbers.add(seat)
  let n = 1
  while (numbers.has(n) && n < 255) n += 1
  return n
}
