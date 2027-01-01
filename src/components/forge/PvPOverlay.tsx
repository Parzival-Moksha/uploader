// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// PVP OVERLAY — death/respawn UX + slain/slew toasts.
//
// Subscribes to the pvp-bridge for `death` and `respawn` events. When the
// local player dies, mounts a black-with-red-vignette overlay with a 5s
// countdown. When a remote player dies to a bolt from THIS client, shows a
// transient "You slew X" toast. v1 — physics ragdoll is v2.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import { useEffect, useRef, useState } from 'react'
import { useKitStyle } from '@/components/ui-kit'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'

import { getLocalSessionId, onDeath, onPlayerState, onRespawn, sendPvpStandUp, type PvpDeathEvent } from '@/lib/pvp-bridge'
import { requestPlayerAvatarTeleport } from '@/lib/player-avatar-runtime'

interface DeadState {
  slainBy: string
  respawnAt: number  // ms wall-clock
  /** Party rules: knocked down, not slain (no blackout, up where you fell). */
  soft?: boolean
}

interface KillToast {
  id: number
  victimName: string
  fadingAt: number
  soft?: boolean
}

const KILL_TOAST_DURATION_MS = 2600
const SERIF_FACE = "var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif"

interface PvpTheme {
  knockdownBar: React.CSSProperties
  knockdownText: string
  knockdownTimer: string
  getUpBtn: React.CSSProperties
  keycap: React.CSSProperties
  deathCard: React.CSSProperties
  deathEyebrow: string
  deathName: React.CSSProperties
  deathSub: string
  deathTimer: string
  killToast: React.CSSProperties
}

