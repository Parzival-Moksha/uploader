'use client'

import { getFirstQuests, subscribeFirstQuests } from '@/lib/first-quests/state'
import { matchesControl } from '@/lib/controls/keybindings'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useKitStyle } from '@/components/ui-kit'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'
import { DEFAULT_XP_AWARDS } from '@/lib/xp'
import {
  QUEST_ZERO_ID,
  QUEST_ZERO_STEPS,
  QUEST_ZERO_STEP_DEFS,
  QUEST_ZERO_WORLD_ID,
  type QuestZeroStepId,
} from '@/lib/spellbook'

type QuestProgress = {
  questId: string
  status: string
  currentStepId?: string | null
  completedSteps?: string[]
}

type SpellUnlock = {
  spellId: string
  level?: number
}

type PlayerProgressionState = {
  quests?: QuestProgress[]
  spells?: SpellUnlock[]
}

type ToastState = {
  id: number
  title: string
  message: string
  tone?: 'fire' | 'xp' | 'quest'
}

const STEP_XP: Partial<Record<QuestZeroStepId, number>> = {
  'meet-merlin': DEFAULT_XP_AWARDS.QUEST_STEP_COMPLETE,
  'enter-quest-zero': DEFAULT_XP_AWARDS.QUEST_STEP_COMPLETE,
  'answer-fire-guardian': DEFAULT_XP_AWARDS.QUEST_ZERO_FIRE_GUARDIAN_PASSED,
  'unlock-firebolt': DEFAULT_XP_AWARDS.QUEST_ZERO_FIREBOLT_UNLOCKED,
  'hit-firebolt-target-1': DEFAULT_XP_AWARDS.QUEST_ZERO_TARGET_HIT,
  'hit-firebolt-target-2': DEFAULT_XP_AWARDS.QUEST_ZERO_TARGET_HIT,
  'hit-firebolt-target-3': DEFAULT_XP_AWARDS.QUEST_ZERO_TARGET_HIT,
  complete: DEFAULT_XP_AWARDS.QUEST_ZERO_COMPLETE,
}

function emitXp(result: unknown) {
  if (!result || typeof window === 'undefined') return
  const record = result as {
    xp?: unknown
    completionXp?: unknown
    hitStep?: { xp?: unknown; completionXp?: unknown }
    guardianStep?: { xp?: unknown }
    unlockStep?: { xp?: unknown }
    unlockedSpell?: { xp?: unknown }
  }
  const xpEvents = [
    record.xp,
    record.completionXp,
    record.hitStep?.xp,
    record.hitStep?.completionXp,
    record.guardianStep?.xp,
    record.unlockStep?.xp,
    record.unlockedSpell?.xp,
  ]
  for (const event of xpEvents) {
    if (event) window.dispatchEvent(new CustomEvent('oasis:xp-awarded', { detail: event }))
  }
}

interface QuestTrackerPalette {
  toggle: React.CSSProperties
  panel: React.CSSProperties
  heading: React.CSSProperties
  counter: string
  rowDone: React.CSSProperties
  rowCurrent: React.CSSProperties
  rowIdle: React.CSSProperties
  dotDone: string
  dotCurrent: string
  dotIdle: string
  rowText: string
  xpText: string
  trialBox: React.CSSProperties
  trialLabel: string
  fireLearned: React.CSSProperties
  fireTrial: React.CSSProperties
  fireLocked: React.CSSProperties
  toast: React.CSSProperties
  toastTitle: React.CSSProperties
  toastBody: string
  burst: React.CSSProperties
  burstTitle: React.CSSProperties
  burstSub: string
}

const SERIF_FACE = "var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif"

