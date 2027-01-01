'use client'

// ░▒▓ MINDCRAFT DAILY PANEL — Today + Past merged into one "Daily" tab inside Stats ▓▒░
// Spec: C:/7c_oasis/docs/missions/mindcraft-night-9-dec.md (Section E, items 18–19)
//
// Absorbs what used to live in Mindcraft's removed "Today" tab (finished runs, commitments,
// manual time add/delete, earlier days) together with Today's live Carbon/Silicon breakdown
// and the vow/week view — so Stats opens on the chart first, and Daily holds Today + Past.

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import { kitConfirm } from '@/components/ui-kit'
import { missionMultiplier } from '../../lib/village/mission-xp'
import {
  formatClock,
  type MindcraftBook,
  type MindcraftDay,
  type WorkDayView,
  type WorkSnapshot,
  type WorkUnit,
} from '../../lib/village/work-vow'
import { ManualTimeForm } from './ManualTimeForm'
import { CommitHistory, CommittedList, NewMission } from './OwnMissionPanel'
import { useLiveWork } from './useLiveWork'
import { carbonRows, HowItCounts, siliconRows, useSecond, WorkRowList } from './WorkRows'
import { setWorkMission } from './work-vow-client'

const GREEN = '#34d399'
const AMBER = '#fbbf24'
const RED = '#f87171'
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const UNIT_COLOR = { mission: '#38bdf8', agent: '#c084fc', free: '#34d399', manual: '#f59e0b' }

const DAY_LABEL = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

function dayLabel(date: string): string {
  const parsed = new Date(`${date}T12:00:00Z`)
  return Number.isNaN(parsed.getTime()) ? date : DAY_LABEL.format(parsed)
}

/** Legacy narrow popup width (400px); the Stats window is 70% wider (680px) across all tabs. */
export const LEGACY_POPUP_WIDTH = 400
export const STATS_POPUP_WIDTH = 680
/** Aligned with the top-left Menu button (`top-4` = 16px) so the Stats window uses the full screen height cleanly. */
export const STATS_POPUP_TOP_DESKTOP = 16
export const STATS_POPUP_TOP_MOBILE = 116

/**
 * Pure layout geometry for the bottom-left Stats window:
 * - Fixed top anchor (`top`, never `bottom`), aligned with the top-left Menu button so the header never jumps.
 * - Consistent 680px target width (+70% over the old 400px popup), clamped to available viewport width.
 */
export function statsPopupGeometry(viewportWidth: number, left: number): {
  width: number
  top: number
  maxHeight: string
} {
  const narrow = viewportWidth <= 700
  const maxAvailable = Math.max(300, viewportWidth - left - 12)
  return {
    width: Math.min(STATS_POPUP_WIDTH, maxAvailable),
    top: narrow ? STATS_POPUP_TOP_MOBILE : STATS_POPUP_TOP_DESKTOP,
    maxHeight: narrow ? 'calc(100vh - 128px)' : 'calc(100vh - 120px)',
  }
}

