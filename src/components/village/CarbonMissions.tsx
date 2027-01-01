'use client'

// ░▒▓ CARBON — Mindcraft's mission list: what the Oasis needs from the owner ▓▒░
// The owner, 2026-11-20: "the Oasis needs to employ me in the most effective way possible." Every open
// question or task for him is a file in the questions folder; this lists them, highest priority first
// (or by date, urgency, impact, ease), and opens one with its stats, its context, the options, the
// recommendation, Anorak's guess (shown only once he has answered, so it doesn't steer him), and a conversation
// composer with voice typing. Send appends a thread entry and gives the ball to the mission's agent.
// Time with Mindcraft open is counted work at valor 1 (work-vow), so answering counts.

import { dayShort } from './CarbonRow'
import { MissionList, type MissionDoneSectionProps } from './MissionList'
import { useDoneMissions } from './useDoneMissions'
import { MissionReopened, MissionThread, withoutMissionThread } from './MissionThread'
import { MissionSplitPane } from './MissionSplitPane'
import { WatchRows } from './WatchRows'
import { OwnerAskRows, useOwnerAsks } from './OwnerAskCard'
import { applySavedCarbonScore, carbonListItem } from '../../lib/village/mission-list'
import { expectedXp } from '../../lib/village/mission-xp'
import { MissionScoreEditor } from './MissionScoreEditor'
import { MissionTimerBar } from './MissionTimerBar'
import { CarbonMissionPicture } from './CarbonMissionPicture'
import { ValorSlider } from './ValorSlider'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { renderMarkdown } from '../../lib/anorak-renderers'
import { askingAgent, sortCarbon, splitCommands, type CarbonMission, type CarbonSort, type MissionHolder } from '../../lib/village/carbon-missions'
import { appendDraftText, draftText } from '../../lib/voice/village-dictation'
import { useOasisStore } from '../../store/oasisStore'
import { focusVillageAgent } from './village-actions'
import { setAgentPanelTab } from './AgentPanelTabs'
import { startOwnRun } from './work-vow-client'
import { NOW_CHANGED, nowChanged } from './NowMissions'
import { MinutesStepper } from './OwnMissionPanel'
import { embeddedAttachments } from '../../lib/village/mission-media'

/**
 * What the card embeds that does not load (Anorak, 28 Nov: his MP3 card showed "Failed to load image" and his answer
 * counted anyway): each embedded file of this Oasis is asked for once (HEAD); a miss is named in the answer box, and
 * an answer given then is kept as a note while the question stays open.
 */
export function useFailedAttachments(body: string): string[] {
  const [failed, setFailed] = useState<string[]>([])
  const key = useMemo(() => embeddedAttachments(body).map(a => `${a.url}${a.name}`).join(''), [body])
  useEffect(() => {
    let live = true
    setFailed([])
    const list = key ? key.split('').map(item => { const [url, name] = item.split(''); return { url, name } }) : []
    void Promise.all(list.map(async a => {
      try {
        const response = await fetch(a.url, { method: 'HEAD', cache: 'no-store' })
        return response.ok ? null : a.name
      } catch {
        return a.name
      }
    })).then(names => { if (live) setFailed(names.filter((n): n is string => Boolean(n))) })
    return () => { live = false }
  }, [key])
  return failed
}

const SORTS: Array<{ id: CarbonSort; label: string }> = [
  { id: 'priority', label: 'priority' },
  { id: 'oldest', label: 'oldest' },
  { id: 'newest', label: 'newest' },
  { id: 'urgency', label: 'urgency' },
  { id: 'impact', label: 'impact' },
  { id: 'ease', label: 'ease' },
]
type Filter = 'open' | 'parked' | 'answered' | 'mine' | 'all'

/** The kit's .mc-btn is a full-width block; in a row of answers each button is as wide as its words. */
const INLINE_BTN = { display: 'inline-block', width: 'auto', minWidth: 96, padding: '10px 18px 9px' } as const

/** A command from the mission, in a box with a copy button (the owner runs it himself). */
export function CommandBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div data-mindcraft="command" className="my-2 flex items-start gap-2 rounded border border-sky-300/30 bg-black/55 px-2.5 py-2">
      <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-[13.5px] leading-snug text-sky-100">{text}</pre>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500) }).catch(() => {})
        }}
        className="mc-field shrink-0 px-2 py-0.5 text-[12px] font-bold hover:brightness-125"
        title="Copy the command"
      >
        {copied ? 'copied' : 'copy'}
      </button>
    </div>
  )
}

function keepKeys(event: React.KeyboardEvent) {
  if (event.key !== 'Escape') event.stopPropagation()
}

