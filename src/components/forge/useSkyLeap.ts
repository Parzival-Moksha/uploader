// The Sky Leap's glue for the player loop: what mana the client believes it has, the verdict on this frame's press,
// the spend (local at once, the server behind), the fizzle, and the event the burst and sound answer to.
// `createSkyLeap` is the whole of it with no React in it (so it can be tried in plain node); `useSkyLeap` only
// gives it a life in the player's component.
import { useEffect, useMemo } from 'react'
import { useOasisStore } from '@/store/oasisStore'
import { beginManaSpend, holdManaSpend, manaNow, manaViewFromVitals, queueManaSpend, settleManaSpend, type ManaView, type VitalsDetail } from '@/lib/mana-view'
import { SKY_LEAP_MANA, SKY_LEAP_SPELL_ID, skyLeapBody, skyLeapVerdict } from '@/lib/forge/air-jump'
import { playSkyLeapSound } from '@/lib/forge/sky-leap-sound'
import type { Body } from '@/lib/forge/jump'

export interface SkyLeapEvent { x: number; y: number; z: number; fizzle: boolean; sourceId?: string; remote?: boolean }
export interface SkyLeapLandEvent { x: number; y: number; z: number; impactSpeed: number; sourceId?: string; remote?: boolean }
export interface SkyLeapPress { pressed: boolean; body: Body; ground: number; x: number; z: number }

export function createSkyLeap() {
  let mana: ManaView | null = null
  const onVitals = (event: Event) => { mana = manaViewFromVitals((event as CustomEvent<VitalsDetail>).detail, mana) }

  /** The body after a leap, or null (no leap: not armed, not in the air, no press, or out of mana: the HUD is told). */
  const leap = (o: SkyLeapPress): Body | null => {
    if (!o.pressed) return null
    const known = manaNow(mana)
    const verdict = skyLeapVerdict({
      armed: useOasisStore.getState().selectedSpellId === SKY_LEAP_SPELL_ID,
      pressed: true, body: o.body, ground: o.ground, mana: known,
    })
    if (verdict === 'none') return null
    const detail: SkyLeapEvent = { x: o.x, y: o.body.y, z: o.z, fizzle: verdict === 'fizzle', sourceId: 'local' }
    window.dispatchEvent(new CustomEvent('oasis:sky-leap', { detail }))
    playSkyLeapSound(detail.fizzle)
    if (detail.fizzle) {
      window.dispatchEvent(new CustomEvent('oasis:firebolt-failed', { detail: { error: 'Not enough mana' } }))
      return null
    }
    // The mana goes at once here; the server records it and corrects us behind (the bolts' own way, CombatBoltLayer).
    if (known !== null && mana) {
      window.dispatchEvent(new CustomEvent('oasis:player-vitals', { detail: { mana: known - SKY_LEAP_MANA, maxMana: mana.maxMana, manaPerSecond: mana.perSecond } }))
    }
    // The one ledger the bolts use (lib/mana-view.ts): an answer older than one already taken is dropped.
    const seq = beginManaSpend()
    const worldId = useOasisStore.getState().activeWorldId
    // One spend at the server at a time (lib/mana-view.ts): its answers then come back in the order it committed them.
    queueManaSpend(signal => fetch('/api/profile/spells/firebolt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ worldId, spell: SKY_LEAP_SPELL_ID }),
      signal,
    })
      .then(async response => {
        const data = await response.json().catch(() => ({})) as { ok?: boolean; progression?: unknown }
        if (signal.aborted) return // given up on while it was out: its late reply is from before what came after, so it is not taken
        const progression = settleManaSpend(seq, data.progression)
        if (!progression) return
        // Denied or not, the server's count is the truth: the next press reads it (a denied leap is not followed by a free one).
        if (!response.ok || !data.ok) window.dispatchEvent(new CustomEvent('oasis:firebolt-failed', { detail: { ...data, progression } }))
        window.dispatchEvent(new CustomEvent('oasis:player-vitals', { detail: progression }))
      })
      .catch(() => { holdManaSpend(seq) }), () => holdManaSpend(seq)) // no answer: the point stays reserved (it may still commit)
    return skyLeapBody(o.body)
  }

  return { onVitals, leap }
}

/** `leap(press)` for the player loop: stable for the life of the component, listening to the vitals while it lives. */
export function useSkyLeap(): (press: SkyLeapPress) => Body | null {
  const sky = useMemo(createSkyLeap, [])
  useEffect(() => {
    window.addEventListener('oasis:player-vitals', sky.onVitals)
    return () => window.removeEventListener('oasis:player-vitals', sky.onVitals)
  }, [sky])
  return sky.leap
}
