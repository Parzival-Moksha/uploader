import { Schema, MapSchema, ArraySchema, type } from '@colyseus/schema'

export class PlayerState extends Schema {
  @type('string') userId = ''
  @type('string') playerId = ''
  @type('string') displayName = ''
  @type('string') avatarUrl = ''
  @type('string') profileAvatarUrl = ''
  @type('string') color = '#38bdf8'

  // float32, not float64 (Perf, 28 Nov: about half of each walker's patch). Positions are clamped to ±500 m, where a
  // float32 is still finer than a tenth of a millimetre. updatedAt stays a number: a millisecond clock needs 64 bits.
  @type('float32') x = 0
  @type('float32') y = 0
  @type('float32') z = 0
  @type('float32') yaw = 0

  @type('float32') vx = 0
  @type('float32') vz = 0

  @type('string') animState = 'idle'
  @type('number') updatedAt = 0

  // ─═̷─ PvP combat state ─═̷─
  // hp/maxHp/mana/maxMana are room-owned and ephemeral. Initialized from
  // computePlayerStats on join (client passes its own max values; v1 trusts
  // the client — v2 will sign via API callback). Reset to max on respawn.
  // Discarded on world-exit so a player can't camp logout at low HP.
  @type('number') hp = 100
  @type('number') maxHp = 100
  @type('number') mana = 20
  @type('number') maxMana = 20
  @type('boolean') alive = true
  /** ms wall-clock timestamp when respawn fires; 0 if alive. */
  @type('number') respawnAt = 0
  /** Last-known killer sessionId for the death overlay. Cleared on respawn. */
  @type('string') lastKilledBy = ''
  /** Their place at the landing, from 1 (seat-number.ts). 0: this server numbers no seats. Last, so every field before it keeps its number. */
  @type('uint8') seat = 0
}

/**
 * In-flight projectile owned by the room. Clients render geometry
 * deterministically from { ox,oy,oz, dx,dy,dz, speed, seed } — the room
 * does NOT step the projectile each frame; it just keeps the cast record
 * around long enough for reportHit messages to reference it, then retires it.
 */
export class ActiveBolt extends Schema {
  @type('string') id = ''
  @type('string') casterSessionId = ''
  /** 'firebolt' | 'lightning-bolt' | 'ice-bolt' */
  @type('string') spell = ''
  /** 'A' | 'B' | 'C' | 'D' */
  @type('string') design = 'A'
  @type('number') ox = 0
  @type('number') oy = 0
  @type('number') oz = 0
  @type('number') dx = 0
  @type('number') dy = 0
  @type('number') dz = 0
  @type('number') speed = 24
  @type('number') damage = 14
  @type('number') spawnedAt = 0
  @type('number') seed = 0
  /** VR controller tip. Last, so every field before it keeps its number. hasHand is false for a mouse, phone or agent cast, and for a tip further than 1 m from the start; hx/hy/hz are then unused. */
  @type('boolean') hasHand = false
  @type('number') hx = 0
  @type('number') hy = 0
  @type('number') hz = 0
}

export class WorldRoomState extends Schema {
  @type('string') worldId = ''
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>()
  @type([ ActiveBolt ]) bolts = new ArraySchema<ActiveBolt>()
  @type('number') tick = 0
  /** This room's short number in its world (room-numbers.ts): the one a friend says, "come to room 3". */
  @type('uint16') roomNumber = 0
  /** Mirrors World.pvpEnabled from DB. First-joiner value wins for v1. */
  @type('boolean') pvpEnabled = false
}