function SmoothRoll({ open, children }: { open: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current as (HTMLDivElement & { inert?: boolean }) | null
    if (el) el.inert = !open
  }, [open])
  return (
    <div
      ref={ref}
      data-daily-roll={open ? 'open' : 'closed'}
      aria-hidden={!open}
      className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out motion-reduce:transition-none ${
        open ? 'grid-rows-[1fr] opacity-100 visible' : 'grid-rows-[0fr] opacity-0 invisible pointer-events-none'
      }`}
    >
      <div className="overflow-hidden">{children}</div>
    </div>
  )
}

function DayPip({ day, today, target, liveSeconds }: { day: WorkDayView; today: boolean; target: number; liveSeconds: number }) {
  const seconds = today ? liveSeconds : day.seconds
  const status = seconds >= target ? 'hit' : day.status
  const color = status === 'hit' ? GREEN : status === 'missed' ? RED : status === 'open' ? AMBER : 'rgba(255,255,255,0.3)'
  const weekday = WEEKDAYS[new Date(`${day.date}T12:00:00Z`).getUTCDay()]
  return (
    <span className="flex flex-col items-center gap-0.5" title={`${day.date}: ${formatClock(seconds)} · ${status}`}>
      <span
        className="flex h-[15px] w-[15px] items-center justify-center rounded-[4px] text-[9px] font-black leading-none"
        style={{
          border: `1.5px solid ${color}`,
          background: status === 'hit' ? color : status === 'missed' ? `${RED}33` : 'transparent',
          color: status === 'hit' ? '#04130d' : color,
          boxShadow: today ? `0 0 8px ${color}99` : undefined,
        }}
      >
        {status === 'hit' ? '✓' : status === 'missed' ? '×' : ''}
      </span>
      <span className="text-[8px] leading-none" style={{ color: today ? '#fff' : 'rgba(255,255,255,0.5)' }}>{weekday}</span>
    </span>
  )
}

interface DailyMissionPart {
  label: string
  seconds: number
  missionName?: string
  multiplier?: number
  xp?: number
}

/** A day's mission units fold into one "On missions" unit that opens into each mission, next to "With agents" (the owner, 9 Dec). */
export function groupMissionUnits(units: WorkUnit[]): WorkUnit[] {
  const missions = units.filter(u => u.kind === 'mission' && !u.parts)
  if (!missions.length) return units
  const parts: DailyMissionPart[] = missions.map(u => ({
    label: u.xp ? `${u.label} · ${Math.round(u.xp)} XP` : u.label,
    seconds: u.seconds,
    missionName: u.label,
    multiplier: missionMultiplier(u.priority),
    xp: Math.round(u.xp),
  }))
  const group: WorkUnit = {
    kind: 'mission',
    label: 'On missions',
    seconds: missions.reduce((sum, u) => sum + u.seconds, 0),
    xp: Math.round(missions.reduce((sum, u) => sum + u.xp, 0)),
    parts,
  }
  return [group, ...units.filter(u => !missions.includes(u))].sort((a, b) => b.seconds - a.seconds)
}

function DailyUnitRow({
  unit,
  date,
  onRemoveManual,
}: {
  unit: WorkUnit
  date: string
  onRemoveManual?: (date: string, index: number) => void
}) {
  const [open, setOpen] = useState(false)
  const foldable = Boolean(unit.parts?.length)
  return (
    <div className="flex flex-col gap-0.5">
      <div
        className={`flex items-start gap-2 text-[13px] text-white/90 ${foldable ? 'cursor-pointer' : ''}`}
        onClick={foldable ? () => setOpen(v => !v) : undefined}
        {...(foldable ? { role: 'button', tabIndex: 0, 'aria-expanded': open, onKeyDown: (event: React.KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpen(v => !v) } } } : {})}
      >
        <span className="mt-[6px] h-2 w-2 shrink-0 rounded-full" style={{ background: UNIT_COLOR[unit.kind] }} />
        <span className="shrink-0 whitespace-nowrap font-bold tabular-nums" style={{ color: UNIT_COLOR[unit.kind] }}>
          {formatClock(unit.seconds)}
        </span>
        <span className="min-w-0 flex-1 break-words">
          {foldable ? (open ? '▾ ' : '▸ ') : ''}
          {unit.label}
          {unit.kind === 'agent' && !unit.parts && (
            <span className="text-white/55">
              {unit.mission ? <> · on “{unit.mission}”</> : <> · no mission named</>}
              {unit.split ? <> · own {formatClock(unit.split.own)} + helpers {formatClock(unit.split.helpers)}</> : null}
              {unit.machine ? <> · machine {formatClock(unit.machine)}</> : null}
            </span>
          )}
        </span>
        {unit.kind === 'manual' && typeof unit.manualIndex === 'number' && onRemoveManual && (
          <button
            type="button"
            data-mindcraft="manual-delete"
            title="Delete this entry"
            onClick={event => {
              event.stopPropagation()
              onRemoveManual(date, unit.manualIndex as number)
            }}
            className="shrink-0 rounded border border-rose-300/40 bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-bold text-rose-100 hover:bg-rose-500/35"
          >
            delete
          </button>
        )}
      </div>
      {foldable && unit.parts && (
        <SmoothRoll open={open}>
          <div className="ml-4 flex flex-col gap-0.5 border-l border-white/10 pl-2.5 pt-0.5">
            {(unit.parts as DailyMissionPart[]).map((part, idx) =>
              typeof part.multiplier === 'number' && part.missionName ? (
                <div
                  key={`${part.label}-${idx}`}
                  data-daily-mission-part="1"
                  className="flex items-baseline justify-between gap-2 text-[12px] text-white/80"
                >
                  <span className="min-w-0 flex-1 break-words">{part.missionName}</span>
                  <span
                    data-daily-mission-cols="1"
                    className="inline-grid shrink-0 grid-cols-[auto_3.1rem_4.25rem] items-baseline gap-x-2 tabular-nums"
                  >
                    <span className="text-right font-bold">{formatClock(part.seconds)}</span>
                    <span
                      data-work-mult="1"
                      className="text-right font-semibold text-amber-200/80"
                      title={`Mission XP multiplier: ${part.multiplier.toFixed(1)}×`}
                    >
                      {part.multiplier.toFixed(1)}×
                    </span>
                    <span className="text-right text-white/55">
                      {typeof part.xp === 'number' && part.xp > 0 ? `${Math.round(part.xp)} XP` : ''}
                    </span>
                  </span>
                </div>
              ) : (
                <div key={`${part.label}-${idx}`} className="flex items-start gap-2 text-[12px] text-white/75">
                  <span className="shrink-0 whitespace-nowrap font-bold tabular-nums">{formatClock(part.seconds)}</span>
                  <span className="min-w-0 break-words">{part.label}</span>
                </div>
              ),
            )}
          </div>
        </SmoothRoll>
      )}
    </div>
  )
}

function EarlierDaysList({
  days,
  target,
  empty,
  onRemoveManual,
}: {
  days: MindcraftDay[]
  target: number | null
  empty: string
  onRemoveManual?: (date: string, index: number) => void
}) {
  const [openDays, setOpenDays] = useState<Record<string, boolean>>({})
  if (!days.length) {
    return <div className="py-2 text-[12.5px] text-white/45">{empty}</div>
  }
  const top = Math.max(1, ...days.map(d => d.seconds))
  return (
    <div className="flex flex-col gap-1.5">
      {days.map(day => {
        const isOpen = Boolean(openDays[day.date])
        const hit = target !== null && day.seconds >= target
        return (
          <div key={day.date} className="rounded border border-white/10 bg-black/20">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenDays(prev => ({ ...prev, [day.date]: !isOpen }))}
              className="flex w-full items-center gap-2.5 px-2.5 py-1.5 text-left hover:bg-white/5"
            >
              <span className="w-3 text-white/50">{isOpen ? '▾' : '▸'}</span>
              <span className="mc-strong w-[112px] shrink-0 text-[13px]">{dayLabel(day.date)}</span>
              <span className="mc-track min-w-0 flex-1">
                <span
                  className="block h-full"
                  style={{
                    width: `${(day.seconds / (target ? Math.max(target, top) : top)) * 100}%`,
                    background: hit ? GREEN : AMBER,
                  }}
                />
              </span>
              <span
                className="shrink-0 whitespace-nowrap text-right text-[14px] font-bold tabular-nums"
                style={{ color: hit ? GREEN : '#fff' }}
              >
                {formatClock(day.seconds)}
              </span>
            </button>
            <SmoothRoll open={isOpen}>
              <div className="flex flex-col gap-1 border-t border-white/10 px-2.5 py-2">
                {groupMissionUnits(day.units).map((unit, index) => (
                  <DailyUnitRow key={index} unit={unit} date={day.date} onRemoveManual={onRemoveManual} />
                ))}
                {(day.bonusXp || day.penaltyXp) ? (
                  <div className="mt-1 text-[12px] text-white/55">
                    {day.bonusXp ? <>The day was kept.</> : <>The day fell short of the vow.</>}
                  </div>
                ) : null}
              </div>
            </SmoothRoll>
          </div>
        )
      })}
    </div>
  )
}

function WhereTimeWent({ snapshot, liveSeconds }: { snapshot: WorkSnapshot; liveSeconds: number }) {
  const live = useLiveWork()
  const now = useSecond()
  const day = snapshot.summary
  if (!day) return null
  const agents = day.agentHours.agents.map(a => ({ key: a.key, name: a.name, seconds: a.totalSeconds, xp: a.xp }))
  const siliconList = siliconRows(agents, live.working, now, undefined, live.sleeps)
  const carbonTotal = Math.max(day.seconds, liveSeconds)
  const siliconTotal = Math.max(day.agentHours.totalSeconds, live.agents)
  return (
    <div className="mt-2">
      <div className="mb-0.5 flex items-baseline justify-between gap-2">
        <div className="mc-label" style={{ color: '#f1dca8' }}>Carbon</div>
        <div className="text-[12.5px] font-bold tabular-nums" style={{ color: '#f1dca8' }}>
          Total {formatClock(carbonTotal)}
          <span className="text-white/45"> · {Math.round(day.xp)} XP</span>
        </div>
      </div>
      <WorkRowList rows={carbonRows(day)} tone="carbon" empty="Nothing counted yet today." />
      <div className="my-2 border-t border-white/10" />
      <div className="mb-0.5 flex items-baseline justify-between gap-2">
        <div className="mc-label" style={{ color: '#d8b4fe' }}>Silicon</div>
        <div className="text-[12.5px] font-bold tabular-nums" style={{ color: '#d8b4fe' }}>
          Total {formatClock(siliconTotal)}
          <span className="text-white/45"> · {Math.round(day.agentHours.xp)} XP</span>
        </div>
      </div>
      <WorkRowList rows={siliconList} tone="silicon" empty="No agent has worked yet today." />
    </div>
  )
}

export interface MindcraftDailyPanelProps {
  snapshot: WorkSnapshot
  liveSeconds: number
  /** Optional preloaded work book (used in SSR / unit tests). */
  initialBook?: MindcraftBook | null
  /** Optional initial expanded state for Earlier days (defaults to closed). */
  initialPastOpen?: boolean
}

/**
 * Merged Today + Past ("Daily") tab inside the bottom-left Stats window.
 * Carries Today's live breakdown, own missions & commitments, manual time add/delete,
 * the vow week strip, and collapsible earlier days (Carbon & Agents).
 */
export function MindcraftDailyPanel({ snapshot, liveSeconds, initialBook, initialPastOpen = false }: MindcraftDailyPanelProps) {
  const [book, setBook] = useState<MindcraftBook | null>(initialBook ?? null)
  const [bookError, setBookError] = useState('')
  const [pastOpen, setPastOpen] = useState(initialPastOpen)
  const [pastWho, setPastWho] = useState<'you' | 'agents'>('you')

  const loadBook = useCallback(async () => {
    try {
      const response = await fetch('/api/village/work?mindcraft=1', { cache: 'no-store' })
      if (!response.ok) throw new Error(`work book answered ${response.status}`)
      setBook((await response.json()) as MindcraftBook)
      setBookError('')
    } catch (err) {
      setBookError(err instanceof Error ? err.message : 'Could not load earlier days')
    }
  }, [])

  useEffect(() => {
    if (!initialBook) void loadBook()
  }, [initialBook, loadBook])

  const removeManual = (date: string, index: number) => {
    const entry = book?.owner.find(day => day.date === date)?.units.find(unit => unit.manualIndex === index)
    if (!entry) return
    void kitConfirm({
      title: `Delete "${entry.label}"?`,
      body: `${formatClock(entry.seconds)} on ${date}.`,
      confirm: 'Delete',
      danger: true,
    }).then(async ok => {
      if (!ok) return
      await fetch('/api/village/work', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ manual: { date, remove: index } }),
      }).catch(() => null)
      void loadBook()
    })
  }

  const row = 'flex items-baseline justify-between gap-3'
  const stake = (date: string, status: string) => {
    const day = snapshot.commitments?.[0]?.days.find(item => item.date === date)
    if (status === 'hit') return day && day.status === 'hit' ? ` +${Math.round(day.bonusXp)} · hit` : ' · hit'
    if (status === 'missed') return ` −${Math.round(day?.penaltyXp ?? 0)} · missed`
    return ' · open'
  }

  const earlierDays = book
    ? (pastWho === 'you' ? book.owner : book.oasis).filter(day => day.date !== snapshot.date)
    : []

  return (
    <div className="mt-2 flex flex-col gap-2.5" data-mindcraft="daily-panel">
      {/* Today: live clock, own mission controls, finished runs, commitments, time rows, manual time */}
      <div className="mc-card flex flex-col gap-1.5 px-2.5 py-2" data-daily-section="today">
        <div className="flex items-baseline justify-between gap-2">
          <div className="mc-strong text-[14px]">Today · {dayLabel(snapshot.date)}</div>
          <div className="text-[16px] font-bold tabular-nums text-amber-100">
            {formatClock(liveSeconds)}
            {snapshot.targetSeconds !== null && (
              <span className="text-white/45"> / {formatClock(snapshot.targetSeconds)}</span>
            )}
          </div>
        </div>

        {!snapshot.active?.run && <NewMission />}

        {snapshot.active && !snapshot.active.run && (
          <button type="button" onClick={() => { void setWorkMission(null) }} className="mc-btn mt-1" data-tone="stop">
            ■ stop working on “{snapshot.active.title}”
          </button>
        )}

        {snapshot.runs.length > 0 && (
          <div className="flex flex-col gap-0.5 text-[12.5px]" data-daily-runs="1">
            {snapshot.runs.map((r, i) => (
              <div key={i} className="text-white/85">
                <span style={{ color: r.plannedSeconds === null || r.kept ? GREEN : RED }}>
                  {r.plannedSeconds === null || r.kept ? '✓' : '×'}
                </span>{' '}
                {r.title}: {r.plannedSeconds === null ? 'done' : r.kept ? 'kept' : 'not kept'} · {formatClock(r.seconds)}
                {r.told ? ` · notes to ${r.told}` : ''}
              </div>
            ))}
          </div>
        )}

        <CommittedList snapshot={snapshot} title="Committed: today and the coming days" />
        <CommitHistory snapshot={snapshot} />
        <WhereTimeWent snapshot={snapshot} liveSeconds={liveSeconds} />

        <div className="mt-1 pt-1 border-t border-white/10">
          <ManualTimeForm
            today={snapshot.date}
            targetSeconds={snapshot.targetSeconds ?? undefined}
            daySeconds={date => book?.owner.find(day => day.date === date)?.seconds || (date === snapshot.date ? liveSeconds : 0)}
            onSaved={() => { void loadBook() }}
          />
        </div>
      </div>

      {/* Commitments & vow week */}
      {(snapshot.commitments?.length > 0 || snapshot.week.length > 0) && (
        <div className="mc-card flex flex-col gap-2 px-2.5 py-2" data-daily-section="vow">
          {snapshot.commitments?.map((c, index) => (
            <div key={index} className="flex flex-col gap-0.5 text-[12.5px]">
              <div className="mc-label">Committed</div>
              <div className="mc-strong text-[13px]">{c.label}</div>
              <div className="text-white/70">
                A day you hit: its XP <span style={{ color: GREEN }}>×{c.multiplier}</span>. A day you miss:{' '}
                <span style={{ color: RED }}>−{c.penaltyPerMinute} XP</span> for every missing minute.
              </div>
              {c.today && (
                <div>
                  Today: finish the last {formatClock(c.today.remainingSeconds)} for{' '}
                  <span className="font-bold" style={{ color: GREEN }}>+{Math.round(c.today.bonusIfHit)} XP</span>; stop now and it costs{' '}
                  <span className="font-bold" style={{ color: RED }}>−{Math.round(c.today.penaltyIfStopped)} XP</span>.
                </div>
              )}
              <div className="text-white/70">
                So far: <span style={{ color: GREEN }}>+{Math.round(c.bonusXp)}</span> earned,{' '}
                <span style={{ color: RED }}>−{Math.round(c.penaltyXp)}</span> lost.
              </div>
            </div>
          ))}
          {snapshot.vow && snapshot.totals && (
            <div className={`${row} text-[12.5px]`}>
              <span className="text-white/60">The vow so far</span>
              <span className="font-bold tabular-nums">
                {Math.round(snapshot.totals.xp)} + {Math.round(snapshot.totals.bonusXp)} − {Math.round(snapshot.totals.penaltyXp)} = {Math.round(snapshot.totals.netXp)} XP
              </span>
            </div>
          )}
          {snapshot.week.length > 0 && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="mc-label">The week</span>
                <span className="flex items-start gap-1 normal-case tracking-normal">
                  {snapshot.week.map(day => (
                    <DayPip
                      key={day.date}
                      day={day}
                      today={day.date === snapshot.date}
                      target={snapshot.targetSeconds ?? 0}
                      liveSeconds={liveSeconds}
                    />
                  ))}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 text-[12.5px]">
                {snapshot.week.map(day => {
                  const seconds = day.date === snapshot.date ? liveSeconds : day.seconds
                  const status = seconds >= (snapshot.targetSeconds ?? Infinity) ? 'hit' : day.status
                  return (
                    <div
                      key={day.date}
                      className={row}
                      style={{ color: status === 'hit' ? GREEN : status === 'missed' ? RED : status === 'open' ? '#fff' : 'rgba(255,255,255,0.4)' }}
                    >
                      <span>{dayLabel(day.date)}</span>
                      <span className="tabular-nums">
                        {status === 'ahead' ? '–' : `${formatClock(seconds)} · ${Math.round(day.xp)} XP${stake(day.date, status)}`}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Merged Past: earlier days live right inside Daily */}
      <div className="mc-card overflow-hidden" data-daily-section="earlier-days">
        <button
          type="button"
          data-daily-toggle="earlier-days"
          aria-expanded={pastOpen}
          onClick={() => setPastOpen(v => !v)}
          className="flex w-full items-baseline justify-between gap-2 px-2.5 py-2 text-left hover:bg-white/5"
        >
          <span className="mc-strong text-[13.5px] text-white">
            {pastOpen ? '▾ ' : '▸ '}Earlier days
          </span>
          <span className="text-[11.5px] text-white/50">
            {book ? `${earlierDays.length} ${earlierDays.length === 1 ? 'day' : 'days'}` : 'loading…'}
          </span>
        </button>
        <SmoothRoll open={pastOpen}>
          <div className="flex flex-col gap-2 border-t border-white/10 px-2.5 py-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-daily-who="you"
                data-on={pastWho === 'you' ? '1' : '0'}
                aria-pressed={pastWho === 'you'}
                onClick={() => setPastWho('you')}
                className="mc-chip"
              >
                Carbon
              </button>
              <button
                type="button"
                data-daily-who="agents"
                data-on={pastWho === 'agents' ? '1' : '0'}
                aria-pressed={pastWho === 'agents'}
                onClick={() => setPastWho('agents')}
                className="mc-chip"
              >
                Silicon
              </button>
            </div>
            {bookError && <div className="text-[12px] text-rose-200">{bookError}</div>}
            <EarlierDaysList
              days={earlierDays}
              target={pastWho === 'you' ? snapshot.targetSeconds : null}
              empty={pastWho === 'you' ? 'No earlier Carbon days.' : 'No earlier Silicon days.'}
              onRemoveManual={pastWho === 'you' ? removeManual : undefined}
            />
          </div>
        </SmoothRoll>
      </div>

      <div className="border-t border-white/10 pt-1.5">
        <HowItCounts
          text={`${snapshot.rule} Time counts while this tab is visible and you did something in the last 3 minutes. Your own mission: "New mission" above (a timer; it counts outside the Oasis tab too). An agent's mission: open its panel and press "work on this".`}
        />
      </div>
    </div>
  )
}
