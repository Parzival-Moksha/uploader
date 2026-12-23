/**
 * Online Missions (Hacker's spec 5 + collab-loop rules 5-8): a short shared list on the collab server, read only by a verified key.
 * - Text: title <= 120, notes <= 500, names <= 32, cleaned by cleanOnlineText (NFC, no control, bidi or zero-width
 *   characters); status from the enum only. The page shows them as text nodes.
 * - Caps: 200 open (not done) on the server, 20 open per creator; at most 500 done kept, the oldest dropped.
 * - Who: the creator edits and deletes; anyone claims an unclaimed mission (the creator any); the claimer or the creator changes status (and unclaims); the
 *   admin key deletes any. created_by_hash and assignee_hash never leave this file.
 * - Collab loop (Hacker rules 5-8):
 *   * Every mission gets a monotonic number (#1, #2, ...) never reused.
 *   * Claiming mints a claimer-private 60-bit code (OASIS-M<num>-<12 base32>); returned ONLY to the active claimer
 *     before XP is awarded, cleared on unclaim or award, rotated when a different user claims.
 *   * Setting status='done' on the board NEVER gives XP.
 *   * award() is admin/owner-key only (caller also checks stepUp assertion): awards XP once per mission on a landed PR,
 *     verifying claimCode via timingSafeEqual and storing the GitHub login (never a board display name).
 *   * verifyClaim() is admin-key only: checks form + timingSafeEqual and returns ONLY { ok: true, match: boolean }.
 * Rates (creates 20/h per owner and 60/h per address, edits 120/h per owner) are collab-online.ts's.
 * Nothing in the agent engine imports this file or fetches its routes (the zero-path test checks it).
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import {
  ONLINE_CODE_ALPHABET,
  ONLINE_GITHUB_LOGIN,
  ONLINE_LIMITS,
  ONLINE_MISSION_STATUSES,
  ONLINE_MISSION_XP_DEFAULT,
  ONLINE_MISSION_XP_MAX,
  cleanOnlineText,
  parseOnlineClaimCode,
  type OnlineMission,
  type OnlineMissionStatus,
} from './collab-online-types.js'
import { StoreError, type CollabStore, type SqlStatement } from './collab-worlds-db.js'

export const MISSION_LIMITS = { openTotal: 200, openPerCreator: 20, doneKept: 500 } as const
const ID = /^[A-Za-z0-9_-]{22}$/

interface MissionRow {
  id: string; num: number; title: string; notes: string; status: OnlineMissionStatus
  assigneeName: string | null; assigneeHash: string | null; claimCode: string | null
  createdByName: string; createdByHash: string
  prNumber: number | null; landedByGithub: string | null
  xpAwarded: number; xpAwardedAt: number | null
  createdAt: number; updatedAt: number
}

const COLUMNS = 'id, num, title, notes, status, assignee_name, assignee_hash, claim_code, created_by_name, created_by_hash, pr_number, landed_by_github, xp_awarded, xp_awarded_at, created_at, updated_at'

function toRow(r: Record<string, unknown> | undefined): MissionRow | null {
  if (!r) return null
  return {
    id: String(r.id),
    num: Number(r.num ?? 0),
    title: String(r.title),
    notes: String(r.notes),
    status: String(r.status) as OnlineMissionStatus,
    assigneeName: typeof r.assignee_name === 'string' ? r.assignee_name : null,
    assigneeHash: typeof r.assignee_hash === 'string' ? r.assignee_hash : null,
    claimCode: typeof r.claim_code === 'string' ? r.claim_code : null,
    createdByName: String(r.created_by_name),
    createdByHash: String(r.created_by_hash),
    prNumber: typeof r.pr_number === 'number' ? r.pr_number : null,
    landedByGithub: typeof r.landed_by_github === 'string' ? r.landed_by_github : null,
    xpAwarded: Number(r.xp_awarded ?? 0),
    xpAwardedAt: typeof r.xp_awarded_at === 'number' ? r.xp_awarded_at : null,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}

function view(m: MissionRow, me: string): OnlineMission {
  const claimedByMe = m.assigneeHash !== null && m.assigneeHash === me
  return {
    id: m.id,
    num: m.num,
    title: m.title,
    notes: m.notes,
    status: m.status,
    assigneeName: m.assigneeName,
    createdByName: m.createdByName,
    mine: m.createdByHash === me,
    claimedByMe,
    // Hacker rule 7: ONLY the active claimer sees the proof code, and only before XP is awarded.
    claimCode: claimedByMe && m.xpAwardedAt === null ? m.claimCode : null,
    prNumber: m.prNumber,
    landedByGithub: m.landedByGithub,
    xpAwarded: m.xpAwarded,
    xpAwardedAt: m.xpAwardedAt,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  }
}

function mintClaimCode(num: number): string {
  // 256 is a multiple of 32 (ONLINE_CODE_ALPHABET.length), so byte & 31 is uniform with zero modulo bias.
  const b = randomBytes(12)
  let tail = ''
  for (let i = 0; i < 12; i++) tail += ONLINE_CODE_ALPHABET[b[i]! & 31]
  return `OASIS-M${num}-${tail}`
}

function codesEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  return ba.length === bb.length && timingSafeEqual(ba, bb)
}

export type MissionAnswer =
  | { ok: true; mission?: OnlineMission; deleted?: true }
  | { ok: false; error: 'bad request'; field: string }
  | { ok: false; error: 'denied' }

export type VerifyClaimAnswer =
  | { ok: true; match: boolean }
  | { ok: false; error: 'bad request'; field: string }

const bad = (field: string): MissionAnswer => ({ ok: false, error: 'bad request', field })
const DENIED: MissionAnswer = { ok: false, error: 'denied' }

export class CollabMissions {
  /** Grows on every change; pages refetch when the room says missions-changed with a new rev. */
  rev: number
  private readonly q: Record<string, SqlStatement>

  constructor(private readonly store: CollabStore, private readonly now: () => number = Date.now, private readonly onChange: (rev: number) => void = () => {}) {
    this.rev = now()
    const p = (sql: string) => store.db.prepare(sql)
    this.q = {
      all: p(`SELECT ${COLUMNS} FROM missions ORDER BY CASE status WHEN 'done' THEN 1 ELSE 0 END, updated_at DESC LIMIT 1000`),
      one: p(`SELECT ${COLUMNS} FROM missions WHERE id = ?`),
      byNum: p(`SELECT id, claim_code, xp_awarded_at FROM missions WHERE num = ?`),
      unnumbered: p(`SELECT id, assignee_hash, claim_code FROM missions WHERE num = 0 ORDER BY created_at ASC, id ASC`),
      maxNum: p(`SELECT COALESCE(MAX(num), 0) AS n FROM missions`),
      getSeq: p(`SELECT next_num FROM mission_seq WHERE id = 1`),
      setSeq: p(`UPDATE mission_seq SET next_num = ? WHERE id = 1`),
      assignNum: p(`UPDATE missions SET num = ?, claim_code = ? WHERE id = ?`),
      openTotal: p(`SELECT COUNT(*) AS n FROM missions WHERE status <> 'done'`),
      openOf: p(`SELECT COUNT(*) AS n FROM missions WHERE status <> 'done' AND created_by_hash = ?`),
      insert: p(`INSERT INTO missions (${COLUMNS}) VALUES (?, ?, ?, ?, 'open', NULL, NULL, NULL, ?, ?, NULL, NULL, 0, NULL, ?, ?)`),
      update: p('UPDATE missions SET title = ?, notes = ?, status = ?, assignee_name = ?, assignee_hash = ?, claim_code = ?, updated_at = ? WHERE id = ?'),
      award: p(`UPDATE missions SET status = 'done', pr_number = ?, landed_by_github = ?, xp_awarded = ?, xp_awarded_at = ?, claim_code = NULL, updated_at = ? WHERE id = ? AND xp_awarded_at IS NULL`),
      remove: p('DELETE FROM missions WHERE id = ?'),
      doneCount: p(`SELECT COUNT(*) AS n FROM missions WHERE status = 'done' AND xp_awarded_at IS NULL`),
      trimDone: p(`DELETE FROM missions WHERE id IN (SELECT id FROM missions WHERE status = 'done' AND xp_awarded_at IS NULL ORDER BY updated_at ASC, id LIMIT ?)`),
    }
    this.backfillNumbers()
  }

  /** Assign monotonic numbers (and a fresh claim code if already claimed) to any v1 rows migrated to v2. */
  private backfillNumbers(): void {
    const rows = this.q.unnumbered.all()
    const maxExisting = Number(this.q.maxNum.get()?.n ?? 0)
    let next = Math.max(Number(this.q.getSeq.get()?.next_num ?? 1), maxExisting + 1)
    if (rows.length > 0) {
      this.store.db.exec('BEGIN IMMEDIATE')
      try {
        for (const r of rows) {
          const num = next++
          const code = typeof r.assignee_hash === 'string' && r.assignee_hash ? mintClaimCode(num) : null
          this.q.assignNum.run(num, code, String(r.id))
        }
        this.q.setSeq.run(next)
        this.store.db.exec('COMMIT')
      } catch (err) {
        this.store.db.exec('ROLLBACK')
        throw err
      }
    } else if (next > Number(this.q.getSeq.get()?.next_num ?? 1)) {
      this.q.setSeq.run(next)
    }
  }

  private nextNum(): number {
    const cur = Math.max(Number(this.q.getSeq.get()?.next_num ?? 1), Number(this.q.maxNum.get()?.n ?? 0) + 1)
    this.q.setSeq.run(cur + 1)
    return cur
  }

  private changed(): void {
    this.rev = Math.max(this.rev + 1, this.now())
    this.onChange(this.rev)
  }

  list(me: string): { missions: OnlineMission[]; rev: number } {
    return { missions: this.q.all.all().map(r => view(toRow(r)!, me)), rev: this.rev }
  }

  create(me: string, body: Record<string, unknown>): MissionAnswer {
    const title = cleanOnlineText(body.title, ONLINE_LIMITS.missionTitle)
    if (!title) return bad('title')
    const notes = body.notes === undefined ? '' : cleanOnlineText(body.notes, ONLINE_LIMITS.missionNotes, true)
    if (notes === null) return bad('notes')
    const name = cleanOnlineText(body.createdByName, ONLINE_LIMITS.personName)
    if (!name) return bad('createdByName')
    this.store.assertRoom()
    if (Number(this.q.openTotal.get()?.n ?? 0) >= MISSION_LIMITS.openTotal) throw new StoreError('missions')
    if (Number(this.q.openOf.get(me)?.n ?? 0) >= MISSION_LIMITS.openPerCreator) throw new StoreError('missions')
    const id = randomBytes(16).toString('base64url')
    const now = this.now()
    this.store.db.exec('BEGIN IMMEDIATE')
    try {
      const num = this.nextNum()
      this.q.insert.run(id, num, title, notes, name, me, now, now)
      this.store.db.exec('COMMIT')
    } catch (err) {
      this.store.db.exec('ROLLBACK')
      throw err
    }
    this.changed()
    return { ok: true, mission: view(toRow(this.q.one.get(id))!, me) }
  }

  /**
   * One change by `me` (admin: the admin key). Every field the caller may not change makes the whole call denied, the
   * same answer as a mission that is not there. Setting status='done' NEVER awards XP (Hacker rule 5).
   */
  update(me: string, id: unknown, body: Record<string, unknown>, admin = false): MissionAnswer {
    if (typeof id !== 'string' || !ID.test(id)) return DENIED
    const m = toRow(this.q.one.get(id))
    if (!m) return DENIED
    const creator = m.createdByHash === me
    const claimer = m.assigneeHash !== null && m.assigneeHash === me

    if (body.delete === true) {
      // Hacker review (22 Dec): once XP is awarded, the creator cannot delete the record before the claimer books XP (admin only).
      if (m.xpAwardedAt !== null && !admin) return DENIED
      if (!creator && !admin) return DENIED
      this.q.remove.run(id)
      this.changed()
      return { ok: true, deleted: true }
    }

    // Once XP has been awarded on a landed PR, the mission record is sealed against edits/reclaims/reopening.
    if (m.xpAwardedAt !== null) return DENIED

    const next = { ...m }
    if (body.title !== undefined || body.notes !== undefined) {
      if (!creator) return DENIED
      if (body.title !== undefined) {
        const title = cleanOnlineText(body.title, ONLINE_LIMITS.missionTitle)
        if (!title) return bad('title')
        next.title = title
      }
      if (body.notes !== undefined) {
        const notes = cleanOnlineText(body.notes, ONLINE_LIMITS.missionNotes, true)
        if (notes === null) return bad('notes')
        next.notes = notes
      }
    }
    if (body.claim === true && body.unclaim === true) return bad('claim')
    if (body.claim === true) {
      // Merge Goat's M (22 Dec): a claim only on an unclaimed mission, by its creator, or by its own claimer (a new name);
      // never taking someone else's claim, or its status would be the taker's next.
      if (m.assigneeHash !== null && !creator && !claimer) return DENIED
      const name = cleanOnlineText(body.assigneeName, ONLINE_LIMITS.personName)
      if (!name) return bad('assigneeName')
      const switchingAssignee = m.assigneeHash !== me || m.claimCode === null
      next.assigneeHash = me
      next.assigneeName = name
      if (switchingAssignee) next.claimCode = mintClaimCode(m.num)
    } else if (body.assigneeName !== undefined) return bad('assigneeName')
    if (body.unclaim === true) {
      if (!creator && !claimer) return DENIED
      next.assigneeHash = null
      next.assigneeName = null
      next.claimCode = null
    }
    if (body.status !== undefined) {
      if (typeof body.status !== 'string' || !(ONLINE_MISSION_STATUSES as readonly string[]).includes(body.status)) return bad('status')
      // The claimer as it stands after this call (a claim and a status in one call are the claimer's).
      if (!creator && next.assigneeHash !== me) return DENIED
      next.status = body.status as OnlineMissionStatus
    }
    if (next === m || JSON.stringify(next) === JSON.stringify(m)) return { ok: true, mission: view(m, me) }

    this.store.assertRoom()
    if (m.status === 'done' && next.status !== 'done') {
      if (Number(this.q.openTotal.get()?.n ?? 0) >= MISSION_LIMITS.openTotal) throw new StoreError('missions')
      if (Number(this.q.openOf.get(m.createdByHash)?.n ?? 0) >= MISSION_LIMITS.openPerCreator) throw new StoreError('missions')
    }
    this.q.update.run(next.title, next.notes, next.status, next.assigneeName, next.assigneeHash, next.claimCode, this.now(), id)
    if (next.status === 'done') {
      const over = Number(this.q.doneCount.get()?.n ?? 0) - MISSION_LIMITS.doneKept
      if (over > 0) this.q.trimDone.run(over)
    }
    this.changed()
    const after = toRow(this.q.one.get(id))
    return after ? { ok: true, mission: view(after, me) } : { ok: true, deleted: true }
  }

  /**
   * Hacker rule 7: admin-key check of a PR's mission number and claimer-private code.
   * Returns ONLY yes/no (`{ ok: true, match }`) — never reveals mission text, owner, or claimer.
   */
  verifyClaim(num: unknown, claimCode: unknown): VerifyClaimAnswer {
    if (typeof num !== 'number' || !Number.isInteger(num) || num < 1) return { ok: false, error: 'bad request', field: 'num' }
    const parsed = parseOnlineClaimCode(claimCode)
    if (!parsed) return { ok: false, error: 'bad request', field: 'claimCode' }
    if (parsed.num !== num) return { ok: true, match: false }
    const row = this.q.byNum.get(num)
    if (!row || row.xp_awarded_at !== null || typeof row.claim_code !== 'string') return { ok: true, match: false }
    return { ok: true, match: codesEqual(parsed.code, row.claim_code) }
  }

  /**
   * Hacker rules 5-8: owner/admin-key-only award once a pull request has landed.
   * Caller MUST verify admin key AND a fresh step-up assertion before invoking this method.
   */
  award(me: string, id: unknown, body: Record<string, unknown>): MissionAnswer {
    if (typeof id !== 'string' || !ID.test(id)) return DENIED
    const prNumber = body.prNumber
    if (typeof prNumber !== 'number' || !Number.isInteger(prNumber) || prNumber < 1 || prNumber > 9_999_999) return bad('prNumber')
    const githubLogin = typeof body.githubLogin === 'string' ? body.githubLogin.trim() : ''
    if (!ONLINE_GITHUB_LOGIN.test(githubLogin)) return bad('githubLogin')
    const xp = body.xp === undefined ? ONLINE_MISSION_XP_DEFAULT : body.xp
    if (typeof xp !== 'number' || !Number.isInteger(xp) || xp < 1 || xp > ONLINE_MISSION_XP_MAX) return bad('xp')
    const parsed = parseOnlineClaimCode(body.claimCode)
    if (!parsed) return bad('claimCode')

    const m = toRow(this.q.one.get(id))
    if (!m) return DENIED
    // Rule 6: XP is awarded at most ONCE per mission.
    if (m.xpAwardedAt !== null) return DENIED
    // Rule 7: must match the active claimer's private proof code.
    if (!m.assigneeHash || !m.claimCode || parsed.num !== m.num || !codesEqual(parsed.code, m.claimCode)) return DENIED

    this.store.assertRoom()
    const now = this.now()
    const res = this.q.award.run(prNumber, githubLogin, xp, now, now, id)
    if (Number(res.changes) !== 1) return DENIED
    const over = Number(this.q.doneCount.get()?.n ?? 0) - MISSION_LIMITS.doneKept
    if (over > 0) this.q.trimDone.run(over)
    this.changed()
    const after = toRow(this.q.one.get(id))
    return after ? { ok: true, mission: view(after, me) } : DENIED
  }
}