export function CarbonMissionView({ mission, onBack, onAnswered, onSent, onMission, embedded = false, ownerPanelOf }: { mission: CarbonMission; onBack: () => void; onAnswered: (holder?: MissionHolder) => void; onSent?: (holder?: MissionHolder) => void; onMission: (next: CarbonMission) => void; embedded?: boolean; ownerPanelOf?: string }) {
  // The whole body, nothing cut; commands stand in their own box with a copy button.
  const body = useMemo(() => splitCommands(withoutMissionThread(mission.body)).map((part, index) => (part.kind === 'command'
    ? <CommandBox key={index} text={part.text} />
    : <div key={index}>{renderMarkdown(part.text)}</div>)), [mission.body])
  // Who to ask: the agent that asked (or Anorak), if it is in the village.
  const asker = useOasisStore(s => {
    const agents = s.agentEngine.order.map(id => s.agentEngine.agents[id]).filter(Boolean).map(a => ({ id: a.id, name: a.name || '' }))
    const found = askingAgent(mission.by, agents)
    return found ? `${found.id}${found.name}` : ''
  })
  const [askerId, askerName] = asker ? asker.split('') : ['', '']
  // Talk to it about this mission: its panel opens over Mindcraft with the title quoted in its box; closing it
  // comes back to this same mission (Mindcraft stays open underneath).
  const talk = () => {
    if (!askerId) return
    // Words already in its box stay (12 Dec), and a dictation running there goes on: the mission line goes after them, once.
    const about = `About the mission “${mission.title}”: `
    if (!draftText(askerId).includes(about.trim())) appendDraftText(askerId, about)
    setAgentPanelTab('thread') // its panel may be on its missions page, where there is no box to type in
    if (askerId !== ownerPanelOf) focusVillageAgent(askerId)
  }
  const answered = mission.state === 'answered'
  const xp = expectedXp(mission)
  const scored = mission.urgency !== null && mission.impact !== null && mission.ease !== null
  const [valor, setValor] = useState(1)

  return (
    <div data-mindcraft="carbon-mission" className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-y-auto text-[18px]">
      <div className="flex shrink-0 items-start gap-2">
        <MissionTimerBar mission={mission} lane="carbon" valor={valor} className="mc-timer min-w-0 flex-1" start={!(mission.by.trim().toLowerCase() === 'owner' && mission.state !== 'answered')} />
      </div>
      <div data-mindcraft={embedded ? 'gallery-reading' : 'mission-detail-scroll'} className="mc-card min-h-[72px] flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-3 py-2">
      <MissionReopened markdown={mission.markdown} />
      {!(embedded && (mission as { pictureUrl?: string | null }).pictureUrl) && <CarbonMissionPicture file={mission.file} markdown={mission.markdown} />}
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div data-mindcraft="mission-kicker" className="text-[11px] text-white/50">{mission.kind === 'task' ? 'A thing to do' : 'A question'} · asked {dayShort(mission.asked)}{mission.by ? ` by ${mission.by}` : ''}</div>
          <div className="mc-strong break-words text-[22px] leading-tight">{mission.title}</div>
        </div>
        {askerId && (
          <button type="button" data-mindcraft="talk-to-asker" onClick={talk} className="mc-btn shrink-0 px-3 py-1" style={INLINE_BTN} title={`Open ${askerName}'s conversation with this mission quoted in the draft`}>
            Talk to {askerName}
          </button>
        )}
      </div>
      {mission.sinking && <div className="text-amber-200/80">You marked this “not enough to decide” on {dayShort(mission.unclear?.date || '')}; {askerName || 'the asker'} was asked to add what is missing.</div>}
      <div data-mindcraft="expected-xp" className="shrink-0 text-[13px] text-white/60">{mission.minutes === null ? 'Not estimated' : `${xp} XP estimated · ${mission.minutes} min`} · priority {mission.priority === null ? '—' : mission.priority.toFixed(2)}</div>
      {!scored && <div className="text-[16px] text-white/70">urgency {mission.urgency ?? '—'} · impact {mission.impact ?? '—'} · ease {mission.ease ?? '—'}</div>}
      <MissionScoreEditor mission={mission} onChange={onMission} compact />
      <ValorSlider mission={mission} onChange={setValor} className="mc-valor" />
      {mission.blocks && <div className="text-white/75"><span className="text-[11px] uppercase tracking-[0.14em] text-white/50">waits on it </span>{mission.blocks}</div>}
      <div className="leading-relaxed text-white/90">
        {body}
        {mission.recommend && <div className="mt-2 border-t border-white/10 pt-2"><span className="text-[11px] uppercase tracking-[0.14em] text-white/50">recommended </span><b>{mission.recommend}</b></div>}
        {/* Anorak's guess is written before he answers and shown only after, so it never steers him. */}
        {mission.predict && answered && (
          <div className="mt-2 rounded border border-dashed border-amber-200/35 px-2 py-1 text-white/75"><span className="text-[11px] uppercase tracking-[0.14em] text-amber-200/80">Anorak guessed </span>{mission.predict}</div>
        )}
        {mission.answer && (
          <div className="mt-2 rounded border border-emerald-300/30 bg-emerald-400/5 px-2 py-1"><span className="text-[11px] uppercase tracking-[0.14em] text-emerald-200/80">your answer{mission.answered ? `, ${dayShort(mission.answered)}` : ''}{mission.took !== null ? `, ${mission.took} min` : ''} </span>{mission.answer}</div>
        )}
        {mission.by.trim().toLowerCase() === 'owner' && mission.state !== 'answered' && <StartOwn mission={mission} onStarted={onAnswered} />}
      </div>
      </div>
      <MissionThread key={`carbon:${mission.file}`} lane="carbon" mission={mission} onSent={onSent} onClose={onBack} valor={valor} />
    </div>
  )
}

