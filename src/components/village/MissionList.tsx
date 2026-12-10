'use client'

import { Fragment, useLayoutEffect, useRef } from 'react'
import { MISSION_ROW_COLUMNS, missionAsked, missionStatusText, type MissionLane, type MissionListItem } from '../../lib/village/mission-list'

const STATUS_COLOUR = { Doing: '#6ee7b7', Next: '#fcd34d', Open: '#bae6fd', Waiting: '#fda4af', Done: '#9ca3af' } as const
const grid = { display: 'grid', gridTemplateColumns: MISSION_ROW_COLUMNS, columnGap: 6, alignItems: 'center' } as const
export function MissionListHeader() {
  return <div data-mindcraft="mission-list-header" style={grid} className="shrink-0 border-b border-white/15 px-2 py-2 text-[12px] text-white/60"><span>Mission</span><span className="text-right">Prio</span><span className="text-right">min</span><span className="text-right">Asked</span><span className="text-right" title="Urgency / impact / ease">U/I/E</span></div>
}
export function CompactMissionRow({ item, selected, onOpen, lane = 'carbon' }: { item: MissionListItem; selected?: boolean; onOpen: () => void; lane?: MissionLane }) {
  return <button type="button" data-mindcraft="mission-row" data-mission-file={item.file} data-lane={lane} aria-current={selected ? 'true' : undefined} onClick={onOpen}
    className="w-full min-w-0 border-b border-white/10 px-2 py-2 text-left text-[16px] hover:bg-white/10 focus-visible:outline focus-visible:outline-amber-200"
    style={{ ...grid, opacity: item.muted ? 0.55 : 1, background: selected ? 'rgba(230,190,100,.16)' : undefined }}
    aria-label={`${item.title}, priority ${item.priority ?? 'not scored'}, ${item.minutes === null ? 'not estimated' : `${item.minutes} minutes`}${item.status ? `, ${missionStatusText(item.status)}` : ''}`} title={item.title}>
    <span className="min-w-0">
      <span className="block truncate whitespace-nowrap text-white" data-mindcraft="mission-row-title">{item.title}</span>
      {item.status && <span data-mindcraft="mission-row-status" data-status={item.status.word} className="block truncate whitespace-nowrap text-[12px] leading-tight" style={{ color: STATUS_COLOUR[item.status.word] }}>{missionStatusText(item.status)}</span>}
    </span>
    <span className="text-right tabular-nums text-amber-100">{item.priority === null ? '—' : item.priority.toFixed(2)}</span>
    <span className="truncate text-right tabular-nums text-white/75">{item.minutes ?? '—'}</span>
    <span className="truncate text-right text-[13px] text-white/65">{missionAsked(item.asked)}</span>
    <span className="whitespace-nowrap text-right text-[13px] tabular-nums text-white/75">{item.urgency ?? '—'}/{item.impact ?? '—'}/{item.ease ?? '—'}</span>
  </button>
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
  return <div className="mc-card flex min-h-[72px] min-w-0 flex-1 flex-col overflow-hidden" data-mindcraft="mission-list">
    <div ref={scroll} onScroll={capture} data-mindcraft="mission-list-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ overflowAnchor: 'none' }}>
      <div className="sticky top-0 z-10 bg-[#15120e]"><MissionListHeader /></div>
      <ul className="m-0 list-none p-0">{items.map((item, index) => <Fragment key={item.file}>
        {byAgent && (index === 0 || items[index - 1].who !== item.who) && <li className="border-b border-white/15 bg-white/5 px-2 py-1 text-[14px]"><button type="button" onClick={() => item.who && onAgent?.(item.who)}>{item.who || 'Unassigned'}</button></li>}
        <li><CompactMissionRow item={item} selected={selected === item.file} onOpen={() => onOpen(item.file)} lane={lane} /></li>
      </Fragment>)}</ul>
      {!items.length && <div className="p-4 text-white/55">No missions in this view.</div>}
    </div>
  </div>
}
