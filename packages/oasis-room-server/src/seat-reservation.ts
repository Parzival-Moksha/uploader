// How long a seat waits for its phone (the Innkeeper, 28 Nov, during the hall's arrival: twice in an hour a phone got
// its seat from matchmaking, but its WebSocket came after Colyseus's 15 s reservation ran out, on slow phones and hall
// Wi-Fi). The page then matchmakes again after its 1 s backoff, but the visitor stands alone meanwhile. 45 s by default.
// The cost: a phone that matchmade and never connected holds a seat that long (in a room of 16, or a commons copy).
//
//   OASIS_ROOM_SEAT_RESERVATION_S=45   (15..120)

export const SEAT_RESERVATION_DEFAULT_S = 45

export function seatReservationSeconds(value: unknown): number {
  const n = Math.floor(Number(value))
  if (value === undefined || value === null || value === '' || !Number.isFinite(n)) return SEAT_RESERVATION_DEFAULT_S
  return Math.min(120, Math.max(15, n))
}
