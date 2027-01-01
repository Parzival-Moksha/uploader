'use client'

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { PlayerComputedStats } from '@/lib/player-progression'
import { BASE_PASSIVE_MANA_PER_SECOND, MANA_REGEN_BASE_INTERVAL_MS_EXPORT, PLAYER_BASE_STATS, passiveManaIntervalMs } from '@/lib/player-progression'
import { useInputManager } from '@/lib/input-manager'
import { useAudioManager } from '@/lib/audio-manager'
import { setPlayerManaRecharging } from '@/lib/player-avatar-runtime'
import { useOasisStore } from '@/store/oasisStore'
import { SPELL_DEFS } from '@/lib/spellbook'
import { getPvpEnabled, sendPvpVitals } from '@/lib/pvp-bridge'
import { followRoomHealth } from '@/lib/room-health'
import { SettingsContext } from '@/components/scene-lib/contexts'
import { resolveFontFamily } from '@/lib/fonts'
import { readProfile } from '@/lib/profile-client'
import { manaAfterRecharge, manaUncertain } from '@/lib/mana-view'
import { createRechargeTick } from '@/lib/mana-recharge-tick'
import { manaDanceTakesM } from '@/lib/mana-dance-key'
import { SpellDock } from './SpellDock'
import { PhoneDock } from './PhoneDock'
import { useKitStyle } from '@/components/ui-kit'
import { DOCK_MEDIA } from '@/lib/spell-dock'
import type { SpellId } from '@/lib/spellbook'
import { matchesControl } from '@/lib/controls/keybindings'

const MAP_TAP_MS = 220

type VitalsSource = {
  hp?: unknown
  maxHp?: unknown
  mana?: unknown
  maxMana?: unknown
  manaPerSecond?: unknown
  manaNextInMs?: unknown
  level?: unknown
  xp?: unknown
  totalXp?: unknown
  levelProgress?: unknown
  xpToNext?: unknown
  stats?: Partial<PlayerComputedStats>
  playerStats?: Partial<PlayerComputedStats>
}

type PlayerVitals = {
  hp: number
  maxHp: number
  mana: number
  maxMana: number
  level: number
  xp: number
  levelProgress: number
  xpToNext: number
  fireboltCost: number
  fireboltDamage: number
  manaRegenMultiplier: number
  /** Passive mana a second (server: level and Focus). */
  manaPerSecond: number
  /** When the next passive point is due (performance.now() ms); null when full. */
  manaNextAt: number | null
}

type XpAwardEvent = {
  xp?: number
  xpGained?: number
  totalXp?: number
  level?: number
  leveledUp?: boolean
}

