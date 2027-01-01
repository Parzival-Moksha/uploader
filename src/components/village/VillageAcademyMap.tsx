'use client'

// ░▒▓ VILLAGE ACADEMY MAP — the skill tree you drag and zoom: the Character menu's Skills tab ▓▒░
// A board drawn on its own canvas (academy-map-engine.ts): the core skills in the middle, every lane a
// slice, every tier a ring. Click a skill for its sheet: prompt, proof, keys, "I did it", "Ask Anorak to
// check". The menu (CharacterMenu.tsx) owns the keys, the frame and closing; this file is the board, its
// bar (set, trainee, zoom) and the HUD's way in.
//
// Not on screen, it is nothing: no canvas, no frame callback, no pointer work. The DOM here is the bar
// around the board; the skills themselves are never DOM or React.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { academyAgentsIn, academyLaneColor, academyNextStep, inAgentPath, type AcademyKeyKind } from '../../lib/village/village-academy'
import { academyLaneLook, layoutAcademyMap } from '../../lib/village/academy-map'
import { localPlayNodeLook, withLocalPlaySkills } from '../../lib/village/local-academy-play'
import { LOCAL_PLAY_LIST, isLocalAcademyPlay, nextLocalPlayInvite } from '../../lib/village/local-academy-play-ids'
import { localAcademyPlaySkills } from './workshop-progress'
import { AcademyMapEngine, type MapNodeSpec } from './academy-map-engine'
import { HostedAcademyPanel } from './HostedAcademyPanel'
import { getKeychainState, keyStates, subscribeKeychain, watchKeychainFromMap } from './keychain-store'
import {
  getAcademyState,
  mapContent,
  mapSetId,
  mapTrainee,
  openAcademyReader,
  setAcademyAgent,
  setAcademyMapSet,
  subscribeAcademy,
  useAcademyEnabled,
} from './academy-store'
import { closeCharacter, getCharacterState, openCharacter, setCharacterTab, subscribeCharacter } from './character-store'
import { KitCard, useKitStyle } from '../ui-kit'
import { showNotice } from '../forge/GlobalNotice'
import { AcademyNextStep, AcademyTraineeSelect, describeAcademyNextStep, useAcademyTrainingNote } from './AcademyGuide'
import { VILLAGE_FONT_BODY, VILLAGE_FONT_DISPLAY, VILLAGE_TYPE_CLASS } from './village-status'
import { useOasisStore } from '../../store/oasisStore'
import { canTalkTo } from './village-status'

const BUTTON = 'rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-bold text-white/85 transition hover:bg-white/15'
const GAMES_MENU_BG: Record<string, string> = {
  glass: 'rgba(12, 16, 28, 0.94)',
  forged: '#1c1710',
  parchment: '#f4ead0',
  terminal: '#050b07',
}

/** Crisp monochrome play triangle (avoids Windows emoji rendering of U+25B6 as a blue box). */
function PlayTriangle({ size = 10 }: { size?: number }) {
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} aria-hidden className="shrink-0">
      <path d="M3 2L10.2 6L3 10Z" fill="currentColor" />
    </svg>
  )
}

/** The HUD's way in. */
export function AcademyMapButton() {
  const enabled = useAcademyEnabled()
  const open = useSyncExternalStore(subscribeCharacter, () => getCharacterState().open, () => false)
  const has = useSyncExternalStore(subscribeAcademy, () => Boolean(getAcademyState().content), () => false)
  if (!enabled || !has) return null
  return (
    <button
      type="button"
      data-academy-map-button
      onClick={() => (open ? closeCharacter() : openCharacter())}
      className="shrink-0 rounded-md border border-amber-300/40 bg-amber-400/15 px-2.5 py-1 text-[11px] font-black text-amber-50 transition hover:bg-amber-400/30"
      title="Your character, your agents' skills and your keys (K)"
    >
      <span className="mr-1 rounded bg-black/40 px-1 font-mono">K</span>Character
    </button>
  )
}

