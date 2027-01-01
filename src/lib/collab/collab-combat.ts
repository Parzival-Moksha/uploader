/**
 * Fights in an Online World, on the page: between this seat's socket (collab-client.ts) and the page's own combat, which
 * speaks through lib/pvp-bridge.ts. The room server decides who is hurt (packages/oasis-room-server/src/collab-combat.ts);
 * this only says what we did and shows what the room says happened.
 *
 * People are targets only while the world has PvP on and its server knows fights. Somebody hidden (the owner's page sees
 * them, flagged) and agents never are. Mana stays this page's own: the room neither knows nor sets it.
 */
import {
  clearPvpSender, notifyDeath, notifyPlayerHit, notifyPlayerState, notifyRemoteBolt, notifyRespawn, setPvpSender,
  type PvpPlayerSnapshot, type PvpSender,
} from '@/lib/pvp-bridge'

const MAX_HP = 100
const ID = /^[A-Za-z0-9_-]{1,64}$/
type Row = Record<string, unknown>
type Vec3 = [number, number, number]

export interface OnlineCombat {
  /** The world's switch, at the welcome and whenever its owner changes it. */
  setPvp(on: boolean): void
  /** The room's people as listed (rows are read, never changed). */
  setPeople(rows: Row[]): void
  /** One of the room's own frames: true when it was about a fight. */
  frame(msg: Row): boolean
  stop(): void
}

function vec(raw: unknown): Vec3 | null {
  return Array.isArray(raw) && raw.length === 3 && raw.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 10_000)
    ? [raw[0], raw[1], raw[2]] : null
}
const num = (raw: unknown, low: number, high: number, fallback: number) =>
  typeof raw === 'number' && Number.isFinite(raw) ? Math.max(low, Math.min(high, raw)) : fallback

/** `send`: optional ones are dropped first when this page has much to say. */
export function startOnlineCombat(sid: string, send: (message: unknown, optional?: boolean) => void): OnlineCombat {
  let pvp = false
  let stopped = false
  let people = new Map<string, PvpPlayerSnapshot>()

  const sender: PvpSender = {
    localSessionId: sid,
    get pvpEnabled() { return pvp && !stopped },
    sendCast: c => { if (pvp) send({ t: 'cast', id: c.clientPredictionId, spell: c.spell, design: c.design, o: [c.ox, c.oy, c.oz], d: [c.dx, c.dy, c.dz], speed: c.speed, seed: c.seed, ...(Number.isFinite(c.hx) && Number.isFinite(c.hy) && Number.isFinite(c.hz) ? { h: [c.hx, c.hy, c.hz] } : {}) }) },
    sendReportHit: h => { if (pvp) send({ t: 'hit', bolt: h.boltId, sid: h.victimSessionId, at: [h.x, h.y, h.z] }) },
    sendShot: s => { if (pvp) send({ t: 'shot', sid: s.victimSessionId, at: [s.x, s.y, s.z] }, true) },
    sendStandUp: () => send({ t: 'stand-up' }),
    sendVitals: () => { /* health is the room's, mana this page's */ },
  }
  setPvpSender(sender)

  const tell = () => notifyPlayerState(pvp ? [...people.values()] : [])
  const nameOf = (who: string) => people.get(who)?.displayName ?? 'Guest'
  const getUp = (who: string) => {
    const them = people.get(who)
    if (them) people.set(who, { ...them, hp: MAX_HP, alive: true })
    notifyRespawn({ playerId: them?.playerId ?? '', sessionId: who, displayName: nameOf(who), soft: true })
  }

  return {
    setPvp(on) {
      if (stopped || on === pvp) return
      pvp = on
      // Peace: whoever lies on the ground gets up now, and nobody is a target any more.
      if (!on) for (const p of [...people.values()]) if (!p.alive) getUp(p.sessionId)
      tell()
    },
    setPeople(rows) {
      if (stopped) return
      const next = new Map<string, PvpPlayerSnapshot>()
      for (const row of rows) {
        const id = row.sid
        const position = vec(row.p)
        if (typeof id !== 'string' || !ID.test(id) || !position || (row.ghost === true && id !== sid)) continue
        next.set(id, {
          sessionId: id,
          playerId: `collab:${id}`,
          displayName: (typeof row.name === 'string' ? row.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) : '') || 'Guest',
          hp: num(row.hp, 0, MAX_HP, MAX_HP),
          maxHp: MAX_HP,
          alive: row.down !== true,
          respawnAt: 0,
          lastKilledBy: '',
          position,
        })
      }
      people = next
      if (pvp) tell()
    },
    frame(msg) {
      if (msg.t !== 'bolt' && msg.t !== 'hit' && msg.t !== 'up') return false
      if (stopped || !pvp) return true
      if (msg.t === 'up') {
        if (typeof msg.sid === 'string' && ID.test(msg.sid)) { getUp(msg.sid); tell() }
        return true
      }
      if (typeof msg.from !== 'string' || !people.has(msg.from)) return true
      if (msg.t === 'bolt') {
        const origin = vec(msg.o)
        const direction = vec(msg.d)
        const hand = vec(msg.h)
        const { spell } = msg
        if (msg.from === sid || !origin || !direction || Math.hypot(...direction) < 0.01 || typeof msg.id !== 'string' || !ID.test(msg.id)
          || (spell !== 'firebolt' && spell !== 'lightning-bolt' && spell !== 'ice-bolt')) return true
        notifyRemoteBolt({
          id: msg.id, casterSessionId: msg.from, spell, design: typeof msg.design === 'string' && /^[A-D]$/.test(msg.design) ? msg.design : 'A',
          origin, ...(hand ? { hand } : {}), direction, speed: num(msg.speed, 1, 100, 24), damage: 0, seed: num(msg.seed, 0, 0xffffffff, 0),
        })
        return true
      }
      const at = vec(msg.at)
      const victim = typeof msg.sid === 'string' ? people.get(msg.sid) : undefined
      if (!at || !victim) return true
      const down = msg.down === true
      const hp = down ? 0 : num(msg.hp, 0, MAX_HP, victim.hp)
      const weapon = typeof msg.weapon === 'string' ? msg.weapon.slice(0, 32) : ''
      people.set(victim.sessionId, { ...victim, hp, alive: !down })
      // The bar and the targets first; the flinch, the fall and the words after.
      tell()
      notifyPlayerHit({
        victimId: victim.sessionId, casterId: msg.from, at, from: vec(msg.src), damage: num(msg.damage, 0, MAX_HP, 0), hp, lethal: down, weapon,
        downMs: num(msg.downMs, 0, 60_000, 6000),
      })
      if (down) notifyDeath({ casterId: msg.from, casterName: nameOf(msg.from), victimId: victim.sessionId, victimName: victim.displayName, spell: weapon, soft: true })
      return true
    },
    stop() {
      if (stopped) return
      stopped = true
      // Only our own: a page that came in again has already set the next one.
      clearPvpSender(sender)
    },
  }
}
