/**
 * The health on the player's bar while a room keeps it (a fight in an Online World, or the Colyseus room), and the
 * player's own afterwards. `own` is the health put aside: only a room that sends no mana (Online) keeps none of this
 * page's vitals, so only there is it set, and it goes back on the bar when the fight is over: by the owner's switch, or
 * because the player left.
 */
import { getLocalSessionId, getPvpEnabled, onPlayerState } from './pvp-bridge'

export interface Health { hp: number; maxHp: number }
export interface RoomVitals extends Health { mana: number; maxMana: number }

/** Runs while the bar is on screen. A fight that ended while it was not (a phone's open menu) is made good at once. */
export function followRoomHealth(own: { current: Health | null }, now: () => RoomVitals, set: (change: Partial<RoomVitals>) => void): () => void {
  const giveBack = () => {
    const health = own.current
    own.current = null
    if (health) set(health)
  }
  if (!getPvpEnabled()) giveBack()
  return onPlayerState(players => {
    if (!getPvpEnabled()) { giveBack(); return }
    const localId = getLocalSessionId()
    const me = localId ? players.find(player => player.sessionId === localId) : undefined
    if (!me) return
    const { hp, maxHp, maxMana } = now()
    if (!own.current && me.mana === undefined) own.current = { hp, maxHp }
    set({
      hp: Math.max(0, Math.min(me.maxHp || maxHp, me.hp)),
      maxHp: me.maxHp || maxHp,
      // Absent: the room does not keep it, and the bar's own count stands.
      ...(me.mana === undefined ? {} : { mana: Math.max(0, Math.min(me.maxMana || maxMana, me.mana)) }),
      maxMana: me.maxMana || maxMana,
    })
  })
}