/** His own mission, saved for later: start it from here (its minutes; the clock runs bottom left). */
function StartOwn({ mission, onStarted }: { mission: CarbonMission; onStarted: () => void }) {
  const [minutes, setMinutes] = useState(String(mission.minutes ?? 60))
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const start = async (openEnded: boolean) => {
    if (busy) return
    setBusy(true)
    const answer = await startOwnRun({ file: mission.file, minutes: openEnded ? null : Math.max(1, Math.round(Number(minutes) || 60)), notify: 'Anorak' })
    setBusy(false)
    setNote(answer.error ? answer.error : 'Running: its clock is bottom left; click it for notes, pause and end.')
    if (!answer.error) onStarted()
  }
  return (
    <div data-mindcraft="start-own" className="flex flex-wrap items-center gap-2" onKeyDown={keepKeys}>
      <span className="text-white/70">Your own mission.</span>
      <MinutesStepper value={minutes} onChange={setMinutes} />
      <button type="button" disabled={busy} onClick={() => { void start(false) }} className="mc-btn" style={INLINE_BTN} data-tone="go">▶ Start</button>
      <button type="button" disabled={busy} onClick={() => { void start(true) }} className="mc-btn" style={INLINE_BTN}>open-ended</button>
      {note && <span className="text-[13px] text-emerald-200/90">{note}</span>}
    </div>
  )
}

// Memo: Mindcraft re-renders every second for its live figures; this list does not use them, so the tick skips it
// (Perf, 25 Nov: hovering a row waited behind that re-render).
export const CarbonMissions = memo(CarbonMissionsList)