const DEFAULT_VITALS: PlayerVitals = {
  hp: PLAYER_BASE_STATS.hp,
  maxHp: PLAYER_BASE_STATS.hp,
  mana: PLAYER_BASE_STATS.mana,
  maxMana: PLAYER_BASE_STATS.mana,
  level: 1,
  xp: 0,
  levelProgress: 0,
  xpToNext: 100,
  fireboltCost: PLAYER_BASE_STATS.fireboltManaCost,
  fireboltDamage: 14,
  manaRegenMultiplier: 1,
  manaPerSecond: BASE_PASSIVE_MANA_PER_SECOND,
  manaNextAt: null,
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeVitals(source: VitalsSource | null | undefined, fallback = DEFAULT_VITALS): PlayerVitals {
  const stats = source?.stats || source?.playerStats || {}
  const maxHp = finiteNumber(source?.maxHp, fallback.maxHp)
  const maxMana = finiteNumber(source?.maxMana, fallback.maxMana)
  const mana = Math.max(0, Math.min(maxMana, finiteNumber(source?.mana, fallback.mana)))
  const manaPerSecond = finiteNumber(source?.manaPerSecond, finiteNumber(stats.passiveManaPerSecond, fallback.manaPerSecond))
  // The server says when the next point is due; a local spend (no time given) keeps the running count, or
  // starts one when the bar was full.
  const now = typeof performance !== 'undefined' ? performance.now() : 0
  const nextIn = source?.manaNextInMs
  const manaNextAt = mana >= maxMana ? null
    : typeof nextIn === 'number' && Number.isFinite(nextIn) ? now + Math.max(0, nextIn)
    : fallback.manaNextAt ?? now + passiveManaIntervalMs(manaPerSecond)
  return {
    hp: Math.max(0, Math.min(maxHp, finiteNumber(source?.hp, fallback.hp))),
    maxHp,
    mana,
    maxMana,
    level: finiteNumber(source?.level, fallback.level),
    xp: finiteNumber(source?.xp ?? source?.totalXp, fallback.xp),
    levelProgress: Math.max(0, Math.min(1, finiteNumber(source?.levelProgress, fallback.levelProgress))),
    xpToNext: Math.max(1, finiteNumber(source?.xpToNext, fallback.xpToNext)),
    fireboltCost: finiteNumber(stats.fireboltManaCost, fallback.fireboltCost),
    fireboltDamage: finiteNumber(stats.fireboltDamage, fallback.fireboltDamage),
    manaRegenMultiplier: finiteNumber(stats.manaRegenMultiplier, fallback.manaRegenMultiplier),
    manaPerSecond,
    manaNextAt,
  }
}

/** The vitals as an oasis:player-vitals event (the next point as time from now: the cast check reads it). */
function vitalsDetail(vitals: PlayerVitals): PlayerVitals & { manaNextInMs: number | null } {
  return { ...vitals, manaNextInMs: vitals.manaNextAt === null ? null : Math.max(0, vitals.manaNextAt - performance.now()) }
}

/**
 * A count the server sent (a profile read, a recharge reply, a spend's answer) while a spend of ours is uncertain may lower
 * the bar but never raise it: it can be from before that spend committed. Only the bar's own regen tick raises it (lib/mana-view.ts).
 */
export function guardServerMana(next: PlayerVitals, held: PlayerVitals): PlayerVitals {
  return next.mana > held.mana && manaUncertain() ? { ...next, mana: held.mana, manaNextAt: held.manaNextAt } : next
}

function manaRateText(perSecond: number): string {
  return `+${perSecond < 0.095 ? perSecond.toFixed(2) : perSecond.toFixed(1)}/s`
}

function publishPvpVitals(vitals: PlayerVitals): void {
  sendPvpVitals({
    hp: vitals.hp,
    maxHp: vitals.maxHp,
    mana: vitals.mana,
    maxMana: vitals.maxMana,
  })
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return !['range', 'color', 'checkbox', 'radio', 'file', 'button', 'image', 'reset', 'submit'].includes(type)
  }
  return tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

/** True on a desktop (a wide window, a fine pointer): where the bottom dock stands. False on first render, so the server and the first paint agree. */
function useDesktopDock(): boolean | null {
  // null until the page has asked (the server and the first paint draw neither dock; a desktop never flashes the phone one)
  const [match, setMatch] = useState<boolean | null>(null)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const query = window.matchMedia(DOCK_MEDIA)
    const update = () => setMatch(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return match
}

export function PlayerVitalsHud({ visible: visibleProp, combatOnly = false, dockVisible = false, onCastSpell, onDisarmSpell, readOnly = false, lockedSpellIds, notInBuild }: {
  visible: boolean
  combatOnly?: boolean
  /** The bottom dock (src/components/forge/SpellDock.tsx) stands on a desktop when this is true: health, mana, the active spell, level and XP. */
  dockVisible?: boolean
  onCastSpell?: (spellId: SpellId) => void
  onDisarmSpell?: () => void
  readOnly?: boolean
  lockedSpellIds?: readonly SpellId[]
  notInBuild?: Partial<Record<SpellId, string>>
}) {
  const kit = useKitStyle()
  const [vitals, setVitals] = useState<PlayerVitals>(DEFAULT_VITALS)
  const [castError, setCastError] = useState<string | null>(null)
  const [recharging, setRecharging] = useState(false)
  const [xpFlash, setXpFlash] = useState<{ id: number; amount: number } | null>(null)
  const selectedSpellId = useOasisStore(s => s.selectedSpellId)
  // Shown only in combat (a bolt spell or the machine gun armed), everywhere: the owner, 28 Nov, handing phones out
  // at the event: "definitely should not be there by default". It never takes a tap (pointer-events-none
  // throughout), so it can never stand between a finger and the menu rail.
  const combatArmed = selectedSpellId != null && SPELL_DEFS[selectedSpellId]?.category === 'combat'
  void combatOnly
  const armed = visibleProp && combatArmed
  // On a desktop the dock shows the vitals all the time and the slim combat strip below is not drawn; a phone keeps only the strip, in combat.
  const desktopDock = useDesktopDock()
  const docked = dockVisible && desktopDock === true
  // A phone (anything that is not the desktop dock's wide window and fine pointer) gets the compact bottom dock all the time, Play mode included (the owner's
  // phone playtest, 14 Dec), except while a trap (an agent's window, a menu, paint, placing) has the screen: the Esc button stands where it does.
  const trapped = useInputManager(s => s.inputState === 'agent-focus' || s.inputState === 'ui-focused' || s.inputState === 'paint' || s.inputState === 'placement')
  const paintMode = useOasisStore(s => s.paintMode)
  const placementPending = useOasisStore(s => s.placementPending)
  const phoneDocked = dockVisible && desktopDock === false && !trapped && !paintMode && !placementPending
  const visible = armed || docked || phoneDocked
  const { settings } = useContext(SettingsContext)
  const hudFont = resolveFontFamily(settings.uiFont)
  const vitalsRef = useRef<PlayerVitals>(DEFAULT_VITALS)
  const lastRechargeAtRef = useRef<number>(0)
  const rechargeActiveRef = useRef(false)
  const rechargeTimerRef = useRef<number | null>(null)

  // An Online World with PvP keeps the health of its fights itself: a profile read or a cast's answer must not put the
  // profile's back on the bar meanwhile. This is that own health, given back when the world lets go. (The Colyseus room
  // takes this page's vitals instead, and never sets it.)
  const ownHpRef = useRef<{ hp: number; maxHp: number } | null>(null)
  const withRoomHp = useCallback((next: PlayerVitals): PlayerVitals => {
    if (!ownHpRef.current) return next
    return { ...next, hp: vitalsRef.current.hp, maxHp: vitalsRef.current.maxHp }
  }, [])

  useEffect(() => {
    vitalsRef.current = vitals
  }, [vitals])

  const refresh = useCallback(async (fresh = false) => {
    try {
      // One shared profile read for the page (src/lib/profile-client.ts).
      const data = await readProfile(fresh)
      if (!data) return
      const profile = guardServerMana(normalizeVitals(data, vitalsRef.current), vitalsRef.current)
      if (ownHpRef.current && data.hp !== undefined) ownHpRef.current = { hp: profile.hp, maxHp: profile.maxHp }
      const nextVitals = withRoomHp(profile)
      vitalsRef.current = nextVitals
      setVitals(nextVitals)
      publishPvpVitals(nextVitals)
      window.dispatchEvent(new CustomEvent('oasis:player-vitals', { detail: vitalsDetail(nextVitals) }))
    } catch {
      // Keep the last known HUD state.
    }
  }, [withRoomHp])

  useEffect(() => {
    if (!visible) return
    void refresh()
  }, [refresh, visible])

  const stopRecharge = useCallback(() => {
    rechargeActiveRef.current = false
    setRecharging(false)
    setPlayerManaRecharging(false)
    if (rechargeTimerRef.current !== null) {
      window.clearInterval(rechargeTimerRef.current)
      rechargeTimerRef.current = null
    }
  }, [])

  const rechargeTick = useMemo(() => createRechargeTick({
    active: () => rechargeActiveRef.current,
    vitals: () => vitalsRef.current,
    now: () => performance.now(),
    lastAt: () => lastRechargeAtRef.current,
    setLastAt: t => { lastRechargeAtRef.current = t },
    baseIntervalMs: MANA_REGEN_BASE_INTERVAL_MS_EXPORT,
    onFull: stopRecharge,
    post: (elapsedMs, signal) => fetch('/api/profile/mana/recharge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ elapsedMs }),
      signal,
    }),
    onReply: (data, gained) => {
      // The dance's reply says what it earned: while a spend is uncertain that gain is added to the bar, not the reply's absolute count.
      const read = normalizeVitals(data.progression as VitalsSource, vitalsRef.current)
      const rechargedVitals = { ...read, mana: manaAfterRecharge(read.mana, gained, vitalsRef.current.mana, read.maxMana) }
      const nextVitals = getPvpEnabled()
        ? {
            ...rechargedVitals,
            hp: vitalsRef.current.hp,
            maxHp: vitalsRef.current.maxHp,
          }
        : rechargedVitals
      vitalsRef.current = nextVitals
      setVitals(nextVitals)
      sendPvpVitals({
        mana: nextVitals.mana,
        maxMana: nextVitals.maxMana,
        ...(getPvpEnabled() ? {} : { hp: nextVitals.hp, maxHp: nextVitals.maxHp }),
      })
      window.dispatchEvent(new CustomEvent('oasis:player-vitals', { detail: { ...vitalsDetail(nextVitals), ...(gained > 0 ? { manaGained: gained } : {}) } }))
    },
  }), [stopRecharge])

  /** A refill can claim the held M when there is mana to restore. */
  const startRecharge = useCallback((): boolean => {
    if (typeof window === 'undefined') return false
    const current = vitalsRef.current
    const takes = manaDanceTakesM({
      armed,
      refilling: rechargeActiveRef.current,
      uiLayerOpen: useInputManager.getState().hasActiveUILayer(),
      mana: current.mana,
      maxMana: current.maxMana,
    })
    if (!takes || rechargeActiveRef.current) return takes
    rechargeActiveRef.current = true
    lastRechargeAtRef.current = performance.now()
    setRecharging(true)
    setPlayerManaRecharging(true)
    useAudioManager.getState().play('manaRecharge')
    rechargeTimerRef.current = window.setInterval(() => void rechargeTick(), 120)
    return true
  }, [rechargeTick, armed])

  useEffect(() => {
    if (!armed || typeof window === 'undefined') return

    let holdTimer: number | undefined
    const onStop = () => {
      window.clearTimeout(holdTimer)
      holdTimer = undefined
      stopRecharge()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.code !== 'KeyM' || isTypingTarget(event.target)) return
      if (!event.shiftKey && matchesControl(event.code, 'map')) {
        // Only a hold claims the map's key. The map opens on release if the refill never claimed the press.
        window.clearTimeout(holdTimer)
        holdTimer = window.setTimeout(() => {
          holdTimer = undefined
          if (!event.defaultPrevented && startRecharge()) event.preventDefault()
        }, MAP_TAP_MS)
      } else if (startRecharge()) {
        event.preventDefault()
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'KeyM') onStop()
    }
    const onStart = () => { startRecharge() }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onStop)
    window.addEventListener('oasis:mana-recharge-start', onStart)
    window.addEventListener('oasis:mana-recharge-stop', onStop)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onStop)
      window.removeEventListener('oasis:mana-recharge-start', onStart)
      window.removeEventListener('oasis:mana-recharge-stop', onStop)
      onStop()
    }
  }, [startRecharge, stopRecharge, armed])

  useEffect(() => {
    if (typeof window === 'undefined') return

    const onVitals = (event: Event) => {
      const detail = (event as CustomEvent<VitalsSource>).detail
      if (!detail) return
      const nextVitals = withRoomHp(guardServerMana(normalizeVitals(detail, vitalsRef.current), vitalsRef.current))
      vitalsRef.current = nextVitals
      setVitals(nextVitals)
      publishPvpVitals(nextVitals)
      setCastError(null)
    }
    const onProfileUpdated = () => void refresh(true)
    const onCastFailed = (event: Event) => {
      const detail = (event as CustomEvent<{ error?: string; progression?: VitalsSource }>).detail
      if (detail?.progression) {
        const nextVitals = withRoomHp(guardServerMana(normalizeVitals(detail.progression, vitalsRef.current), vitalsRef.current))
        vitalsRef.current = nextVitals
        setVitals(nextVitals)
        publishPvpVitals(nextVitals)
      }
      setCastError(detail?.error || 'Spell failed')
      window.setTimeout(() => setCastError(null), 1200)
    }
    const onXpAwarded = (event: Event) => {
      const detail = (event as CustomEvent<XpAwardEvent>).detail
      const amount = detail?.xpGained ?? detail?.xp ?? 0
      if (amount > 0) {
        const flash = { id: Date.now(), amount }
        setXpFlash(flash)
        window.setTimeout(() => {
          setXpFlash(current => current?.id === flash.id ? null : current)
        }, 900)
      }
      void refresh()
    }

    window.addEventListener('oasis:player-vitals', onVitals)
    window.addEventListener('oasis:profile-updated', onProfileUpdated)
    window.addEventListener('oasis:firebolt-failed', onCastFailed)
    window.addEventListener('oasis:xp-awarded', onXpAwarded)
    return () => {
      window.removeEventListener('oasis:player-vitals', onVitals)
      window.removeEventListener('oasis:profile-updated', onProfileUpdated)
      window.removeEventListener('oasis:firebolt-failed', onCastFailed)
      window.removeEventListener('oasis:xp-awarded', onXpAwarded)
    }
  }, [refresh, withRoomHp])

  // ─═̷─ Passive mana: a point comes back when the server said it would (0.5 a second at level 1); the bar's
  // edge moves meanwhile. In a combat room too (the deployed Oasis puts every visitor in one): it used to stop
  // there, so the bar sat still until a reload (the owner's guest, 28 Nov: "restore mana how??? reload"). The
  // room is told the new value, so its own copy does not pull the bar back. ─═̷─
  useEffect(() => {
    if (!visible || recharging) return
    const due = vitals.manaNextAt
    if (due === null || vitals.mana >= vitals.maxMana) return
    const timer = window.setTimeout(() => {
      const current = vitalsRef.current
      if (current.mana >= current.maxMana) return
      const mana = Math.min(current.maxMana, current.mana + 1)
      const interval = passiveManaIntervalMs(current.manaPerSecond)
      const next: PlayerVitals = { ...current, mana, manaNextAt: mana >= current.maxMana ? null : Math.max(performance.now(), (current.manaNextAt ?? performance.now()) + interval) }
      vitalsRef.current = next
      setVitals(next)
      publishPvpVitals(next)
      window.dispatchEvent(new CustomEvent('oasis:player-vitals', { detail: vitalsDetail(next) }))
    }, Math.max(0, due - performance.now()))
    return () => window.clearTimeout(timer)
  }, [recharging, visible, vitals.manaNextAt, vitals.mana, vitals.maxMana])

  // ─═̷─ PvP HUD sync ─═̷─
  // When in a PvP-enabled room the server owns HP/mana. We subscribe to the
  // room's player state and overwrite the local HUD's hp/mana with the
  // server-authoritative values. Max values still come from the Profile DB
  // (computed from skills), so the bars scale correctly.
  useEffect(() => {
    if (!visible) return
    return followRoomHealth(ownHpRef, () => vitalsRef.current, change => setVitals(prev => (vitalsRef.current = { ...prev, ...change })))
  }, [visible])

  const spellText = useMemo(() => {
    if (castError) return castError
    if (recharging) return `Recharging mana x${vitals.manaRegenMultiplier.toFixed(2)}`
    if (selectedSpellId) {
      const def = SPELL_DEFS[selectedSpellId]
      return `${def.name} · 1 mana`
    }
    return 'No spell armed'
  }, [castError, recharging, selectedSpellId, vitals.manaRegenMultiplier])

  if (!visible) return null
  const outOfMana = vitals.mana < Math.max(1, vitals.fireboltCost) && !recharging
  const manaInterval = passiveManaIntervalMs(vitals.manaPerSecond)
  const manaRefill = !recharging && vitals.manaNextAt !== null && vitals.mana < vitals.maxMana && vitals.maxMana > 0
    ? {
        pointPercent: 100 / vitals.maxMana,
        intervalMs: manaInterval,
        elapsedMs: Math.max(0, Math.min(manaInterval, manaInterval - (vitals.manaNextAt - performance.now()))),
        key: vitals.manaNextAt,
      }
    : null
  void spellText
  if (phoneDocked) {
    return (
      <PhoneDock
        hp={vitals.hp}
        maxHp={vitals.maxHp}
        mana={vitals.mana}
        maxMana={vitals.maxMana}
        manaHint={armed && outOfMana}
        level={vitals.level}
        levelProgress={vitals.levelProgress}
        xpToNext={vitals.xpToNext}
        selectedSpellId={selectedSpellId}
        fontFamily={hudFont}
      />
    )
  }
  if (docked) {
    return (
      <SpellDock
        hp={vitals.hp}
        maxHp={vitals.maxHp}
        mana={vitals.mana}
        maxMana={vitals.maxMana}
        manaPerSecond={vitals.manaPerSecond}
        recharging={recharging}
        manaHint={armed && outOfMana}
        level={vitals.level}
        levelProgress={vitals.levelProgress}
        xpToNext={vitals.xpToNext}
        xpFlash={xpFlash?.amount ?? null}
        selectedSpellId={selectedSpellId}
        onCastSpell={onCastSpell}
        onDisarmSpell={onDisarmSpell}
        readOnly={readOnly}
        lockedSpellIds={lockedSpellIds}
        notInBuild={notInBuild}
        fontFamily={hudFont}
      />
    )
  }

  return (
    // ─═̷─ The slim combat panel (the owner, 28 Nov, at the event: "we need to fundamentally remake the hp/mana thing.
    // Definitely should not be there by default. And on combat mode a way smaller version... reduce it to like 20%
    // the total surface it takes. Making sure it doesn't overlap with buttons and other ui elements."). Two thin
    // bars with their numbers, no frame art, no XP or level (Character shows those), no credits (the paid spells
    // show them where they are spent). It never takes a tap. Where it sits: see VITALS_PLACEMENT. ─═̷─
    <div data-vitals-hud="" data-kit-style={kit} className={VITALS_PLACEMENT} style={{ fontFamily: hudFont }}>
      <style>{`
        @keyframes oasisManaRefill {
          from { transform: scaleX(0); }
          to { transform: scaleX(1); }
        }
        @keyframes oasisManaHint {
          0%, 100% { opacity: 0.7; }
          50% { opacity: 1; }
        }
        [data-vitals-hud][data-kit-style="forged"] [data-vitals-card] { border: 1px solid rgba(201,162,86,0.6); border-radius: 5px; background: linear-gradient(180deg, rgba(34,27,19,0.92), rgba(14,12,10,0.94)); box-shadow: inset 0 1px 0 rgba(255,225,160,0.16), 0 6px 18px rgba(0,0,0,0.55); color: #f6f1e6; }
        [data-vitals-hud][data-kit-style="forged"] [data-vitals-label] { color: #f1dca8; }
        [data-vitals-hud][data-kit-style="forged"] [data-vitals-track] { background: rgba(0,0,0,0.55); box-shadow: inset 0 1px 2px #000, 0 0 0 1px rgba(201,162,86,0.35); }
        [data-vitals-hud][data-kit-style="terminal"] [data-vitals-card] { border: 1px solid #22c55e; border-radius: 0; background: rgba(5,11,7,0.96); box-shadow: inset 0 0 0 1px rgba(34,197,94,0.22), 0 8px 20px rgba(0,0,0,0.72); color: #b8f8c8; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
        [data-vitals-hud][data-kit-style="terminal"] [data-vitals-label] { color: #fbbf24; }
        [data-vitals-hud][data-kit-style="terminal"] [data-vitals-track] { background: #030805; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.5); }
        [data-vitals-hud][data-kit-style="parchment"] [data-vitals-card] { border: 1px solid #6e4a22; border-radius: 4px; background: linear-gradient(180deg, rgba(243,228,194,0.95) 0%, rgba(216,188,134,0.96) 100%); box-shadow: inset 0 1px 0 rgba(255,248,224,0.85), 0 6px 16px rgba(60,35,10,0.38); color: #34230f; }
        [data-vitals-hud][data-kit-style="parchment"] [data-vitals-label],
        [data-vitals-hud][data-kit-style="parchment"] [data-vitals-value] { color: #34230f; }
        [data-vitals-hud][data-kit-style="parchment"] [data-mana-rate],
        [data-vitals-hud][data-kit-style="parchment"] [data-mana-empty-hint] { color: #0369a1; }
        [data-vitals-hud][data-kit-style="parchment"] [data-vitals-track] { background: rgba(63,39,12,0.22); box-shadow: inset 0 1px 2px rgba(60,35,10,0.45); }
        [data-vitals-hud][data-kit-style="glass"] [data-vitals-card] { border: 1px solid rgba(143,211,255,0.42); border-radius: 10px; background: rgba(18,28,40,0.52); box-shadow: 0 10px 26px rgba(0,0,0,0.42), inset 0 1px 0 rgba(255,255,255,0.22); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); color: #f4fbff; }
        [data-vitals-hud][data-kit-style="glass"] [data-vitals-track] { background: rgba(255,255,255,0.16); }
      `}</style>
      <div data-vitals-card="" className="flex flex-col gap-1 rounded-md bg-black/45 px-2.5 py-1.5 backdrop-blur-sm max-[700px]:gap-0.5 max-[700px]:px-1.5 max-[700px]:py-0.5 [@media(pointer:coarse)]:gap-0.5 [@media(pointer:coarse)]:px-1.5 [@media(pointer:coarse)]:py-0.5">
        <SlimBar tone="hp" value={vitals.hp} max={vitals.maxHp} />
        <SlimBar
          tone="mana"
          value={vitals.mana}
          max={vitals.maxMana}
          note={vitals.mana < vitals.maxMana ? (recharging ? 'refilling' : manaRateText(vitals.manaPerSecond)) : null}
          refill={manaRefill}
          hint={outOfMana ? { desktop: 'Out: hold M', mobile: 'Out: hold Mana' } : null}
        />
        {castError && castError !== 'Not enough mana' ? (
          <div className={`truncate text-[8px] font-bold leading-none ${kit === 'parchment' ? 'text-red-800' : 'text-rose-200'}`}>{castError}</div>
        ) : null}
      </div>
    </div>
  )
}

