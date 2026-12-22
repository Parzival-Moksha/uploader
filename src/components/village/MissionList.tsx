'use client'

import { Fragment, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import {
  MISSION_ROW_COLUMNS,
  SILICON_ROW_COLUMNS_NARROW,
  SILICON_ROW_COLUMNS_WIDE,
  missionAsked,
  missionAskedShort,
  missionSpentText,
  missionStatusText,
  missionRowRunState,
  type MissionLane,
  type MissionListItem,
  type MissionRowRunState,
} from '../../lib/village/mission-list'
import { formatSiliconSpent, formatSiliconTokens } from '../../lib/village/silicon-accounting'
import { getWorkVowState, missionSpentSeconds, subscribeWorkVow } from './work-vow-client'

const STATUS_COLOUR = { Doing: '#6ee7b7', Next: '#fcd34d', Open: '#bae6fd', Waiting: '#fda4af', Done: '#9ca3af' } as const
const grid = { display: 'grid', gridTemplateColumns: MISSION_ROW_COLUMNS, columnGap: 6, alignItems: 'center' } as const

function useMissionRowRunState(file: string, lane: MissionLane): MissionRowRunState {
  // A primitive selector: clock ticks notify the store, but redraw only rows whose run status actually changed.
  return useSyncExternalStore(subscribeWorkVow, () => {
    const state = getWorkVowState()
    return missionRowRunState(state.snapshot?.active, file, lane, state.paused)
  }, () => null)
}

function runRowStyle(state: MissionRowRunState) {
  return {
    // Static inset edge: no animation, layout change, extra timer, or per-frame work.
    boxShadow: state ? `inset 3px 0 0 ${state === 'paused' ? '#fbbf24' : '#6ee7b7'}` : undefined,
    background: state ? (state === 'paused' ? 'rgba(251,191,36,.08)' : 'rgba(110,231,183,.08)') : undefined,
  }
}

function MissionRowTitle({ title, state }: { title: string; state: MissionRowRunState }) {
  return <span className="flex min-w-0 items-center gap-2">
    <span className="block min-w-0 flex-1 truncate whitespace-nowrap text-white" data-mindcraft="mission-row-title">{title}</span>
    {state && <span data-mindcraft="mission-row-run-state" className={`shrink-0 text-[11px] font-semibold ${state === 'paused' ? 'text-amber-200' : 'text-emerald-200'}`}>{state === 'paused' ? 'Paused' : 'Running'}</span>}
  </span>
}

/**
 * Container-query responsive Silicon mission list columns (keyed on actual list pane width, matching mindcraft-look's 560px fold):
 * - Wide (> 560px): 7 columns in one row — Mission · Owner, Prio, Est, Spent, Tokens, Asked, U/I/E.
 * - Narrow (<= 560px, e.g. dragged 320px split pane or phone): full-width title + owner/status line above 4 aligned columns — Prio, Est, Spent, Tokens.
 */
const SILICON_LIST_CONTAINER_CSS = `
.mc-silicon-list { container-type: inline-size; }
.mc-sil-grid {
  display: grid;
  grid-template-columns: ${SILICON_ROW_COLUMNS_WIDE};
  column-gap: 6px;
  align-items: center;
}
.mc-sil-wide-col { display: block; }
.mc-sil-narrow-only { display: none; }
@container (max-width: 560px) {
  .mc-scope [data-mindcraft="mission-list-header"].mc-sil-grid,
  .mc-scope [data-mindcraft="mission-row"].mc-sil-grid,
  .mc-silicon-list .mc-sil-grid {
    grid-template-columns: ${SILICON_ROW_COLUMNS_NARROW} !important;
  }
  .mc-silicon-list [data-mindcraft="mission-list-header"].mc-sil-grid > :first-child { display: none; }
  .mc-silicon-list [data-mindcraft="mission-row"].mc-sil-grid > :first-child { grid-column: 1 / -1; }
  .mc-silicon-list .mc-sil-wide-col { display: none; }
  .mc-silicon-list .mc-sil-narrow-only { display: inline; }
}
`

export function MissionListHeader({ lane = 'carbon' }: { lane?: MissionLane } = {}) {
  if (lane === 'silicon') {
    return (
      <div data-mindcraft="mission-list-header" data-lane="silicon" className="mc-sil-grid shrink-0 border-b border-white/15 px-2 py-2 text-[12px] text-white/60">
        <span>Mission · Owner</span>
        <span className="text-right">Prio</span>
        <span className="text-right" title="Optional estimate, in minutes (independent of measured agent work)">Est</span>
        <span className="text-right" title="Sum of credited agent elapsed work from the mission ledger (excludes owner review, Carbon, and machine time)">Spent</span>
        <span className="text-right" title="Reported agent tokens from the mission ledger (0 = measured zero, n/a = unreported, ~ = estimated split, * = partial coverage, ? = unavailable)">Tokens</span>
        <span className="mc-sil-wide-col text-right">Asked</span>
        <span className="mc-sil-wide-col text-right" title="Urgency / impact / ease">U/I/E</span>
      </div>
    )
  }
  return <div data-mindcraft="mission-list-header" style={grid} className="shrink-0 border-b border-white/15 px-2 py-2 text-[12px] text-white/60"><span>Mission</span><span className="text-right">Prio</span><span className="text-right" title="Estimate, in minutes">Est</span><span className="text-right" title="Your time on it so far, in minutes">Spent</span><span className="text-right">Asked</span><span className="text-right" title="Urgency / impact / ease">U/I/E</span></div>
}

function siliconSpentClass(tag: ReturnType<typeof formatSiliconSpent>['tag']): string {
  if (tag === 'ok') return 'truncate text-right text-[14px] tabular-nums text-violet-200'
  if (tag === 'unknown' || tag === 'ambiguous') return 'truncate text-right text-[14px] tabular-nums text-amber-300/85'
  return 'truncate text-right text-[14px] tabular-nums text-white/40'
}

function siliconTokenClass(tag: ReturnType<typeof formatSiliconTokens>['tag']): string {
  if (tag === 'exact' || tag === 'zero') return 'truncate text-right text-[13px] tabular-nums text-white/75'
  if (tag === 'estimated') return 'truncate text-right text-[13px] tabular-nums text-sky-200/85'
  if (tag === 'partial' || tag === 'unknown' || tag === 'ambiguous') return 'truncate text-right text-[13px] tabular-nums text-amber-200/85'
  if (tag === 'missing') return 'truncate text-right text-[12.5px] italic text-white/45'
  return 'truncate text-right text-[13px] tabular-nums text-white/40'
}

function CarbonCompactMissionRow({ item, selected, onOpen }: { item: MissionListItem; selected?: boolean; onOpen: () => void }) {
  const runState = useMissionRowRunState(item.file, 'carbon')
  // A string, so a row redraws only when its own number moves, not on every counted second.
  const spent = useSyncExternalStore(subscribeWorkVow, () => missionSpentText(missionSpentSeconds(getWorkVowState(), item.file, 'carbon')), () => '—')
  return <button type="button" data-mindcraft="mission-row" data-mission-file={item.file} data-lane="carbon" data-running={runState ? 'true' : undefined} data-paused={runState === 'paused' ? 'true' : undefined} aria-current={selected ? 'true' : undefined} onClick={onOpen}
    className={`w-full min-w-0 border-b border-white/10 px-2 py-2 text-left text-[16px] hover:bg-white/10 focus-visible:outline focus-visible:outline-amber-200${runState ? ' mc-mission-running' : ''}`}
    style={{ ...grid, ...runRowStyle(runState), opacity: item.muted && !runState ? 0.55 : 1, ...(selected ? { background: 'rgba(230,190,100,.16)' } : {}) }}
    aria-label={`${item.title}, priority ${item.priority ?? 'not scored'}, ${item.minutes === null ? 'not estimated' : `${item.minutes} minutes`}${spent === '—' ? '' : `, ${spent} spent`}${item.status ? `, ${missionStatusText(item.status)}` : ''}${runState ? `, ${runState} mission` : ''}`} title={item.title}>
    <span className="min-w-0">
      <MissionRowTitle title={item.title} state={runState} />
      {item.status && <span data-mindcraft="mission-row-status" data-status={item.status.word} className="block truncate whitespace-nowrap text-[12px] leading-tight" style={{ color: STATUS_COLOUR[item.status.word] }}>{missionStatusText(item.status)}</span>}
    </span>
    <span className="text-right tabular-nums text-amber-100">{item.priority === null ? '—' : item.priority.toFixed(2)}</span>
    <span className="truncate text-right tabular-nums text-white/75">{item.minutes ?? '—'}</span>
    <span data-mindcraft="mission-row-spent" className="truncate text-right tabular-nums text-emerald-200">{spent}</span>
    <span className="truncate text-right text-[13px] text-white/65">{missionAsked(item.asked)}</span>
    <span className="whitespace-nowrap text-right text-[13px] tabular-nums text-white/75">{item.urgency ?? '—'}/{item.impact ?? '—'}/{item.ease ?? '—'}</span>
  </button>
}

function SiliconCompactMissionRow({ item, selected, onOpen }: { item: MissionListItem; selected?: boolean; onOpen: () => void }) {
  const runState = useMissionRowRunState(item.file, 'silicon')
  const ownerLabel = item.owners || item.who || 'Unassigned'
  const isUnassigned = ownerLabel === 'Unassigned'
  const spent = formatSiliconSpent(item.accounting)
  const tokens = formatSiliconTokens(item.accounting)
  const askedFull = item.asked ? missionAsked(item.asked) : ''
  const askedShort = item.asked ? missionAskedShort(item.asked) : ''
  const ariaParts = [
    item.title,
    `assigned to ${ownerLabel}`,
    `priority ${item.priority ?? 'not scored'}`,
    item.minutes === null ? 'not estimated' : `estimated ${item.minutes} minutes`,
    `agent work ${spent.text}`,
    `tokens ${tokens.text}`,
    ...(askedFull ? [`asked ${askedFull}`] : []),
    ...(item.status ? [missionStatusText(item.status)] : []),
    ...(runState ? [`${runState} mission`] : []),
  ]
  return (
    <button
      type="button"
      data-mindcraft="mission-row"
      data-mission-file={item.file}
      data-lane="silicon"
      data-running={runState ? 'true' : undefined}
      data-paused={runState === 'paused' ? 'true' : undefined}
      aria-current={selected ? 'true' : undefined}
      onClick={onOpen}
      className={`mc-sil-grid w-full min-w-0 border-b border-white/10 px-2 py-2 text-left text-[16px] hover:bg-white/10 focus-visible:outline focus-visible:outline-amber-200${runState ? ' mc-mission-running' : ''}`}
      style={{ ...runRowStyle(runState), opacity: item.muted && !runState ? 0.55 : 1, ...(selected ? { background: 'rgba(230,190,100,.16)' } : {}) }}
      aria-label={ariaParts.join(', ')}
      title={item.title}
    >
      <span className="min-w-0">
        <MissionRowTitle title={item.title} state={runState} />
        <span className="flex min-w-0 items-baseline justify-between gap-2 text-[12px] leading-tight">
          <span
            data-mindcraft="mission-row-owner"
            data-unassigned={isUnassigned ? '1' : '0'}
            className={`min-w-0 truncate whitespace-nowrap ${isUnassigned ? 'italic text-white/45' : 'font-medium text-violet-200/90'}`}
            title={`Assigned: ${ownerLabel}`}
          >
            {ownerLabel}
          </span>
          {askedShort && (
            <span
              data-mindcraft="mission-row-asked-inline"
              className="mc-sil-narrow-only max-w-[45%] min-w-0 truncate whitespace-nowrap text-white/60"
              title={`Asked ${askedFull}`}
            >
              Asked {askedShort}
            </span>
          )}
        </span>
        {item.status && (
          <span
            data-mindcraft="mission-row-status"
            data-status={item.status.word}
            title={missionStatusText(item.status)}
            className="block min-w-0 truncate whitespace-nowrap text-[12px] leading-tight"
            style={{ color: STATUS_COLOUR[item.status.word] }}
          >
            {missionStatusText(item.status)}
          </span>
        )}
      </span>
      <span className="text-right tabular-nums text-amber-100">{item.priority === null ? '—' : item.priority.toFixed(2)}</span>
      <span className="truncate text-right tabular-nums text-white/75">{item.minutes ?? '—'}</span>
      <span data-mindcraft="mission-row-spent" data-accounting-tag={spent.tag} title={spent.title} className={siliconSpentClass(spent.tag)}>
        {spent.text}
      </span>
      <span data-mindcraft="mission-row-tokens" data-token-tag={tokens.tag} title={tokens.title} className={siliconTokenClass(tokens.tag)}>
        {tokens.text}
      </span>
      <span className="mc-sil-wide-col truncate text-right text-[13px] text-white/65" title={askedFull || undefined}>{askedShort || '—'}</span>
      <span className="mc-sil-wide-col whitespace-nowrap text-right text-[13px] tabular-nums text-white/75">{item.urgency ?? '—'}/{item.impact ?? '—'}/{item.ease ?? '—'}</span>
    </button>
  )
}

export function CompactMissionRow({ item, selected, onOpen, lane = 'carbon' }: { item: MissionListItem; selected?: boolean; onOpen: () => void; lane?: MissionLane }) {
  if (lane === 'silicon') return <SiliconCompactMissionRow item={item} selected={selected} onOpen={onOpen} />
  return <CarbonCompactMissionRow item={item} selected={selected} onOpen={onOpen} />
}

export function MissionList({ items, selected, onOpen, lane, byAgent = false, onAgent }: { items: MissionListItem[]; selected: string | null; onOpen: (file: string) => void; lane: MissionLane; byAgent?: boolean; onAgent?: (name: string) => void }) {
  const scroll = useRef<HTMLDivElement>(null)
  const anchor = useRef<{ file: string; offset: number } | null>(null)
  const capture = () => {
    const box = scroll.current
    if (!box) return
    const top = box.getBoundingClientRect().top
    const row = Array.from(box.querySelectorAll<HTMLElement>('[data-mission-file]')).find(el => el.getBoundingClientRect().bottom > top)
    anchor.current = row ? { file: row.dataset.missionFile!, offset: row.getBoundingClientRect().top - top } : null
  }
  useLayoutEffect(() => {
    const box = scroll.current
    if (!box) return
    const row = anchor.current && Array.from(box.querySelectorAll<HTMLElement>('[data-mission-file]')).find(el => el.dataset.missionFile === anchor.current?.file)
    if (row && anchor.current) box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - anchor.current.offset
    capture()
  }, [items])
  return <div className={`mc-card flex min-h-[72px] min-w-0 flex-1 flex-col overflow-hidden ${lane === 'silicon' ? 'mc-silicon-list' : ''}`} data-mindcraft="mission-list">
    {lane === 'silicon' && <style dangerouslySetInnerHTML={{ __html: SILICON_LIST_CONTAINER_CSS }} />}
    <div ref={scroll} onScroll={capture} data-mindcraft="mission-list-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ overflowAnchor: 'none' }}>
      <div className="sticky top-0 z-10 bg-[#15120e]"><MissionListHeader lane={lane} /></div>
      <ul className="m-0 list-none p-0">{items.map((item, index) => <Fragment key={item.file}>
        {byAgent && (index === 0 || items[index - 1].who !== item.who) && <li className="border-b border-white/15 bg-white/5 px-2 py-1 text-[14px]"><button type="button" onClick={() => item.who && onAgent?.(item.who)}>{item.who || 'Unassigned'}</button></li>}
        <li><CompactMissionRow item={item} selected={selected === item.file} onOpen={() => onOpen(item.file)} lane={lane} /></li>
      </Fragment>)}</ul>
      {!items.length && <div className="p-4 text-white/55">No missions in this view.</div>}
    </div>
  </div>
}