const QUEST_PALETTE: Record<MenuStyleId, QuestTrackerPalette> = {
  forged: {
    toggle: { border: '1px solid rgba(201,162,86,0.65)', borderRadius: 4, background: 'linear-gradient(180deg, rgba(44,35,23,0.94), rgba(16,13,10,0.96))', color: '#f1dca8', fontFamily: SERIF_FACE, boxShadow: 'inset 0 1px 0 rgba(255,225,160,0.18), 0 6px 18px rgba(0,0,0,0.55)' },
    panel: { border: '1px solid rgba(201,162,86,0.55)', borderRadius: 6, background: 'linear-gradient(180deg, rgba(32,25,17,0.95), rgba(13,11,9,0.97))', color: '#f6f1e6', boxShadow: 'inset 0 1px 0 rgba(255,225,160,0.15), 0 12px 32px rgba(0,0,0,0.6)' },
    heading: { color: '#f1dca8', fontFamily: SERIF_FACE },
    counter: 'rgba(233,207,143,0.78)',
    rowDone: { borderColor: 'rgba(110,231,183,0.35)', background: 'rgba(16,185,129,0.12)' },
    rowCurrent: { borderColor: 'rgba(245,201,106,0.55)', background: 'rgba(201,162,86,0.16)' },
    rowIdle: { borderColor: 'rgba(201,162,86,0.22)', background: 'rgba(255,255,255,0.03)' },
    dotDone: '#6ee7b7',
    dotCurrent: '#f5c96a',
    dotIdle: 'rgba(233,207,143,0.32)',
    rowText: '#f6f1e6',
    xpText: 'rgba(233,207,143,0.7)',
    trialBox: { borderColor: 'rgba(201,162,86,0.3)', background: 'rgba(10,8,6,0.55)' },
    trialLabel: '#e3c27a',
    fireLearned: { background: 'rgba(251,146,60,0.18)', color: '#ffedd5' },
    fireTrial: { background: 'rgba(34,211,238,0.14)', color: '#cffafe' },
    fireLocked: { background: 'rgba(0,0,0,0.35)', color: 'rgba(239,230,210,0.55)' },
    toast: { border: '1px solid rgba(201,162,86,0.65)', borderRadius: 6, background: 'linear-gradient(180deg, rgba(36,28,19,0.96), rgba(14,12,10,0.97))', color: '#f6f1e6', boxShadow: '0 10px 30px rgba(0,0,0,0.6), 0 0 24px rgba(245,201,106,0.22)' },
    toastTitle: { color: '#f1dca8', fontFamily: SERIF_FACE },
    toastBody: '#efe6d2',
    burst: { border: '1px solid #f5c96a', borderRadius: 6, background: 'linear-gradient(180deg, rgba(245,158,11,0.94), rgba(180,83,9,0.96))', color: '#140c04', boxShadow: '0 0 60px rgba(245,201,106,0.55)' },
    burstTitle: { color: '#140c04', fontFamily: SERIF_FACE },
    burstSub: 'rgba(20,12,4,0.78)',
  },
  terminal: {
    toggle: { border: '1px solid #22c55e', borderRadius: 0, background: '#050b07', color: '#4ade80', fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace", boxShadow: 'inset 0 0 0 1px rgba(34,197,94,0.24), 0 6px 18px rgba(0,0,0,0.72)' },
    panel: { border: '1px solid #22c55e', borderRadius: 0, background: '#050b07', color: '#b8f8c8', fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace", boxShadow: 'inset 0 0 0 1px rgba(34,197,94,0.22), 0 12px 32px rgba(0,0,0,0.78)' },
    heading: { color: '#4ade80', fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace" },
    counter: '#fbbf24',
    rowDone: { borderColor: 'rgba(74,222,128,0.52)', background: 'rgba(34,197,94,0.14)' },
    rowCurrent: { borderColor: '#fbbf24', background: '#191406' },
    rowIdle: { borderColor: 'rgba(34,197,94,0.34)', background: '#040a06' },
    dotDone: '#4ade80',
    dotCurrent: '#fbbf24',
    dotIdle: 'rgba(34,197,94,0.45)',
    rowText: '#dcfce7',
    xpText: '#86efac',
    trialBox: { borderColor: 'rgba(34,197,94,0.5)', background: '#040a06' },
    trialLabel: '#fbbf24',
    fireLearned: { background: 'rgba(251,146,60,0.18)', color: '#ffedd5' },
    fireTrial: { background: 'rgba(34,211,238,0.14)', color: '#cffafe' },
    fireLocked: { background: 'rgba(0,0,0,0.42)', color: '#86efac' },
    toast: { border: '1px solid #22c55e', borderRadius: 0, background: '#050b07', color: '#b8f8c8', boxShadow: 'inset 0 0 0 1px rgba(34,197,94,0.22), 0 10px 28px rgba(0,0,0,0.76)' },
    toastTitle: { color: '#4ade80', fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace" },
    toastBody: '#b8f8c8',
    burst: { border: '1px solid #fbbf24', borderRadius: 0, background: 'linear-gradient(180deg, #1b2e13, #07140c)', color: '#fef3c7', boxShadow: '0 0 56px rgba(34,197,94,0.45)' },
    burstTitle: { color: '#fbbf24', fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace" },
    burstSub: '#b8f8c8',
  },
  parchment: {
    toggle: { border: '1px solid #6e4a22', borderRadius: 4, background: 'linear-gradient(180deg, #f3e4c2 0%, #d8bc86 100%)', color: '#34230f', fontFamily: SERIF_FACE, boxShadow: 'inset 0 1px 0 rgba(255,248,224,0.85), 0 6px 16px rgba(60,35,10,0.38)' },
    panel: { border: '2px solid #6e4a22', borderRadius: 4, background: 'linear-gradient(180deg, rgba(243,228,194,0.97) 0%, rgba(216,188,134,0.98) 100%)', color: '#241608', boxShadow: 'inset 0 1px 0 rgba(255,248,224,0.85), 0 12px 30px rgba(60,35,10,0.42)' },
    heading: { color: '#34230f', fontFamily: SERIF_FACE },
    counter: '#3f270c',
    rowDone: { borderColor: '#166534', background: 'rgba(22,101,52,0.14)' },
    rowCurrent: { borderColor: '#9a3412', background: 'rgba(154,52,18,0.14)' },
    rowIdle: { borderColor: 'rgba(107,74,30,0.45)', background: 'rgba(255,248,226,0.55)' },
    dotDone: '#166534',
    dotCurrent: '#c2410c',
    dotIdle: 'rgba(107,74,30,0.45)',
    rowText: '#241608',
    xpText: '#3f270c',
    trialBox: { borderColor: 'rgba(107,74,30,0.5)', background: 'rgba(255,248,226,0.48)' },
    trialLabel: '#34230f',
    fireLearned: { background: 'rgba(154,52,18,0.16)', color: '#7c2d12' },
    fireTrial: { background: 'rgba(3,105,161,0.14)', color: '#0c4a6e' },
    fireLocked: { background: 'rgba(63,39,12,0.1)', color: '#3f270c' },
    toast: { border: '2px solid #6e4a22', borderRadius: 4, background: 'linear-gradient(180deg, rgba(243,228,194,0.97), rgba(216,188,134,0.98))', color: '#241608', boxShadow: 'inset 0 1px 0 rgba(255,248,224,0.85), 0 10px 26px rgba(60,35,10,0.42)' },
    toastTitle: { color: '#7b1d14', fontFamily: SERIF_FACE },
    toastBody: '#241608',
    burst: { border: '2px solid #6e4a22', borderRadius: 4, background: 'linear-gradient(180deg, #f3e4c2, #d8bc86)', color: '#34230f', boxShadow: '0 0 42px rgba(154,52,18,0.38)' },
    burstTitle: { color: '#7b1d14', fontFamily: SERIF_FACE },
    burstSub: '#3f270c',
  },
  glass: {
    toggle: { border: '1px solid rgba(143,211,255,0.45)', borderRadius: 10, background: 'rgba(18,28,40,0.52)', color: '#f4fbff', boxShadow: '0 10px 28px rgba(0,0,0,0.42), inset 0 1px 0 rgba(255,255,255,0.22)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' },
    panel: { border: '1px solid rgba(143,211,255,0.38)', borderRadius: 12, background: 'rgba(18,28,40,0.56)', color: '#f4fbff', boxShadow: '0 16px 40px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.2)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' },
    heading: { color: '#e0f2fe' },
    counter: 'rgba(215,243,255,0.78)',
    rowDone: { borderColor: 'rgba(110,231,183,0.4)', background: 'rgba(16,185,129,0.14)' },
    rowCurrent: { borderColor: 'rgba(251,146,60,0.55)', background: 'rgba(251,146,60,0.14)' },
    rowIdle: { borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.05)' },
    dotDone: '#6ee7b7',
    dotCurrent: '#fdba74',
    dotIdle: 'rgba(255,255,255,0.32)',
    rowText: '#f4fbff',
    xpText: 'rgba(215,243,255,0.68)',
    trialBox: { borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.05)' },
    trialLabel: 'rgba(215,243,255,0.7)',
    fireLearned: { background: 'rgba(251,146,60,0.2)', color: '#ffedd5' },
    fireTrial: { background: 'rgba(56,189,248,0.18)', color: '#e0f2fe' },
    fireLocked: { background: 'rgba(0,0,0,0.28)', color: 'rgba(244,251,255,0.58)' },
    toast: { border: '1px solid rgba(143,211,255,0.45)', borderRadius: 12, background: 'rgba(18,28,40,0.64)', color: '#f4fbff', boxShadow: '0 14px 36px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.22)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' },
    toastTitle: { color: '#bae6fd' },
    toastBody: '#f4fbff',
    burst: { border: '1px solid rgba(251,191,36,0.82)', borderRadius: 12, background: 'linear-gradient(180deg, rgba(16,28,44,0.97), rgba(10,18,30,0.98))', color: '#f4fbff', boxShadow: '0 0 56px rgba(251,191,36,0.45), inset 0 1px 0 rgba(255,255,255,0.2)' },
    burstTitle: { color: '#fef08a' },
    burstSub: '#e0f2fe',
  },
}

export function QuestProgressTracker({ activeWorldId }: { activeWorldId: string }) {
  const kit = useKitStyle()
  const palette = QUEST_PALETTE[kit]
  const [progression, setProgression] = useState<PlayerProgressionState | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [burst, setBurst] = useState<ToastState | null>(null)
  const [questLogOpen, setQuestLogOpen] = useState(false)
  const enteredQuestZeroRef = useRef(false)
  const firstQuests = useSyncExternalStore(subscribeFirstQuests, getFirstQuests, getFirstQuests)

  const showToast = useCallback((title: string, message: string, tone: ToastState['tone'] = 'quest', flash = false) => {
    const next = { id: Date.now(), title, message, tone }
    setToast(next)
    if (flash) {
      setBurst(next)
      window.setTimeout(() => {
        setBurst(current => current?.id === next.id ? null : current)
      }, 1750)
    }
    window.setTimeout(() => {
      setToast(current => current?.id === next.id ? null : current)
    }, 2200)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/player/progression', { cache: 'no-store' })
      if (!response.ok) return
      setProgression(await response.json())
    } catch {
      // Best-effort tracker; the HUD will recover on the next server event.
    }
  }, [])

  useEffect(() => {
    if (activeWorldId !== QUEST_ZERO_WORLD_ID) return
    void refresh()
  }, [activeWorldId, refresh])

  useEffect(() => {
    if (activeWorldId !== QUEST_ZERO_WORLD_ID) setQuestLogOpen(false)
  }, [activeWorldId])

  useEffect(() => {
    if (activeWorldId !== QUEST_ZERO_WORLD_ID || enteredQuestZeroRef.current) return
    enteredQuestZeroRef.current = true

    const postProgress = async (body: Record<string, unknown>) => {
      const response = await fetch('/api/player/progression', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await response.json().catch(() => null)
      if (data?.progression) setProgression(data.progression)
      emitXp(data?.result)
      return data
    }

    void (async () => {
      await postProgress({ action: 'start_quest', questId: QUEST_ZERO_ID })
      await postProgress({ action: 'complete_step', questId: QUEST_ZERO_ID, stepId: 'enter-quest-zero' })
      showToast('Quest Zero', 'Find the Fire Guardian', 'quest')
    })().catch(() => {})
  }, [activeWorldId, showToast])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onProgression = (event: Event) => {
      const detail = (event as CustomEvent<PlayerProgressionState>).detail
      if (detail) setProgression(detail)
    }
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<Partial<ToastState>>).detail
      showToast(detail?.title || 'Quest updated', detail?.message || 'Progress saved', detail?.tone || 'quest', true)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
      if (!matchesControl(event.code, 'quest-log')) return
      const el = event.target as HTMLElement | null
      const tag = el?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return
      event.preventDefault()
      setQuestLogOpen(open => !open)
    }
    window.addEventListener('oasis:player-progression', onProgression)
    window.addEventListener('oasis:quest-progress-toast', onToast)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('oasis:player-progression', onProgression)
      window.removeEventListener('oasis:quest-progress-toast', onToast)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [showToast])

  const quest = progression?.quests?.find(entry => entry.questId === QUEST_ZERO_ID) || null
  const completed = useMemo(() => {
    const set = new Set<QuestZeroStepId>()
    for (const step of quest?.completedSteps || []) {
      if ((QUEST_ZERO_STEPS as readonly string[]).includes(step)) set.add(step as QuestZeroStepId)
    }
    if (progression?.spells?.some(spell => spell.spellId === 'firebolt')) set.add('unlock-firebolt')
    if (quest?.status === 'complete') set.add('complete')
    return set
  }, [progression?.spells, quest?.completedSteps, quest?.status])

  if (activeWorldId !== QUEST_ZERO_WORLD_ID) return null

  const targetHits = QUEST_ZERO_STEPS
    .filter(step => step.startsWith('hit-firebolt-target'))
    .filter(step => completed.has(step as QuestZeroStepId)).length
  const fireboltSpell = progression?.spells?.find(spell => spell.spellId === 'firebolt') || null
  const fireboltStatus = fireboltSpell
    ? `Learned Lv ${fireboltSpell.level || 1}`
    : completed.has('answer-fire-guardian')
      ? 'Trial active'
      : 'Locked'

  // The first quests use this corner while they run (components/forge/first-quests/QuestTracker.tsx).
  if (firstQuests.active) return null

  return (
    <>
      <div
        data-quest-tracker=""
        data-kit-style={kit}
        className="pointer-events-none fixed right-4 top-20 z-[calc(var(--z-hud)_+_14)] flex w-[min(330px,calc(100vw-2rem))] select-none flex-col items-end gap-2"
      >
        <button
          type="button"
          data-quest-toggle=""
          className="pointer-events-auto px-3 py-2 text-[10px] font-black uppercase tracking-[0.16em]"
          style={palette.toggle}
          onClick={() => setQuestLogOpen(open => !open)}
        >
          Quest {targetHits}/3
        </button>
        {questLogOpen && (
          <div data-quest-log="" className="w-full p-3" style={palette.panel}>
            <div className="mb-2 flex items-center justify-between gap-3">
              <div className="text-[10px] font-black uppercase tracking-[0.2em]" style={palette.heading}>Quest Zero</div>
              <div className="font-mono text-[10px] font-black" style={{ color: palette.counter }}>{targetHits}/3 targets</div>
            </div>
            <div className="space-y-1.5">
              {QUEST_ZERO_STEPS.filter(step => step !== 'meet-merlin').map(step => {
                const done = completed.has(step)
                const current = quest?.currentStepId === step
                return (
                  <div key={step} className="flex items-center gap-2 rounded border px-2 py-1.5" style={done ? palette.rowDone : current ? palette.rowCurrent : palette.rowIdle}>
                    <div className="h-2 w-2 shrink-0 rounded-full" style={{ background: done ? palette.dotDone : current ? palette.dotCurrent : palette.dotIdle }} />
                    <div className="min-w-0 flex-1 truncate text-[11px] font-black uppercase tracking-[0.09em]" style={{ color: palette.rowText }}>
                      {QUEST_ZERO_STEP_DEFS[step].name}
                    </div>
                    <div className="font-mono text-[10px]" style={{ color: palette.xpText }}>+{STEP_XP[step]}</div>
                  </div>
                )
              })}
            </div>
            <div className="mt-3 rounded border p-2" style={palette.trialBox}>
              <div className="mb-1 text-[9px] font-black uppercase tracking-[0.18em]" style={{ color: palette.trialLabel }}>Fire trial</div>
              <div className="flex items-center justify-between gap-2 rounded px-2 py-1.5" style={fireboltSpell ? palette.fireLearned : completed.has('answer-fire-guardian') ? palette.fireTrial : palette.fireLocked}>
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-orange-400 shadow-[0_0_10px_rgba(251,146,60,0.85)]" />
                  <span className="text-[11px] font-black uppercase tracking-[0.1em]">Firebolt</span>
                </div>
                <span className="font-mono text-[10px]">{fireboltStatus}</span>
              </div>
            </div>
          </div>
        )}
      </div>
      <style>{`
        @keyframes oasisQuestToastPop {
          0% { opacity: 0; transform: translate(-50%, -12px) scale(0.84); }
          18% { opacity: 1; transform: translate(-50%, 0) scale(1.05); }
          76% { opacity: 1; transform: translate(-50%, 0) scale(1); }
          100% { opacity: 0; transform: translate(-50%, -8px) scale(0.96); }
        }
        @keyframes oasisQuestBurst {
          0% { opacity: 0; transform: translate(-50%, -50%) scale(0.58) rotate(-2deg); filter: brightness(1); }
          12% { opacity: 1; transform: translate(-50%, -50%) scale(1.14) rotate(1deg); filter: brightness(1.8); }
          34% { opacity: 1; transform: translate(-50%, -50%) scale(1) rotate(0deg); filter: brightness(1.25); }
          100% { opacity: 0; transform: translate(-50%, -58%) scale(1.18) rotate(0deg); filter: brightness(1); }
        }
      `}</style>
      {burst && (
        <div
          data-quest-burst=""
          data-kit-style={kit}
          className="pointer-events-none fixed left-1/2 top-[42%] z-[calc(var(--z-hud)_+_26)] w-[min(520px,calc(100vw-2rem))] select-none px-5 py-4 text-center"
          style={{ ...palette.burst, animation: 'oasisQuestBurst 1750ms ease-out forwards' }}
        >
          <div className="text-[10px] font-black uppercase tracking-[0.26em]" style={{ color: palette.burstSub }}>Objective Complete</div>
          <div className="mt-1 text-2xl font-black uppercase tracking-[0.08em]" style={palette.burstTitle}>{burst.title}</div>
          <div className="mt-1 text-xs font-black uppercase tracking-[0.12em]" style={{ color: palette.burstSub }}>{burst.message}</div>
        </div>
      )}
      {toast && (
        <div
          data-quest-toast=""
          data-kit-style={kit}
          className="pointer-events-none fixed left-1/2 top-8 z-[calc(var(--z-hud)_+_25)] w-[min(360px,calc(100vw-2rem))] select-none p-3 text-center"
          style={{ ...palette.toast, animation: 'oasisQuestToastPop 2200ms ease-out forwards' }}
        >
          <div className="text-[10px] font-black uppercase tracking-[0.22em]" style={palette.toastTitle}>{toast.title}</div>
          <div className="mt-1 text-[12px] font-bold" style={{ color: palette.toastBody }}>{toast.message}</div>
        </div>
      )}
    </>
  )
}