const COMPACT_WIDTH = 640

/** Compact, balanced spacing for the 30-skill starter tree so faces fill the free space and zoomed-in names never collide. */
export const LOCAL_STARTER_ROOM = {
  coreRadius: 2.3,
  footprint: 2.8,
  stagger: 2.2,
  firstGap: 3.5,
  ringGap: 3.6,
  compactFirstGap: 3.5,
  compactRingGap: 3.6,
  laneLabelGap: 3.6,
  perLaneLabel: true,
} as const

/** Per-lane heading placement for the 79-skill full tree so shorter lanes keep headings close and the wheel uses the free space. */
export const LOCAL_FULL_ROOM = {
  laneLabelGap: 3.4,
  perLaneLabel: true,
} as const

/** Short plain label explaining the 30 vs 79 skill sets for newcomers. */
export function skillSetHint(sets: ReadonlyArray<{ id: string; count: number }>): string | null {
  if (sets.length < 2) return null
  const counts = sets.map(item => item.count).sort((a, b) => a - b)
  return `${counts[0]}: starter path · ${counts[counts.length - 1]}: full tree (all 5 agents)`
}

/** Free-space insets for the local skill wheel so fit() centres it clear of the bars and role box. */
export function localMapInsets(opts: {
  width: number
  height: number
  agentsOpen: boolean
  hasAgents: boolean
  overlayHeight: number
  topBarsHeight: number
}): { left: number; top: number; right: number; bottom: number } {
  const compact = opts.width > 0 && opts.width < COMPACT_WIDTH
  if (compact) {
    return {
      left: 8,
      top: Math.min(opts.overlayHeight || 148, Math.max(52, opts.height - 160)),
      right: 8,
      bottom: 32,
    }
  }
  return {
    left: opts.agentsOpen && opts.hasAgents ? 316 : 16,
    top: Math.min(180, Math.max(116, (opts.topBarsHeight || 100) + 12)),
    right: 14,
    bottom: 36,
  }
}

/** Phone bars may only fold when compact and no game/sheet, Games list, or Agent paths list is open. */
export function shouldFoldPhoneBars(opts: {
  compact: boolean
  folded: boolean
  readerOpen: boolean
  gamesOpen: boolean
  agentsOpen: boolean
}): boolean {
  return opts.compact && opts.folded && !opts.readerOpen && !opts.gamesOpen && !opts.agentsOpen
}

