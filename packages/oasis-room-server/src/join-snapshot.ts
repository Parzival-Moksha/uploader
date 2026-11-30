// Does a joiner need the room's world snapshot? (Perf, 28 Nov: every join sent ~200 KB of msgpack, uncompressed, of a
// world the page had just loaded itself over HTTP (35 KB gzipped), then re-applied it mid first load; on the deployed
// Oasis each join also made the page server read the world again.) The page tells the room the revision it loaded
// (knownRevision, from GET /api/worlds/[id]'s x-oasis-world-revision). It already has everything the room has when that
// revision is at least the room's and the room holds nothing unsaved: no snapshot, and no fresh read for it.
export interface JoinSnapshotInput {
  /** The revision the page loaded, if it said one. */
  knownRevision: unknown
  /** The newest revision this room has applied. */
  roomRevision: number
  /** Accepted changes the room has not saved yet (they are not in what the page loaded). */
  unsavedEvents: number
  /** A save is in flight (what it writes may not be in what the page loaded). */
  savingNow: boolean
}

export function joinerNeedsSnapshot(input: JoinSnapshotInput): boolean {
  const known = typeof input.knownRevision === 'number' ? input.knownRevision : Number.NaN
  if (!Number.isFinite(known) || known < 0) return true
  if (input.unsavedEvents > 0 || input.savingNow) return true
  return Math.floor(known) < input.roomRevision
}