/**
 * Where the slim panel sits. Desktop: bottom centre, above nothing else there. Phone (a coarse pointer, or narrow):
 * top centre, between the menu rail (top left) and the corner keys (top right), narrow enough for both at 360 px;
 * in landscape the same top strip. Measured against every button by scripts/hud-overlap-check.mjs.
 */
const VITALS_PLACEMENT = [
  'pointer-events-none fixed z-[calc(var(--z-hud)_+_5)] select-none left-1/2 -translate-x-1/2',
  // Desktop: bigger in combat (the owner, 5 Dec: 'make HP and mana bar in the middle when you're in combat mode somewhat
  // bigger'); phones keep their small strip (it must stay clear of the rail and the thumb controls).
  'bottom-5 w-[320px]',
  'max-[700px]:bottom-auto max-[700px]:top-2 max-[700px]:w-[120px]',
  '[@media(pointer:coarse)]:bottom-auto [@media(pointer:coarse)]:top-2 [@media(pointer:coarse)]:w-[120px]',
].join(' ')

function SlimBar({
  tone,
  value,
  max,
  note,
  refill,
  hint,
}: {
  tone: 'hp' | 'mana'
  value: number
  max: number
  note?: string | null
  refill?: { pointPercent: number; intervalMs: number; elapsedMs: number; key: number } | null
  hint?: { desktop: string; mobile: string } | null
}) {
  const percent = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  const fill = tone === 'hp' ? 'bg-gradient-to-r from-rose-700 to-red-400' : 'bg-gradient-to-r from-sky-700 to-cyan-300'
  return (
    <div className="min-w-0" data-vitals-bar={tone}>
      <div className="flex items-baseline justify-between gap-1 text-[12px] font-black leading-none text-white/80 max-[700px]:text-[9px] [@media(pointer:coarse)]:text-[9px]">
        <span data-vitals-label="" className="truncate">
          {tone === 'hp' ? 'HP' : 'Mana'}
          {note ? <span data-mana-rate="" className="ml-1 font-mono font-bold text-cyan-200/80">{note}</span> : null}
        </span>
        <span data-vitals-value="" className="font-mono text-white/90">{Math.round(value)}/{Math.round(max)}</span>
      </div>
      <div data-vitals-track="" className="relative mt-1 h-3 overflow-hidden rounded-full bg-white/15 max-[700px]:mt-0.5 max-[700px]:h-1.5 [@media(pointer:coarse)]:mt-0.5 [@media(pointer:coarse)]:h-1.5">
        <div className={`absolute inset-y-0 left-0 rounded-full ${fill} transition-[width] duration-150`} style={{ width: `${percent}%` }} />
        {refill && refill.pointPercent > 0 && percent < 100 ? (
          // The next point filling: the bar's edge moves, linear over its interval (started part way).
          <div
            key={refill.key}
            data-mana-refill=""
            className="absolute inset-y-0 rounded-full bg-cyan-100/70"
            style={{
              left: `${percent}%`,
              width: `${Math.min(refill.pointPercent, 100 - percent)}%`,
              transformOrigin: 'left center',
              animation: `oasisManaRefill ${Math.round(refill.intervalMs)}ms linear ${-Math.round(refill.elapsedMs)}ms forwards`,
            }}
          />
        ) : null}
      </div>
      {hint ? (
        <div data-mana-empty-hint="" className="mt-0.5 text-[8px] font-black uppercase leading-none tracking-[0.08em] text-cyan-100" style={{ animation: 'oasisManaHint 1.4s ease-in-out infinite' }}>
          <span className="max-[700px]:hidden [@media(pointer:coarse)]:hidden">{hint.desktop}</span>
          <span className="hidden max-[700px]:inline [@media(pointer:coarse)]:inline">{hint.mobile}</span>
        </div>
      ) : null}
    </div>
  )
}