/** The local board with its bar, filling the box it is put in (the Character menu's Skills tab). */
function LocalSkillMapBoard() {
  const kitStyle = useKitStyle()
  const rawContent = useSyncExternalStore(subscribeAcademy, () => mapContent(), () => null)
  const content = useMemo(() => withLocalPlaySkills(rawContent), [rawContent])
  const played = localAcademyPlaySkills.useFlags()
  const trainingNote = useAcademyTrainingNote()
  const trainee = useSyncExternalStore(subscribeAcademy, () => mapTrainee(), () => null)
  const { sets, trainees, reader, readerMap, agent } = useSyncExternalStore(subscribeAcademy, getAcademyState, getAcademyState)
  const owned = useOasisStore(s => s.agentEngine.order.some(id => canTalkTo(s.agentEngine.agents[id])))
  // "What agent do you want to build?": the agents this set has; the picked one's skills light up.
  const agents = useMemo(() => (rawContent ? academyAgentsIn(rawContent.skills) : []), [rawContent])
  const lane = agents.some(item => item.lane === agent) ? agent : agents[0]?.lane ?? null
  const activeAgent = useMemo(() => (lane ? agents.find(item => item.lane === lane) || null : null), [agents, lane])
  const setId = useSyncExternalStore(subscribeAcademy, () => mapSetId(), () => null)
  const frame = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const topBars = useRef<HTMLDivElement>(null)
  const engine = useRef<AcademyMapEngine | null>(null)
  const [boardSize, setBoardSize] = useState({ width: 0, height: 0 })
  const [overlayHeight, setOverlayHeight] = useState(0)
  const [topBarsHeight, setTopBarsHeight] = useState(0)
  // Folded by default on phone widths (<640px), open by default on desktop, toggleable on both.
  const [agentsOpen, setAgentsOpen] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= COMPACT_WIDTH))
  const [agentsToggled, setAgentsToggled] = useState(false)
  const [gamesOpen, setGamesOpen] = useState(false)
  const [phoneFolded, setPhoneFolded] = useState(false)
  const [touch, setTouch] = useState(false)
  const [hintGone, setHintGone] = useState(false)
  const canFoldPhoneRef = useRef(false)
  // Which keys are held: a held key's gem is lit on every skill that lists it.
  const keychain = useSyncExternalStore(subscribeKeychain, () => getKeychainState().keys, () => getKeychainState().keys)
  useEffect(() => {
    watchKeychainFromMap(true)
    return () => watchKeychainFromMap(false)
  }, [])
  useEffect(() => {
    setTouch(window.matchMedia?.('(pointer: coarse)').matches === true)
  }, [])
  useEffect(() => {
    if (agentsToggled || boardSize.width <= 0) return
    setAgentsOpen(boardSize.width >= COMPACT_WIDTH)
  }, [boardSize.width, agentsToggled])

  const compact = boardSize.width > 0 && boardSize.width < COMPACT_WIDTH
  const canFoldPhone = shouldFoldPhoneBars({ compact, folded: true, readerOpen: Boolean(reader), gamesOpen, agentsOpen })
  canFoldPhoneRef.current = canFoldPhone
  const phoneBarsFolded = shouldFoldPhoneBars({ compact, folded: phoneFolded, readerOpen: Boolean(reader), gamesOpen, agentsOpen })
  const mapInsets = useMemo(
    () => localMapInsets({
      width: boardSize.width,
      height: boardSize.height,
      agentsOpen: !phoneBarsFolded && agentsOpen,
      hasAgents: agents.length > 0,
      overlayHeight,
      topBarsHeight,
    }),
    [boardSize.width, boardSize.height, phoneBarsFolded, agentsOpen, agents.length, overlayHeight, topBarsHeight],
  )
  const mapInsetsRef = useRef(mapInsets)
  mapInsetsRef.current = mapInsets

  useEffect(() => {
    if (!frame.current) return
    // A canvas of its own per engine: a WebGL context that was let go cannot be taken up again (React
    // runs this twice in development), and letting it go is what keeps the browser's context count down.
    const canvas = document.createElement('canvas')
    canvas.dataset.academyMapCanvas = ''
    canvas.className = 'block h-full w-full touch-none'
    canvas.style.cursor = 'grab'
    frame.current.appendChild(canvas)
    let made: AcademyMapEngine
    try {
      made = new AcademyMapEngine(canvas, {
        onHover: () => {},
        onPick: id => { setGamesOpen(false); openAcademyReader(id, true) },
        onUserMove: () => { if (canFoldPhoneRef.current) setPhoneFolded(true) },
      })
    } catch (error) {
      // No second WebGL context to be had (a lost GPU, a browser at its limit): say so and step back.
      showNotice(`The skill map could not start its canvas: ${error instanceof Error ? error.message : String(error)}`, 'error')
      canvas.remove()
      return
    }
    made.setDeclutter(true)
    engine.current = made
    const box = frame.current
    const fitCanvas = () => {
      made.resize(box.clientWidth, box.clientHeight)
      setBoardSize(prev =>
        prev.width === box.clientWidth && prev.height === box.clientHeight
          ? prev
          : { width: box.clientWidth, height: box.clientHeight },
      )
    }
    fitCanvas()
    const observer = new ResizeObserver(fitCanvas)
    observer.observe(box)
    if (process.env.NODE_ENV !== 'production') (window as unknown as Record<string, unknown>).__oasisAcademyMap = made
    return () => {
      observer.disconnect()
      made.dispose()
      canvas.remove()
      engine.current = null
      if (process.env.NODE_ENV !== 'production') delete (window as unknown as Record<string, unknown>).__oasisAcademyMap
    }
  }, [])

  useEffect(() => {
    const el = overlay.current
    if (!el) return
    const update = () => setOverlayHeight(el.offsetHeight)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const el = topBars.current
    if (!el) return
    const update = () => setTopBarsHeight(el.offsetHeight)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // The board's shape depends on the skills alone; looks on the trainee's progress + browser practice.
  const layout = useMemo(
    () => (content ? layoutAcademyMap(content.skills, content.lanes, content.skills.length <= 40 ? LOCAL_STARTER_ROOM : LOCAL_FULL_ROOM) : null),
    [content],
  )
  const nextSkillId = useMemo(() => {
    if (!rawContent) return null
    const step = academyNextStep(trainee, rawContent.skills)
    if (step.kind === 'do' || step.kind === 'check') return step.skill.id
    if (step.kind === 'pick') return nextLocalPlayInvite(played, lane)?.id ?? null
    return null
  }, [rawContent, trainee, played, lane])
  const looksKey = content ? `${lane}:${content.skills.map(skill => localPlayNodeLook(trainee, skill, played)).join(',')}` : ''
  useEffect(() => {
    if (!engine.current || !content || !layout) return
    const kinds = new Map(content.keys.map(key => [key.id, key.kind]))
    const held = keyStates(getKeychainState())
    const laneIndex = new Map(content.lanes.map((lane, index) => [lane.id, index]))
    const specs: MapNodeSpec[] = content.skills.map(skill => {
      const look = academyLaneLook(laneIndex.get(skill.lane) ?? 0)
      return {
        id: skill.id,
        name: skill.short || skill.name,
        order: skill.order,
        xp: skill.xp,
        color: academyLaneColor(skill.lane),
        corners: look.corners,
        pattern: look.pattern,
        icon: skill.icon || null,
        keys: skill.keys.map(id => ({ kind: kinds.get(id) || 'account' as AcademyKeyKind, state: held.get(id) || 'unknown' as const })),
        perk: Boolean(skill.perk),
        flag: Boolean(skill.flag),
        look: localPlayNodeLook(trainee, skill, played),
        dim: !inAgentPath(skill, lane),
        playable: isLocalAcademyPlay(skill.id),
      }
    })
    engine.current.setInsets(mapInsetsRef.current)
    engine.current.setBoard(layout, specs, `${setId}:${trainee?.key || ''}`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, layout, looksKey, trainee?.key, setId, keychain])

  useEffect(() => {
    if (!engine.current || boardSize.width <= 0 || boardSize.height <= 0) return
    engine.current.setInsets(mapInsets)
    if (!engine.current.isMoved()) engine.current.fit()
  }, [mapInsets, boardSize.width, boardSize.height, layout])

  useEffect(() => {
    engine.current?.setSelected(readerMap ? reader : null)
  }, [reader, readerMap])

  useEffect(() => {
    engine.current?.setFocus(nextSkillId)
  }, [nextSkillId])

  useEffect(() => {
    engine.current?.setKitStyle(kitStyle)
  }, [kitStyle])

  const fitInFreeSpace = () => {
    if (!engine.current) return
    engine.current.setInsets(mapInsets)
    engine.current.fit()
  }

  const toggleAgents = () => {
    setAgentsToggled(true)
    setAgentsOpen(open => !open)
  }

  const setHint = skillSetHint(sets)
  const done = rawContent && trainee ? rawContent.skills.filter(skill => trainee.skills[skill.id]?.state === 'verified').length : 0
  const playedGamesCount = LOCAL_PLAY_LIST.filter(item => played.has(item.id)).length
  const nextStepInfo = rawContent
    ? describeAcademyNextStep({ trainee, skills: rawContent.skills, played, lane, hasAgents: owned || trainees.length > 0, compact })
    : null
  const gamesMenu = gamesOpen && (
    <KitCard
      role="menu"
      aria-label="Games"
      data-academy-games-menu
      className="pointer-events-auto absolute right-0 top-full z-30 mt-1.5 w-[272px] max-w-[calc(100vw-24px)] !p-2.5 shadow-[0_16px_44px_rgba(0,0,0,0.6)]"
      style={{ color: 'var(--kit-fg, #eef1f5)', background: GAMES_MENU_BG[kitStyle] || GAMES_MENU_BG.forged }}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[11px] font-extrabold uppercase tracking-[0.14em] opacity-85">Games</span>
        <span className="text-[11px] font-semibold opacity-70">{playedGamesCount}/{LOCAL_PLAY_LIST.length}</span>
      </div>
      <div className="flex flex-col gap-1">
        {LOCAL_PLAY_LIST.map((item, idx) => {
          const isDone = played.has(item.id)
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              data-academy-game-item={item.id}
              onClick={() => {
                setGamesOpen(false)
                openAcademyReader(item.id, true)
              }}
              className="flex min-h-[40px] w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-[12.5px] font-semibold transition hover:brightness-125"
              style={{ borderColor: 'color-mix(in srgb, currentColor 18%, transparent)' }}
            >
              <span aria-hidden className="flex w-4 shrink-0 items-center justify-center text-[12px] font-bold opacity-85">
                {isDone ? '✓' : <PlayTriangle size={10} />}
              </span>
              <span className="min-w-0 flex-1 truncate">{idx + 1}. {item.title}</span>
            </button>
          )
        })}
      </div>
    </KitCard>
  )
  return (
    <div
      data-ui-panel="village-academy-map"
      data-kit-style={kitStyle}
      className={`absolute inset-0 overflow-hidden text-white ${VILLAGE_TYPE_CLASS}`}
      style={{ fontFamily: VILLAGE_FONT_BODY }}
      onContextMenu={event => event.preventDefault()}
    >
      <style>{ACADEMY_MAP_THEME_CSS}</style>
      <div ref={frame} className="absolute inset-0" onPointerDown={() => { setHintGone(true); setGamesOpen(false) }} onWheel={() => setHintGone(true)} />

      <div ref={overlay} className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-start gap-1.5 p-2.5 sm:gap-2 sm:p-4">
        {phoneBarsFolded ? (
          <div
            ref={topBars}
            data-academy-phone-folded
            className="pointer-events-auto flex w-full items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/90 px-2 py-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.45)]"
          >
            <AcademyTraineeSelect
              data="map"
              trainee={trainee}
              trainees={trainees}
              className="min-h-[40px] min-w-0 flex-1 rounded-md border border-white/15 bg-black/50 px-2 py-1 text-[12px] text-white outline-none"
            />
            {nextStepInfo?.action && (
              <button
                type="button"
                data-academy-next-open={nextStepInfo.action.skillId}
                onClick={() => openAcademyReader(nextStepInfo.action!.skillId, true)}
                className="min-h-[40px] shrink-0 rounded-md border border-amber-300/50 bg-amber-400/20 px-2.5 py-1 text-[12px] font-bold text-amber-50 transition hover:bg-amber-400/35"
              >
                {nextStepInfo.action.label}
              </button>
            )}
            <button
              type="button"
              data-academy-games-button
              aria-label={`Games (${playedGamesCount} of ${LOCAL_PLAY_LIST.length})`}
              aria-expanded={gamesOpen}
              onClick={() => { setPhoneFolded(false); setGamesOpen(true) }}
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-md border border-white/15 bg-white/5 text-white/85 transition hover:bg-white/15"
              title="Games"
            >
              <PlayTriangle size={13} />
            </button>
            <button
              type="button"
              data-academy-phone-unfold
              aria-label="Show skill controls"
              onClick={() => setPhoneFolded(false)}
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-md border border-white/15 bg-white/5 text-[14px] font-bold text-white/85 transition hover:bg-white/15"
              title="Show all controls"
            >
              ▾
            </button>
          </div>
        ) : (
        <>
        <div ref={topBars} className="flex w-full flex-col items-start gap-1.5 sm:gap-2">
          <div className="relative flex w-full flex-wrap items-center justify-between gap-1.5 sm:gap-3">
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/85 px-2.5 py-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.4)] sm:gap-2 sm:px-3 sm:py-2">
              {sets.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex overflow-hidden rounded-md border border-white/15" role="radiogroup" aria-label="Skill set">
                    {sets.map(item => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={item.id === setId}
                        data-academy-set={item.id}
                        title={item.title}
                        onClick={() => setAcademyMapSet(item.id)}
                        className={`max-w-[190px] truncate px-2 py-1 text-[11px] font-bold transition-colors sm:px-2.5 ${item.id === setId ? 'bg-amber-500 text-black' : 'bg-transparent text-white/60 hover:bg-white/10 hover:text-white'}`}
                      >
                        {item.count} skills
                      </button>
                    ))}
                  </div>
                  {setHint && <span data-academy-set-hint className="text-[10.5px] text-white/60">{setHint}</span>}
                </div>
              )}
              <label className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11.5px]">
                <span className="text-[9.5px] uppercase tracking-[0.14em] text-white/50">your agent</span>
                <AcademyTraineeSelect
                  data="map"
                  trainee={trainee}
                  trainees={trainees}
                  className="max-w-[160px] rounded border border-white/15 bg-black/50 px-1 py-0.5 text-[11.5px] text-white outline-none sm:max-w-[210px]"
                />
              </label>
              {trainee && rawContent && (
                <span
                  data-academy-trainee-progress
                  className="flex min-w-0 max-w-full items-baseline gap-1.5 overflow-hidden rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11.5px]"
                  title={`${trainee.name} — Level: verified XP plus half of the claimed XP`}
                >
                  <span data-academy-trainee-name className="min-w-0 max-w-[96px] truncate font-bold text-white/90 sm:max-w-[160px]">{trainee.name}</span>
                  <span className="shrink-0 text-white/40">·</span>
                  <span className="shrink-0 whitespace-nowrap font-bold text-amber-300">{trainee.level.name}</span>
                  <span className="shrink-0 text-white/40">·</span>
                  <span className="shrink-0 whitespace-nowrap text-white/60">{trainee.xp.score} XP{trainee.level.next ? ` / ${trainee.level.next.xp}` : ''}</span>
                  <span className="shrink-0 whitespace-nowrap text-white/45">· {done} of {rawContent.skills.length}</span>
                </span>
              )}
            </div>
            <div className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-slate-950/85 px-1.5 py-1.5 sm:px-2 sm:py-2">
              <button
                type="button"
                data-academy-games-button
                aria-expanded={gamesOpen}
                aria-haspopup="menu"
                className={BUTTON}
                onClick={() => setGamesOpen(open => !open)}
                title="Playable Academy games (progress stays in this browser)"
              >
                Games {playedGamesCount}/{LOCAL_PLAY_LIST.length}
              </button>
              <button type="button" data-academy-map-keychain className={BUTTON} onClick={() => setCharacterTab('keys')} title="Which keys you hold: a key you hold lights its gem here">Keys</button>
              <button type="button" aria-label="Closer" className={BUTTON} onClick={() => engine.current?.zoomBy(-260)} title="Closer">+</button>
              <button type="button" aria-label="Further" className={BUTTON} onClick={() => engine.current?.zoomBy(260)} title="Further">−</button>
              <button type="button" data-academy-map-fit className={BUTTON} onClick={fitInFreeSpace} title="Fit the whole map into the free space">fit</button>
            </div>
            {gamesMenu}
          </div>
          <div className="flex w-full flex-wrap items-center gap-1.5 sm:gap-2">
            {rawContent && <AcademyNextStep trainee={trainee} skills={rawContent.skills} fromMap lane={lane} compact={compact} />}
            {trainingNote && (
              <KitCard
                role="status"
                data-academy-training-note
                className="pointer-events-auto !px-2.5 !py-1.5 text-[11.5px] font-medium sm:!px-3 sm:text-[12px]"
                style={{ color: 'var(--kit-fg, #eef1f5)' }}
              >
                {trainingNote}
              </KitCard>
            )}
          </div>
        </div>

        {rawContent && agents.length > 0 && (
          <div
            data-academy-agents
            data-agents-open={agentsOpen ? '1' : '0'}
            className={`pointer-events-auto w-full rounded-xl border-2 bg-slate-950/90 shadow-[0_14px_40px_rgba(0,0,0,0.5)] sm:mt-1 sm:w-[290px] ${
              agentsOpen ? 'p-2.5 sm:p-3' : 'px-2.5 py-1.5 sm:px-3 sm:py-2'
            }`}
            style={{ borderColor: `${academyLaneColor(lane || 'core')}aa` }}
          >
            <div className={`flex items-center justify-between gap-2 ${agentsOpen ? 'mb-2 items-start' : ''}`}>
              <div
                className={agentsOpen ? 'text-[17px] leading-tight text-amber-100 sm:text-[19px]' : 'truncate text-[14px] leading-tight text-amber-100 sm:text-[16px]'}
                style={{ fontFamily: VILLAGE_FONT_DISPLAY }}
              >
                {agentsOpen ? 'What agent do you want to build?' : `Agent path: ${activeAgent ? activeAgent.name : 'All skills'}`}
              </div>
              <button
                type="button"
                data-academy-agents-toggle
                aria-expanded={agentsOpen}
                aria-label={agentsOpen ? 'Hide agent paths' : 'Show agent paths'}
                onClick={toggleAgents}
                className="shrink-0 rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-bold text-white/80 transition hover:bg-white/15 hover:text-white"
              >
                {agentsOpen ? 'Hide' : 'Show'}
              </button>
            </div>
            {agentsOpen && (
              <div className="flex max-h-[38vh] flex-col gap-1.5 overflow-y-auto pr-0.5 sm:max-h-none">
                {agents.map(item => {
                  const color = academyLaneColor(item.lane)
                  const on = item.lane === lane
                  const laneDone = trainee ? rawContent.skills.filter(skill => skill.lane === item.lane && trainee.skills[skill.id]?.state === 'verified').length : 0
                  return (
                    <button
                      key={item.lane}
                      type="button"
                      data-academy-agent={item.lane}
                      aria-pressed={on}
                      onClick={() => {
                        setAcademyAgent(item.lane)
                        // First quests: "open the Academy and pick the agent you want to build".
                        window.dispatchEvent(new CustomEvent('oasis:quest-signal', { detail: { quest: 'pick-agent' } }))
                      }}
                      className="rounded-lg border-2 px-3 py-2 text-left transition hover:brightness-125"
                      style={{ borderColor: on ? color : `${color}44`, background: on ? `${color}26` : 'rgba(255,255,255,0.03)', boxShadow: on ? `0 0 18px ${color}66, inset 0 0 12px ${color}33` : 'none' }}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[17px] font-bold" style={{ color: on ? '#fff' : color, fontFamily: VILLAGE_FONT_DISPLAY }}>{item.name}</span>
                        <span className="text-[11px] text-white/55">{laneDone} of {item.count}</span>
                      </div>
                      <div className="text-[11.5px] leading-snug text-white/70">{item.what}</div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
        </>
        )}
      </div>
      {!hintGone && !(compact && agentsOpen) && (
        <div
          data-academy-map-hint
          className="pointer-events-none absolute bottom-2 left-1/2 max-w-[calc(100%-16px)] -translate-x-1/2 truncate rounded-full bg-slate-950/90 px-2.5 py-1 text-[9.5px] uppercase tracking-[0.06em] text-white/65 sm:bottom-4 sm:px-3 sm:text-[10.5px] sm:tracking-[0.18em]"
        >
          {content ? (touch || compact ? 'drag to move · pinch to zoom · tap a skill' : 'drag to move · wheel to zoom · click a skill') : 'loading the skills…'}
        </div>
      )}
    </div>
  )
}

/** Hosted visitors get the browser-only real skill map; local API polling and engine reads never mount there. */
export function SkillMapBoard() {
  const hosted = useIsHostedOasis()
  return hosted ? <HostedAcademyPanel /> : <LocalSkillMapBoard />
}

const ACADEMY_MAP_THEME_CSS = `
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] { color: #241508; }
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] :is(.bg-slate-950\\/90, .bg-slate-950\\/85, [data-academy-agents], [data-academy-next], [data-academy-map-hint], [data-academy-phone-folded]) {
  background: rgba(248, 238, 210, 0.94) !important;
  border-color: rgba(107, 68, 35, 0.56) !important;
  color: #241508 !important;
  box-shadow: inset 0 1px 0 rgba(255,252,240,0.85), 0 8px 22px rgba(42,24,6,0.28) !important;
}
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] :is(.text-white, [class*="text-white/"], .text-amber-100, .text-amber-50) { color: #241508 !important; }
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] .text-amber-300 { color: #7c2d12 !important; }
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] :is(.bg-white\\/5, .bg-black\\/50, select) { background: rgba(255,250,236,0.88) !important; border-color: rgba(107,68,35,0.48) !important; color: #241508 !important; }
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] select option { background: #f8ecd2; color: #241508; }
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] [data-academy-set][aria-checked="true"] { background: linear-gradient(180deg, #6e4418, #52310f) !important; color: #fff6df !important; }
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] [data-academy-set][aria-checked="false"] { background: rgba(255,250,236,0.72) !important; color: #4a2a0b !important; }
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] [data-academy-next-open] { background: linear-gradient(180deg, #6e4418, #52310f) !important; border-color: #3d2108 !important; color: #fff6df !important; }
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] [data-academy-agent] { background: rgba(255,250,236,0.76) !important; border-color: rgba(107,68,35,0.45) !important; }
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] [data-academy-agent][aria-pressed="true"] { background: rgba(110,68,24,0.16) !important; border-color: #5c3312 !important; box-shadow: none !important; }
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] [data-academy-agent] span { color: #241508 !important; }
[data-ui-panel="village-academy-map"][data-kit-style="parchment"] [class*="border-white/"] { border-color: rgba(107,68,35,0.42) !important; }
[data-ui-panel="village-academy-map"][data-kit-style="glass"] :is(.bg-slate-950\\/90, .bg-slate-950\\/85, [data-academy-agents], [data-academy-next], [data-academy-map-hint], [data-academy-phone-folded]) {
  background: rgba(12, 20, 34, 0.64) !important;
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  border-color: rgba(210, 236, 255, 0.34) !important;
}
[data-ui-panel="village-academy-map"][data-kit-style="glass"] [data-academy-set][aria-checked="true"] { background: rgba(42,136,220,0.68) !important; color: #ffffff !important; }
[data-ui-panel="village-academy-map"][data-kit-style="glass"] [data-academy-next-open] { background: rgba(42,136,220,0.52) !important; border-color: rgba(143,211,255,0.82) !important; color: #ffffff !important; }
[data-ui-panel="village-academy-map"][data-kit-style="terminal"] :is(.bg-slate-950\\/90, .bg-slate-950\\/85, [data-academy-agents], [data-academy-next], [data-academy-map-hint], [data-academy-phone-folded]) {
  background: #050b07 !important;
  border-color: #22c55e !important;
  border-radius: 0 !important;
  color: #b8f8c8 !important;
  font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace !important;
}
[data-ui-panel="village-academy-map"][data-kit-style="terminal"] [data-academy-set][aria-checked="true"] { background: #22c55e !important; color: #041108 !important; }
[data-ui-panel="village-academy-map"][data-kit-style="terminal"] [data-academy-next-open] { background: #22c55e !important; border-color: #86efac !important; border-radius: 0 !important; color: #041108 !important; }
`
