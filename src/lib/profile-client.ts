'use client'
// One profile read for the whole page (Perf, 28 Nov, from Hacker's first-visit capture of the deployed Oasis: seven
// components fetched GET /api/profile each, nine times in one visit's first 60 ms, and each oasis:profile-updated made
// every listener fetch again). Every reader goes through the shared cache (src/lib/cached-json.ts): readers within a
// few seconds share one answer, and the fresh read many listeners ask for after a change is one request.

import { cachedJsonInFlight, getCachedJson, invalidateCachedJson, refreshCachedJson } from './cached-json'

export const PROFILE_URL = '/api/profile'
/** Readers this close together share one answer. */
const SHARE_MS = 5_000

let freshRead: Promise<void> | null = null
/** Bumped by every fresh request: a change that lands while a read is out makes that read run once more. */
let freshAsks = 0

/** A read that starts after this moment: a read already on its way may predate the change, so it is waited for first.
 *  Everyone who asks while this one is pending shares it, and if anyone asked after it was sent (a second change, say
 *  mana spent then XP 50 ms later; Perf, 28 Nov), it reads once more before answering: one request per burst, always
 *  ending on an answer newer than the last change. */
function readFresh(): Promise<void> {
  freshAsks += 1
  if (!freshRead) {
    freshRead = (async () => {
      // Let everyone who asks in this same moment (seven listeners of one event) join before the read is sent.
      await Promise.resolve()
      let seen: number
      do {
        seen = freshAsks
        const older = cachedJsonInFlight(PROFILE_URL)
        if (older) await older
        await invalidateCachedJson(PROFILE_URL)
      } while (freshAsks !== seen)
    })().finally(() => { freshRead = null })
  }
  return freshRead
}

/** The profile, or null when there is none (signed out, not here). `fresh`: after a change (profile-updated, XP). */
export async function readProfile<T = Record<string, unknown>>(fresh = false): Promise<T | null> {
  await (fresh ? readFresh() : refreshCachedJson(PROFILE_URL, SHARE_MS))
  return getCachedJson<T>(PROFILE_URL) ?? null
}
