/**
 * Online Missions (Hacker's spec 5): a short shared list on the collab server, read only by a verified key.
 * - Text: title <= 120, notes <= 500, names <= 32, cleaned by cleanOnlineText (NFC, no control, bidi or zero-width
 *   characters); status from the enum only. The page shows them as text nodes.
 * - Caps: 200 open (not done) on the server, 20 open per creator; at most 500 done kept, the oldest dropped.
 * - Who: the creator edits and deletes; anyone claims an unclaimed mission (the creator any); the claimer or the creator changes status (and unclaims); the
 *   admin key deletes any. created_by_hash and assignee_hash never leave this file.
 * Rates (creates 20/h per owner and 60/h per address, edits 120/h per owner) are collab-online.ts's.
 * Nothing in the agent engine imports this file or fetches its routes (the zero-path test checks it).
 */
import { randomBytes } from 'node:crypto'
import { ONLINE_LIMITS, ONLINE_MISSION_STATUSES, cleanOnlineText, type OnlineMission, type OnlineMissionStatus } from './collab-online-types.js'
import { StoreError, type CollabStore, type SqlStatement } from './collab-worlds-db.js'

export const MISSION_LIMITS = { openTotal: 200, openPerCreator: 20, doneKept: 500 } as const
const ID = /^[A-Za-z0-9_-]{22}$/

interface MissionRow {
  id: string; title: string; notes: string; status: OnlineMissionStatus
  assigneeName: string | null; assigneeHash: string | null
  createdByName: string; createdByHash: string
  createdAt: number; updatedAt: number
}

const COLUMNS = 'id, title, notes, status, assignee_name, assignee_hash, created_by_name, created_by_hash, created_at, updated_at'

function toRow(r: Record<string, unknown> | undefined): MissionRow | null {
  if (!r) return null
  return {
    id: String(r.id), title: String(r.title), notes: String(r.notes), status: String(r.status) as OnlineMissionStatus,
    assigneeName: typeof r.assignee_name === 'string' ? r.assignee_name : null,
    assigneeHash: typeof r.assignee_hash === 'string' ? r.assignee_hash : null,
    createdByName: String(r.created_by_name), createdByHash: String(r.created_by_hash),
    createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
  }
}

function view(m: MissionRow, me: string): OnlineMission {
  return {
    id: m.id, title: m.title, notes: m.notes, status: m.status, assigneeName: m.assigneeName, createdByName: m.createdByName,
    mine: m.createdByHash === me, claimedByMe: m.assigneeHash === me, createdAt: m.createdAt, updatedAt: m.updatedAt,
  }
}

export type MissionAnswer =
  | { ok: true; mission?: OnlineMission; deleted?: true }
  | { ok: false; error: 'bad request'; field: string }
  | { ok: false; error: 'denied' }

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
      openTotal: p(`SELECT COUNT(*) AS n FROM missions WHERE status <> 'done'`),
      openOf: p(`SELECT COUNT(*) AS n FROM missions WHERE status <> 'done' AND created_by_hash = ?`),
      insert: p(`INSERT INTO missions (${COLUMNS}) VALUES (?, ?, ?, 'open', NULL, NULL, ?, ?, ?, ?)`),
      update: p('UPDATE missions SET title = ?, notes = ?, status = ?, assignee_name = ?, assignee_hash = ?, updated_at = ? WHERE id = ?'),
      remove: p('DELETE FROM missions WHERE id = ?'),
      doneCount: p(`SELECT COUNT(*) AS n FROM missions WHERE status = 'done'`),
      trimDone: p(`DELETE FROM missions WHERE id IN (SELECT id FROM missions WHERE status = 'done' ORDER BY updated_at ASC, id LIMIT ?)`),
    }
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
    this.q.insert.run(id, title, notes, name, me, now, now)
    this.changed()
    return { ok: true, mission: view(toRow(this.q.one.get(id))!, me) }
  }

  /**
   * One change by `me` (admin: the admin key). Every field the caller may not change makes the whole call denied, the
   * same answer as a mission that is not there.
   */
  update(me: string, id: unknown, body: Record<string, unknown>, admin = false): MissionAnswer {
    if (typeof id !== 'string' || !ID.test(id)) return DENIED
    const m = toRow(this.q.one.get(id))
    if (!m) return DENIED
    const creator = m.createdByHash === me
    const claimer = m.assigneeHash !== null && m.assigneeHash === me

    if (body.delete === true) {
      if (!creator && !admin) return DENIED
      this.q.remove.run(id)
      this.changed()
      return { ok: true, deleted: true }
    }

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
      next.assigneeHash = me
      next.assigneeName = name
    } else if (body.assigneeName !== undefined) return bad('assigneeName')
    if (body.unclaim === true) {
      if (!creator && !claimer) return DENIED
      next.assigneeHash = null
      next.assigneeName = null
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
    this.q.update.run(next.title, next.notes, next.status, next.assigneeName, next.assigneeHash, this.now(), id)
    if (next.status === 'done') {
      const over = Number(this.q.doneCount.get()?.n ?? 0) - MISSION_LIMITS.doneKept
      if (over > 0) this.q.trimDone.run(over)
    }
    this.changed()
    const after = toRow(this.q.one.get(id))
    return after ? { ok: true, mission: view(after, me) } : { ok: true, deleted: true }
  }
}
