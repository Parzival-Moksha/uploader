// A short number per room of a world, one a friend can say out loud ("come to room 3"; the owner, 28 Nov, on two
// friends landing in different rooms of the commons). The smallest free number from 1, given back when the room
// closes. One room-server process holds every room, so a plain map is enough and two rooms never share a number.
const inUse = new Map<string, Set<number>>()

export function takeRoomNumber(worldId: string): number {
  let numbers = inUse.get(worldId)
  if (!numbers) {
    numbers = new Set()
    inUse.set(worldId, numbers)
  }
  let n = 1
  while (numbers.has(n)) n += 1
  numbers.add(n)
  return n
}

export function freeRoomNumber(worldId: string, n: number): void {
  const numbers = inUse.get(worldId)
  if (!numbers) return
  numbers.delete(n)
  if (numbers.size === 0) inUse.delete(worldId)
}

export interface WorldRoomListing {
  roomId: string
  number: number
  here: number
  seats: number
}

/** A world's rooms from the matchmaker's listings, by number (what GET /world-rooms answers). */
export function worldRoomsFromListings(
  listings: Array<{ roomId: string; clients: number; maxClients: number; metadata?: unknown }>,
  worldId: string,
): WorldRoomListing[] {
  return listings
    .filter(listing => (listing.metadata as { worldId?: string } | undefined)?.worldId === worldId)
    .map(listing => ({
      roomId: listing.roomId,
      number: Number((listing.metadata as { roomNumber?: number }).roomNumber) || 0,
      here: listing.clients,
      seats: listing.maxClients,
    }))
    .sort((a, b) => a.number - b.number)
}