function CarbonMissionsList({ initialFile = null }: { initialFile?: string | null } = {}) {
  const [missions, setMissions] = useState<CarbonMission[] | null>(null)
  const [directMission, setDirectMission] = useState<CarbonMission | null>(null)
  const [error, setError] = useState('')
  const [openSort, setOpenSort] = useState<CarbonSort>('priority')
  // The answered list keeps its own order: newest done first, his ship log.
  const [doneSort, setDoneSort] = useState<CarbonSort>('newest')
  const [filter, setFilter] = useState<Filter>('open')
  const [selected, setSelected] = useState<string | null>(initialFile)
  const sort = filter === 'answered' ? doneSort : openSort
  const setSort = filter === 'answered' ? setDoneSort : setOpenSort
  const loadVersion = useRef(0)
  const asks = useOwnerAsks()
  const doneOrder: 'newest' | 'oldest' = filter === 'answered' && doneSort === 'oldest' ? 'oldest' : 'newest'
  const useLazyDone = filter === 'open' || (filter === 'answered' && (doneSort === 'newest' || doneSort === 'oldest'))
  const done = useDoneMissions<CarbonMission>('/api/village/questions', doneOrder)
  const syncDoneTotal = done.syncTotal
  const refreshLoadedDone = done.refreshLoaded
  const needsAll = filter === 'all' || filter === 'mine' || (filter === 'answered' && !useLazyDone)

  const load = useCallback(async () => {
    const version = ++loadVersion.current
    try {
      const url = needsAll ? '/api/village/questions' : '/api/village/questions?scope=open'
      const response = await fetch(url, { cache: 'no-store' })
      const data = await response.json() as { missions?: CarbonMission[]; doneCount?: number; error?: string }
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
      if (version !== loadVersion.current) return
      const next = data.missions || []
      setMissions(next)
      if (typeof data.doneCount === 'number') syncDoneTotal(data.doneCount)
      else syncDoneTotal(next.filter(m => m.state === 'answered').length)
      setError(data.error || '')
      void refreshLoadedDone()
    } catch (problem) {
      if (version === loadVersion.current) setError(problem instanceof Error ? problem.message : String(problem))
    }
  }, [needsAll, syncDoneTotal, refreshLoadedDone])
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 30_000)
    const reload = () => { void load() }
    window.addEventListener(NOW_CHANGED, reload)
    return () => { loadVersion.current++; window.clearInterval(timer); window.removeEventListener(NOW_CHANGED, reload) }
  }, [load])

  // Deep-link fallback: if opened directly on an old answered mission before scrolling into DONE, fetch that single file.
  useEffect(() => {
    if (!selected || !missions) { setDirectMission(null); return }
    if (missions.some(m => m.file === selected) || done.items.some(m => m.file === selected)) {
      setDirectMission(null)
      return
    }
    let live = true
    void fetch(`/api/village/questions?file=${encodeURIComponent(selected)}`, { cache: 'no-store' })
      .then(r => r.ok ? r.json() as Promise<{ mission?: CarbonMission }> : null)
      .then(data => { if (live && data?.mission) setDirectMission(data.mission) })
      .catch(() => {})
    return () => { live = false }
  }, [selected, missions, done.items])

  // Switching Show -> answered (date-ordered) loads the first 35 finished missions immediately.
  useEffect(() => {
    if (filter === 'answered' && useLazyDone && !done.initialized) void done.loadMore()
  }, [filter, useLazyDone, done.initialized, done.loadMore])

  const shown = useMemo(() => {
    if (filter === 'answered' && useLazyDone) return []
    return sortCarbon((missions || []).filter(m => filter === 'all' || (filter === 'mine' ? m.by.trim().toLowerCase() === 'owner' : m.state === filter)), sort)
  }, [missions, filter, useLazyDone, sort])
  const open = (missions || []).filter(m => m.state === 'open' && m.holder !== 'silicon')
  const rows = useMemo(() => shown.map(carbonListItem), [shown])
  const doneRows = useMemo(() => done.items.map(carbonListItem), [done.items])
  const doneSection: MissionDoneSectionProps | null = useLazyDone
    ? {
        items: doneRows,
        total: done.total,
        hasMore: done.hasMore,
        loading: done.loading,
        error: done.error,
        initialized: done.initialized,
        onLoadMore: () => { void done.loadMore() },
        headingOnly: filter === 'answered',
        orderLabel: doneOrder === 'oldest' ? 'Oldest finished first' : 'Newest finished first',
      }
    : null
  const current = selected
    ? (missions || []).find(m => m.file === selected)
      || done.items.find(m => m.file === selected)
      || (directMission?.file === selected ? directMission : null)
    : null
  const missionChanged = (holder?: MissionHolder) => {
    if (holder && current) setMissions(list => (list || []).map(m => m.file === current.file ? { ...m, holder } : m))
    void load()
    nowChanged()
  }

  if (!missions) return <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2">
    <OwnerAskRows />
    <div className="p-4 text-white/55">{error ? `Can't read the missions: ${error}` : 'Reading the missions…'}</div>
  </div>

  const list = <div className="flex h-full min-h-0 min-w-0 flex-col gap-2">
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-[14px]">
      <button type="button" className="mc-field px-2 py-1" onClick={() => setSelected(null)}>All missions · {open.length + asks.length} need you</button>
      <div className="flex gap-2">
        <label className="mc-field px-2 py-1">Sort <select aria-label="Sort missions" value={sort} onChange={event => setSort(event.target.value as CarbonSort)} onKeyDown={keepKeys}>{SORTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label className="mc-field px-2 py-1">Show <select aria-label="Show missions" value={filter} onChange={event => setFilter(event.target.value as Filter)} onKeyDown={keepKeys}><option value="open">open</option><option value="parked">later</option><option value="mine">mine</option><option value="answered">answered</option><option value="all">all</option></select></label>
      </div>
    </div>
    <OwnerAskRows />
    {filter === 'open' && <WatchRows />}
    <MissionList items={rows} lane="carbon" selected={selected} onOpen={setSelected} doneSection={doneSection} />
  </div>
  return <div data-mindcraft="carbon" className="flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">
    <MissionSplitPane lane="carbon" list={list} detail={current ? <CarbonMissionView key={current.file} mission={current} onBack={() => setSelected(null)} onAnswered={missionChanged} onSent={missionChanged} onMission={next => {
      setMissions(list => applySavedCarbonScore(list, current.markdown, next))
      void load()
    }} /> : null} />
  </div>
}
