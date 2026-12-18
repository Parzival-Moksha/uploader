'use client'

/**
 * Company Mindcraft in a Collab Room (Hacker's spec, 18 Dec). The host's page turns its day's company board
 * (lib/village/company-mindcraft.ts, read from its own /api/village/company) into names and whole numbers and sends
 * it through the room, only while the host's switch on the Go Online box is on (off on every page load).
 * A guest's page keeps the last board it got in memory and fetches nothing for it.
 */
import { create } from 'zustand'
import { COLLAB_STATS_LIMITS, sanitizeCollabStats, type CollabStats } from '../../../packages/oasis-room-server/src/collab-sanitize'
import type { CompanyBoard } from '../village/company-mindcraft'

export type { CollabStats }

/**
 * A name the room takes, or '' (the row is then dropped; Hacker's spec a): accents dropped, spaces collapsed, then it
 * must be 1-32 characters of letters, digits, space . _ -. Never stripped into shape: an email, a path or markup is
 * dropped whole, so no part of it reaches the room.
 */
export function collabStatsName(value: unknown): string {
  if (typeof value !== 'string') return ''
  const name = value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim()
  return /^[A-Za-z0-9 ._-]{1,32}$/.test(name) ? name : ''
}

const whole = (n: unknown): number => {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : 0
  return Math.max(0, Math.min(COLLAB_STATS_LIMITS.number, v))
}

/** The board as the room carries it: people (own time, agents' net time), agents with owners, the leaderboard. */
export function collabStatsFromBoard(board: Pick<CompanyBoard, 'users' | 'agents' | 'leaderboard'> | null | undefined): CollabStats | null {
  if (!board) return null
  return sanitizeCollabStats({
    users: (board.users || []).map(u => ({ user: collabStatsName(u.user), carbonMin: whole(u.carbonMin), siliconNetMin: whole((u.siliconNetSec || 0) / 60) })),
    agents: [...(board.agents || [])]
      .sort((a, b) => (b.netSec || 0) - (a.netSec || 0))
      .map(a => ({ name: collabStatsName(a.name), owner: collabStatsName(a.owner), netSec: whole(a.netSec) })),
    leaderboard: (board.leaderboard || []).map(l => ({ rank: whole(l.rank), user: collabStatsName(l.user), score: whole(l.score) })),
  })
}

interface CollabStatsState {
  /** Host: share the board with the room. Off on every load. */
  share: boolean
  /** Guest: the last board the host sent (null: none, or the host turned it off). */
  guestStats: CollabStats | null
  setShare: (share: boolean) => void
  setGuestStats: (stats: CollabStats | null) => void
}

export const useCollabStats = create<CollabStatsState>(set => ({
  share: false,
  guestStats: null,
  setShare: share => set({ share }),
  setGuestStats: guestStats => set({ guestStats }),
}))