const PVP_THEME: Record<MenuStyleId, PvpTheme> = {
  forged: {
    knockdownBar: { border: '1px solid rgba(239,68,68,0.7)', borderRadius: 4, background: 'linear-gradient(180deg, rgba(44,10,10,0.96), rgba(20,5,5,0.98))', boxShadow: '0 8px 24px rgba(0,0,0,0.6), 0 0 18px rgba(239,68,68,0.35), inset 0 1px 0 rgba(255,205,175,0.16)', fontFamily: SERIF_FACE },
    knockdownText: '#ffe4e6',
    knockdownTimer: '#fde68a',
    getUpBtn: { border: '1px solid #ecc978', borderRadius: 3, background: 'linear-gradient(180deg, #4a3a1c, #22170a)', color: '#fff3cf' },
    keycap: { borderColor: 'rgba(236,201,120,0.55)', color: '#f1dca8' },
    deathCard: { border: '1px solid rgba(239,68,68,0.55)', borderRadius: 6, background: 'linear-gradient(180deg, rgba(36,9,9,0.88), rgba(14,4,4,0.92))', padding: '24px 36px', boxShadow: '0 18px 48px rgba(0,0,0,0.7), 0 0 32px rgba(239,68,68,0.28)' },
    deathEyebrow: 'rgba(254,205,211,0.82)',
    deathName: { color: '#ffe4e6', fontFamily: SERIF_FACE, textShadow: '0 0 18px rgba(248,113,113,0.55)' },
    deathSub: 'rgba(246,241,230,0.75)',
    deathTimer: '#f5c96a',
    killToast: { border: '1px solid rgba(201,162,86,0.65)', borderRadius: 4, background: 'linear-gradient(180deg, rgba(40,31,20,0.95), rgba(16,12,9,0.97))', color: '#f6e7b8', fontFamily: SERIF_FACE, boxShadow: '0 8px 24px rgba(0,0,0,0.6), 0 0 18px rgba(245,201,106,0.28)' },
  },
  terminal: {
    knockdownBar: { border: '1px solid #f87171', borderRadius: 0, background: '#1f0707', boxShadow: 'inset 0 0 0 1px rgba(248,113,113,0.35), 0 8px 24px rgba(0,0,0,0.75)', fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace" },
    knockdownText: '#fecaca',
    knockdownTimer: '#fbbf24',
    getUpBtn: { border: '1px solid #22c55e', borderRadius: 0, background: '#07140c', color: '#b8f8c8' },
    keycap: { borderColor: '#22c55e', color: '#4ade80' },
    deathCard: { border: '1px solid #f87171', borderRadius: 0, background: 'rgba(28,8,8,0.96)', padding: '24px 36px', boxShadow: 'inset 0 0 0 1px rgba(248,113,113,0.38), 0 18px 48px rgba(0,0,0,0.8)' },
    deathEyebrow: '#fbbf24',
    deathName: { color: '#fecaca', fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace", textShadow: '0 0 16px rgba(248,113,113,0.55)' },
    deathSub: '#fca5a5',
    deathTimer: '#fbbf24',
    killToast: { border: '1px solid #22c55e', borderRadius: 0, background: '#050b07', color: '#4ade80', fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace", boxShadow: 'inset 0 0 0 1px rgba(34,197,94,0.22), 0 8px 22px rgba(0,0,0,0.75)' },
  },
  parchment: {
    knockdownBar: { border: '2px solid #7b1d14', borderRadius: 4, background: 'linear-gradient(180deg, rgba(138,24,18,0.96), rgba(98,16,12,0.98))', boxShadow: 'inset 0 0 0 1px rgba(243,228,194,0.42), 0 8px 22px rgba(34,20,6,0.45)', fontFamily: SERIF_FACE },
    knockdownText: '#fff4e0',
    knockdownTimer: '#fde68a',
    getUpBtn: { border: '1px solid #6e4a22', borderRadius: 3, background: 'linear-gradient(180deg, #f3e4c2, #d8bc86)', color: '#34230f' },
    keycap: { borderColor: '#6e4a22', color: '#3f270c' },
    deathCard: { border: '2px solid #7b1d14', borderRadius: 4, background: 'linear-gradient(180deg, rgba(120,20,16,0.95), rgba(78,12,10,0.97))', padding: '24px 36px', boxShadow: 'inset 0 0 0 1px rgba(243,228,194,0.45), 0 18px 46px rgba(0,0,0,0.68)' },
    deathEyebrow: '#ffeed2',
    deathName: { color: '#fff4e0', fontFamily: SERIF_FACE, textShadow: '0 2px 12px rgba(0,0,0,0.55)' },
    deathSub: 'rgba(255,244,224,0.86)',
    deathTimer: '#fde68a',
    killToast: { border: '2px solid #6e4a22', borderRadius: 4, background: 'linear-gradient(180deg, rgba(243,228,194,0.97), rgba(216,188,134,0.98))', color: '#34230f', fontFamily: SERIF_FACE, boxShadow: 'inset 0 1px 0 rgba(255,248,224,0.85), 0 8px 22px rgba(60,35,10,0.42)' },
  },
  glass: {
    knockdownBar: { border: '1px solid rgba(252,165,165,0.55)', borderRadius: 12, background: 'linear-gradient(180deg, rgba(120,18,22,0.72), rgba(78,10,14,0.78))', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', boxShadow: '0 12px 32px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,220,220,0.2), 0 0 20px rgba(239,68,68,0.32)' },
    knockdownText: '#fef2f2',
    knockdownTimer: '#fde68a',
    getUpBtn: { border: '1px solid rgba(255,255,255,0.35)', borderRadius: 8, background: 'rgba(255,255,255,0.14)', color: '#ffffff' },
    keycap: { borderColor: 'rgba(255,255,255,0.4)', color: '#f4fbff' },
    deathCard: { border: '1px solid rgba(252,165,165,0.45)', borderRadius: 16, background: 'rgba(60,10,14,0.68)', padding: '24px 36px', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', boxShadow: '0 18px 50px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,220,220,0.18)' },
    deathEyebrow: 'rgba(254,205,211,0.82)',
    deathName: { color: '#fef2f2', textShadow: '0 0 18px rgba(248,113,113,0.55)' },
    deathSub: 'rgba(244,251,255,0.76)',
    deathTimer: '#fde68a',
    killToast: { border: '1px solid rgba(251,191,36,0.52)', borderRadius: 12, background: 'rgba(18,28,40,0.64)', color: '#fef3c7', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', boxShadow: '0 12px 32px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.2)' },
  },
}

export function PvPOverlayView({
  dead,
  killToasts,
  remainingSec,
  onStandUp,
}: {
  dead: DeadState | null
  killToasts: KillToast[]
  remainingSec: number
  onStandUp: () => void
}) {
  const kit = useKitStyle()
  const theme = PVP_THEME[kit]
  return (
    <>
      {/* Party knock-down: a line at the top, the world stays visible (you watch yourself get up). */}
      {dead?.soft && (
        <div
          data-pvp-knockdown=""
          data-kit-style={kit}
          className="fixed left-1/2 top-16 z-[calc(var(--z-hud)_+_30)] flex -translate-x-1/2 items-center gap-3 px-4 py-2 text-center text-[13px] font-black uppercase tracking-[0.16em]"
          style={{ ...theme.knockdownBar, color: theme.knockdownText }}
        >
          <span className="pointer-events-none">Knocked down by {dead.slainBy} · up in <span className="font-mono" style={{ color: theme.knockdownTimer }}>{remainingSec}</span></span>
          {/* Get up now: Space, or this button (the phone). The room allows it a second after the fall. */}
          <button
            type="button"
            data-get-up
            onClick={onStandUp}
            className="pointer-events-auto px-3 py-1 text-[12px] font-black uppercase tracking-[0.14em] transition hover:brightness-110"
            style={theme.getUpBtn}
            title="Get up now (Space)"
          >
            Get up <span className="ml-1 rounded border px-1 text-[10px]" style={theme.keycap}>Space</span>
          </button>
        </div>
      )}

      {/* Blackout overlay — fades in over 0.4s via CSS animation. */}
      {dead && !dead.soft && (
        <div
          data-pvp-death=""
          data-kit-style={kit}
          className="pointer-events-none fixed inset-0 z-[calc(var(--z-hud)_+_30)] flex items-center justify-center"
          style={{
            background: 'radial-gradient(ellipse at center, rgba(80,0,0,0.55) 0%, rgba(0,0,0,0.92) 70%)',
            animation: 'pvpDeathFadeIn 400ms ease-out forwards',
          }}
        >
          <style>{`
            @keyframes pvpDeathFadeIn {
              0% { opacity: 0; }
              100% { opacity: 1; }
            }
            @keyframes pvpKillToast {
              0% { opacity: 0; transform: translate(-50%, 24px); }
              15% { opacity: 1; transform: translate(-50%, 0); }
              85% { opacity: 1; transform: translate(-50%, 0); }
              100% { opacity: 0; transform: translate(-50%, -16px); }
            }
          `}</style>
          <div className="text-center" style={theme.deathCard}>
            <div className="mb-3 text-[12px] font-black uppercase tracking-[0.32em]" style={{ color: theme.deathEyebrow }}>
              You were slain
            </div>
            <div className="mb-6 text-[28px] font-black uppercase tracking-[0.18em]" style={theme.deathName}>
              by {dead.slainBy}
            </div>
            <div className="text-[14px] font-black uppercase tracking-[0.18em]" style={{ color: theme.deathSub }}>
              Respawning in <span className="font-mono" style={{ color: theme.deathTimer }}>{remainingSec}</span>
            </div>
          </div>
        </div>
      )}

      {/* Kill toasts — bottom-center stack, fade in/out. */}
      {killToasts.length > 0 && (
        <div className="pointer-events-none fixed bottom-32 left-1/2 z-[calc(var(--z-hud)_+_29)] flex -translate-x-1/2 flex-col items-center gap-2">
          {killToasts.map(toast => (
            <div
              key={toast.id}
              data-pvp-kill-toast=""
              data-kit-style={kit}
              className="px-4 py-2 text-center text-[12px] font-black uppercase tracking-[0.16em]"
              style={{ ...theme.killToast, animation: `pvpKillToast ${KILL_TOAST_DURATION_MS}ms ease-out forwards` }}
            >
              {toast.soft ? `You knocked down ${toast.victimName}` : `You slew ${toast.victimName}`}
            </div>
          ))}
        </div>
      )}
    </>
  )
}

export function PvPOverlay({ visible }: { visible: boolean }) {
  const [dead, setDead] = useState<DeadState | null>(null)
  const [now, setNow] = useState<number>(() => Date.now())
  const [killToasts, setKillToasts] = useState<KillToast[]>([])
  const toastIdRef = useRef(0)

  // ─═̷─ Death event ─═̷─
  useEffect(() => {
    // Listened to even outside play mode: a guest in build mode can still be knocked down (party rules).
    const unsubscribe = onDeath((event: PvpDeathEvent) => {
      const localId = getLocalSessionId()
      // Two cases:
      //   1) Local player is the victim — mount blackout.
      //   2) Local player is the caster — show kill toast.
      if (event.victimId === localId) {
        setDead({
          slainBy: event.casterName || 'Unknown',
          respawnAt: Date.now() + (event.soft ? 6000 : 5000),
          soft: event.soft === true,
        })
      } else if (event.casterId === localId) {
        const id = ++toastIdRef.current
        const fadingAt = Date.now() + KILL_TOAST_DURATION_MS
        setKillToasts(prev => [...prev.slice(-3), { id, victimName: event.victimName || 'Unknown', fadingAt, soft: event.soft === true }])
      }
    })
    return unsubscribe
  }, [visible])

  // ─═̷─ Respawn event ─═̷─
  // Teleport the local avatar to the world spawn (room sends 0,1,0; if the
  // world has a custom spawnPoint we could later thread that through — for
  // v1, origin is fine since worlds with custom spawns can override later).
  useEffect(() => {
    // Listened to even outside play mode: a guest in build mode can still be knocked down (party rules).
    const unsubscribe = onRespawn(event => {
      const localId = getLocalSessionId()
      if (event.sessionId === localId) {
        setDead(null)
        // Party rules: up where you fell.
        if (event.soft) return
        requestPlayerAvatarTeleport({
          position: [0, 1, 0],
          yaw: 0,
          forward: [0, 0, 1],
        })
      }
    })
    return unsubscribe
  }, [visible])

  // ─═̷─ Fallback: clear dead state if player state shows we're alive again ─═̷─
  // The 'respawn' broadcast can race with the state diff; if the state diff
  // arrives first showing alive=true, the overlay should still clear.
  useEffect(() => {
    // Listened to even outside play mode: a guest in build mode can still be knocked down (party rules).
    const unsubscribe = onPlayerState(players => {
      const localId = getLocalSessionId()
      const me = players.find(player => player.sessionId === localId)
      if (me && me.alive) {
        setDead(prev => prev ? null : prev)
      }
    })
    return unsubscribe
  }, [visible])

  // ─═̷─ Countdown ticker — runs only while dead or while toasts are visible. ─═̷─
  useEffect(() => {
    if (!dead && killToasts.length === 0) return
    const interval = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(interval)
  }, [dead, killToasts.length])

  // ─═̷─ Space gets a knocked-down player up (party rules) ─═̷─
  useEffect(() => {
    if (!dead?.soft) return
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return
      const el = event.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      sendPvpStandUp()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dead?.soft])

  // ─═̷─ GC expired toasts ─═̷─
  useEffect(() => {
    if (killToasts.length === 0) return
    setKillToasts(prev => prev.filter(toast => toast.fadingAt > now))
  }, [now, killToasts.length])

  // Outside play mode only the party knock-down line shows (you can be shot while building).
  if (!visible && !dead?.soft) return null

  const remainingMs = dead ? Math.max(0, dead.respawnAt - now) : 0
  const remainingSec = Math.ceil(remainingMs / 1000)

  return <PvPOverlayView dead={dead} killToasts={killToasts} remainingSec={remainingSec} onStandUp={() => sendPvpStandUp()} />
}
