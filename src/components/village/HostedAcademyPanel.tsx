'use client'

// ░▒▓ HOSTED ACADEMY PANEL — the real interactive WebGL skill map on the deployed demo ▓▒░
// Same cosmic wheel (academy-map-engine.ts), same agent-path highlighting, same game-styled skill
// sheet as the local Academy — fed strictly from the cleared public catalog and the visitor's own
// browser checklists (workshopSkills + workshopKeys). Zero local API calls, zero engine imports.

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLayer } from '@/lib/ui-kit/layers'
import {
  academyAgentsIn,
  academyNextStep,
  academyLaneColor,
  inAgentPath,
  nodeLook,
  type AcademyContent,
  type AcademyKeyKind,
  type AcademyNodeLook,
  type AcademySkill,
  type AcademyTraineeView,
} from '../../lib/village/village-academy'
import { FULL_MAP_PHONE_ROOM, FULL_MAP_ROOM, academyLaneLook, layoutAcademyMap } from '../../lib/village/academy-map'
import {
  HOSTED_ACADEMY_CONTENT,
  HOSTED_ACADEMY_FONT_BODY,
  HOSTED_ACADEMY_FONT_DISPLAY,
  HOSTED_ACADEMY_TYPE_CLASS,
  buildHostedTraineeView,
  hostedKeyStates,
  hostedSheetGeometry,
  readHostedAcademyAgent,
  writeHostedAcademyAgent,
} from '../../lib/village/hosted-academy'
import { askHostedSkill, askedHostedSkill, onHostedSkillAsked, registerHostedSkillSheetCloser } from '../../lib/village/hosted-academy-sheet'
import { KitButton, KitChip, KitPanel, useKitStyle } from '../ui-kit'
import { showOwnOasisNote } from '../forge/full-oasis-note'
import { SkillLabel, SkillParts, sheetBack } from './SkillParts'
import { SkillArt } from './SkillArt'
import { AcademyMapEngine, type MapNodeSpec } from './academy-map-engine'
import { setCharacterTab } from './character-store'
import { workshopKeys, workshopSkills } from './workshop-progress'

/** How big a phone opens the map at the least: names can be read. */
const PHONE_PX_PER_UNIT = 23
/** From this width on, the hint stands between the two bars on top, where it covers no skill. */
const HINT_ON_TOP_WIDTH = 980
const BUTTON =
  'rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-bold text-white/85 transition hover:bg-white/15'
const HOSTED_LOOK_WORD: Record<AcademyNodeLook, string> = {
  locked: 'locked',
  available: 'ready',
  claimed: 'tried',
  verified: 'tried',
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      area.remove()
      return ok
    } catch {
      return false
    }
  }
}

export interface HostedAcademySheetProps {
  skill: AcademySkill
  content: AcademyContent
  trainee: AcademyTraineeView
  tried: ReadonlySet<string>
  heldKeys: ReadonlySet<string>
  onClose: () => void
  onPickSkill: (skillId: string) => void
  onOpenKeychain: () => void
  onToggleTried: (skillId: string, next: boolean) => void
}

/** Browser-only skill sheet matching the local AcademySheet's look, with zero Prof or local API actions. */
export function HostedAcademySheet({
  skill,
  content,
  trainee,
  tried,
  heldKeys,
  onClose,
  onPickSkill,
  onOpenKeychain,
  onToggleTried,
}: HostedAcademySheetProps) {
  const zIndex = useLayer('village-academy', 'place', true, onClose)
  const [viewport, setViewport] = useState(() =>
    typeof window === 'undefined' ? { width: 1280, height: 800 } : { width: window.innerWidth, height: window.innerHeight },
  )
  const kit = useKitStyle()
  const box = useRef<HTMLDivElement>(null)

  // The sheet hangs at the end of the page: a keyboard goes into it as it opens, and back to where it was.
  // Where it was is noted as the sheet is drawn: a button inside that takes the focus by itself comes first otherwise.
  const [from] = useState(() => (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null))
  useEffect(() => {
    box.current?.focus({ preventScroll: true })
    return () => {
      if (from?.isConnected) from.focus({ preventScroll: true })
    }
  }, [from])

  useEffect(() => {
    registerHostedSkillSheetCloser(onClose)
    return () => registerHostedSkillSheetCloser(null)
  }, [onClose])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const color = academyLaneColor(skill.lane)
  const look = nodeLook(trainee, skill)
  const isTried = tried.has(skill.id)
  const geometry = hostedSheetGeometry(viewport.width, viewport.height)
  const positionStyle =
    geometry.side === 'right'
      ? { right: geometry.margin, top: geometry.margin, width: geometry.width, height: geometry.height }
      : { left: geometry.margin, right: geometry.margin, bottom: geometry.margin, height: geometry.height }
  const needs = skill.needs
    .map(id => content.skills.find(item => item.id === id))
    .filter((item): item is AcademySkill => Boolean(item))

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={skill.name}
      tabIndex={-1}
      data-ui-panel="village-academy"
      data-workshop="skill-detail"
      className={`fixed flex flex-col outline-none ${sheetBack(kit)}`}
      style={{ ...positionStyle, zIndex }}
    >
      <KitPanel title={skill.name} onClose={onClose} className="h-full w-full">
        <div className="flex h-full min-h-0 flex-col gap-2.5">
          <div className="min-h-0 flex-1 overflow-y-auto break-words pr-1 [scrollbar-width:thin]">
            <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
              <span data-academy-state={look} className="font-bold" style={{ borderLeft: `4px solid ${color}`, paddingLeft: 7 }}>
                {HOSTED_LOOK_WORD[look]}{look === 'verified' ? ' ✓' : ''}
              </span>
              {skill.xp > 0 && <span>{skill.xp} XP</span>}
              <span>about {skill.mins} min</span>
              <span title="Personal progress saved in this browser">
                {trainee.level.name} · {trainee.xp.score} XP{trainee.level.next ? ` / ${trainee.level.next.xp}` : ''}
              </span>
            </div>
            <div className="mb-3 flex items-start gap-3">
              <SkillArt id={skill.id} color={color} size={72} />
              <p className="min-w-0 flex-1 text-[15px] leading-snug">{skill.what}</p>
            </div>
            <SkillParts
              skill={skill}
              content={content}
              keyState={id => (heldKeys.has(id) ? 'have' : 'missing')}
              copyText={copyText}
              onOpenKeychain={onOpenKeychain}
              onPickSkill={onPickSkill}
            />
            {needs.length > 0 && (
              <div className="mt-3">
                <SkillLabel>First comes</SkillLabel>
                <div className="flex flex-wrap gap-1.5">
                  {needs.map(item => (
                    <KitChip key={item.id} data-academy-need={item.id} onClick={() => onPickSkill(item.id)} title={`Open ${item.name}`}>
                      {item.name} · {tried.has(item.id) ? 'tried' : 'not yet'}
                    </KitChip>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-col gap-1 border-t pt-2" style={{ borderColor: 'color-mix(in srgb, currentColor 25%, transparent)' }}>
            <p data-academy-own-oasis className="text-[13.5px]">It works in the Oasis on your own computer, with your own agents.</p>
            <KitButton variant="primary" data-academy-get-oasis className="min-h-[44px] w-full text-[16px]" onClick={() => void showOwnOasisNote()}>
              Get the Oasis
            </KitButton>
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <KitChip
                data-workshop-tried={skill.id}
                pressed={isTried}
                onClick={() => onToggleTried(skill.id, !isTried)}
                title={isTried ? 'Back to not tried' : 'Your own checklist, saved in this browser'}
              >
                {isTried ? 'Tried ✓' : 'I tried this skill'}
              </KitChip>
              <span className="opacity-90">Saved in this browser.</span>
            </div>
          </div>
        </div>
      </KitPanel>
    </div>
  )
}

/** Hosted visitors explore the real WebGL skill map without contacting a local API or the engine. */
export function HostedAcademyPanel({ initialSkillId = null }: { initialSkillId?: string | null } = {}) {
  const content = HOSTED_ACADEMY_CONTENT
  const saved = workshopSkills.useFlags()
  const tried = useMemo(() => new Set(content.skills.filter(skill => saved.has(skill.id)).map(skill => skill.id)), [content, saved])
  const heldKeys = workshopKeys.useFlags()
  const agents = useMemo(() => academyAgentsIn(content.skills), [content])
  const validLanes = useMemo(() => agents.map(item => item.lane), [agents])
  const [lane, setLane] = useState<string | null>(() => readHostedAcademyAgent(validLanes))
  const [agentsOpen, setAgentsOpen] = useState(true)
  useEffect(() => {
    if (typeof window !== 'undefined' && (window.innerWidth < 640 || window.innerHeight < 520)) {
      setAgentsOpen(false)
    }
  }, [])
  const [openSkillId, setOpenSkillId] = useState<string | null>(() => {
    const wanted = initialSkillId ?? askedHostedSkill()
    return wanted && content.skills.some(skill => skill.id === wanted) ? wanted : null
  })
  useEffect(() => {
    askHostedSkill(null)
    return onHostedSkillAsked(() => {
      const wanted = askedHostedSkill()
      askHostedSkill(null)
      if (wanted && content.skills.some(skill => skill.id === wanted)) setOpenSkillId(wanted)
    })
  }, [content])
  const [webglError, setWebglError] = useState<string | null>(null)
  const [listOpen, setListOpen] = useState(false)
  const [search, setSearch] = useState('')
  // Fingers get their own words, and the hint leaves once the map has been touched.
  const [touch, setTouch] = useState(false)
  const [hintGone, setHintGone] = useState(false)
  useEffect(() => {
    setTouch(window.matchMedia?.('(pointer: coarse)').matches === true)
  }, [])
  // Opening the list puts a keyboard into its search box, ahead of the skills; a finger would only get its screen keyboard.
  const searchBox = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (listOpen && !window.matchMedia?.('(pointer: coarse)').matches) searchBox.current?.focus()
  }, [listOpen])
  const overlay = useRef<HTMLDivElement>(null)
  const [overlayHeight, setOverlayHeight] = useState(0)
  const frame = useRef<HTMLDivElement>(null)
  const engine = useRef<AcademyMapEngine | null>(null)
  /** The path the map was last framed on: only another path (or an untouched map) moves the view. */
  const framedFor = useRef<string[] | null | undefined>(undefined)
  const [boardSize, setBoardSize] = useState({ width: 0, height: 0 })

  const kitStyle = useKitStyle()
  const trainee = useMemo(() => buildHostedTraineeView(saved, content), [saved, content])
  const phone = boardSize.width > 0 && boardSize.width < 640
  const layout = useMemo(() => layoutAcademyMap(content.skills, content.lanes, phone ? FULL_MAP_PHONE_ROOM : FULL_MAP_ROOM), [content, phone])
  const openSkill = useMemo(
    () => (openSkillId ? content.skills.find(skill => skill.id === openSkillId) || null : null),
    [content, openSkillId],
  )
  const activeAgent = useMemo(() => (lane ? agents.find(item => item.lane === lane) || null : null), [agents, lane])
  const focusNodeIds = useMemo(
    () => (lane ? content.skills.filter(skill => inAgentPath(skill, lane)).map(skill => skill.id) : null),
    [content, lane],
  )
  const mapInsets = useMemo(() => {
    const compact = boardSize.width > 0 && boardSize.width < 640
    if (compact) {
      // Under the bars as they really are; an unfolded list covers most of a phone, so leave the map a strip.
      return { left: 8, top: Math.min(overlayHeight || 148, Math.max(148, boardSize.height - 160)), right: 8, bottom: 32 }
    }
    return { left: 316, top: 72, right: 14, bottom: boardSize.width < HINT_ON_TOP_WIDTH ? 42 : 14 }
  }, [boardSize.width, boardSize.height, overlayHeight])

  useEffect(() => {
    if (!frame.current) return
    const canvas = document.createElement('canvas')
    canvas.dataset.academyMapCanvas = ''
    canvas.className = 'block h-full w-full touch-none'
    canvas.style.cursor = 'grab'
    frame.current.appendChild(canvas)
    let made: AcademyMapEngine
    try {
      made = new AcademyMapEngine(canvas, {
        onHover: () => {},
        onPick: id => {
          setOpenSkillId(id)
        },
      })
    } catch (error) {
      canvas.remove()
      setWebglError(error instanceof Error ? error.message : String(error))
      return
    }
    setWebglError(null)
    made.setDeclutter(true)
    engine.current = made
    framedFor.current = undefined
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
    if (process.env.NODE_ENV !== 'production') {
      ;(window as unknown as Record<string, unknown>).__oasisAcademyMap = made
    }
    return () => {
      observer.disconnect()
      made.dispose()
      canvas.remove()
      engine.current = null
      framedFor.current = undefined
      if (process.env.NODE_ENV !== 'production') {
        delete (window as unknown as Record<string, unknown>).__oasisAcademyMap
      }
    }
  }, [])

  useEffect(() => {
    const bars = overlay.current
    if (!bars) return
    const observer = new ResizeObserver(() => setOverlayHeight(bars.offsetHeight))
    observer.observe(bars)
    return () => observer.disconnect()
  }, [])

  const specsKey = useMemo(() => {
    const heldKeyIds = [...heldKeys].sort().join(',')
    const triedIds = [...tried].sort().join(',')
    return `${lane || 'all'}|${triedIds}|${heldKeyIds}`
  }, [lane, tried, heldKeys])

  useEffect(() => {
    if (!engine.current) return
    const kinds = new Map(content.keys.map(key => [key.id, key.kind]))
    const keyStateMap = hostedKeyStates(heldKeys, content.keys)
    const laneIndex = new Map(content.lanes.map((item, index) => [item.id, index]))
    const specs: MapNodeSpec[] = content.skills.map(skill => {
      const laneLook = academyLaneLook(laneIndex.get(skill.lane) ?? 0)
      const look = nodeLook(trainee, skill)
      return {
        id: skill.id,
        name: skill.short || skill.name,
        order: skill.order,
        xp: skill.xp,
        color: academyLaneColor(skill.lane),
        corners: laneLook.corners,
        pattern: laneLook.pattern,
        icon: skill.icon || null,
        keys: skill.keys.map(id => ({
          kind: kinds.get(id) || ('account' as AcademyKeyKind),
          state: keyStateMap.get(id) || ('missing' as const),
        })),
        perk: Boolean(skill.perk),
        flag: Boolean(skill.flag),
        look,
        stateWord: look === 'verified' ? 'TRIED' : undefined,
        dim: !inAgentPath(skill, lane),
      }
    })
    engine.current.setInsets(mapInsets)
    engine.current.setBoard(layout, specs, 'hosted:visitor')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, layout, specsKey, trainee])

  useEffect(() => {
    if (!engine.current || boardSize.width <= 0 || boardSize.height <= 0) return
    engine.current.setInsets(mapInsets)
    const compact = boardSize.width < 640
    const immediate = framedFor.current === undefined
    // The visitor put the map where it is: a turned phone or a folded list leaves it there.
    if (framedFor.current === focusNodeIds && engine.current.isMoved()) return
    framedFor.current = focusNodeIds
    if (focusNodeIds && focusNodeIds.length) {
      // Frame the picked agent + Core into the unobstructed area at a readable zoom (names clear at 1280px).
      engine.current.frameNodes(focusNodeIds, {
        immediate,
        pad: compact ? 2.0 : 2.3,
        maxSpan: compact ? boardSize.height / PHONE_PX_PER_UNIT : 28,
      })
    } else {
      engine.current.frameNodes(null, { immediate, pad: 2.8 })
    }
  }, [focusNodeIds, mapInsets, boardSize.width, boardSize.height])

  useEffect(() => {
    engine.current?.setSelected(openSkillId)
  }, [openSkillId])

  // The first step is ringed on the map, as in a person's own Oasis.
  const firstStep = useMemo(() => {
    const step = academyNextStep(trainee, content.skills)
    return step.kind === 'do' ? step.skill.id : null
  }, [trainee, content])
  useEffect(() => {
    engine.current?.setFocus(firstStep)
  }, [firstStep])

  useEffect(() => {
    engine.current?.setKitStyle(kitStyle)
  }, [kitStyle])

  const pickAgent = (nextLane: string | null) => {
    setLane(nextLane)
    writeHostedAcademyAgent(nextLane)
  }

  const showList = listOpen || webglError !== null
  const hintOnTop = boardSize.width >= HINT_ON_TOP_WIDTH && !showList && !hintGone
  const hint = touch ? 'drag to move · pinch to zoom · tap a skill' : 'drag to move · wheel to zoom · click a skill'
  const wanted = search.trim().toLowerCase()
  const listed = useMemo(
    () =>
      content.skills.filter(skill =>
        wanted
          ? `${skill.name} ${skill.short || ''} ${skill.what}`.toLowerCase().includes(wanted)
          : inAgentPath(skill, lane),
      ),
    [content, wanted, lane],
  )

  const triedCount = content.skills.filter(skill => tried.has(skill.id)).length
  const openKeychain = () => {
    setOpenSkillId(null)
    setCharacterTab('keys')
  }

  const sheetNode = openSkill ? (
    <HostedAcademySheet
      skill={openSkill}
      content={content}
      trainee={trainee}
      tried={tried}
      heldKeys={heldKeys}
      onClose={() => setOpenSkillId(null)}
      onPickSkill={id => setOpenSkillId(id)}
      onOpenKeychain={openKeychain}
      onToggleTried={(id, next) => workshopSkills.set(id, next)}
    />
  ) : null

  return (
    <div
      data-ui-panel="village-academy-map"
      data-workshop="skills"
      className={`absolute inset-0 overflow-hidden bg-[radial-gradient(ellipse_at_center,#0f172a_0%,#050812_70%,#02040a_100%)] text-white ${HOSTED_ACADEMY_TYPE_CLASS}`}
      style={{ fontFamily: HOSTED_ACADEMY_FONT_BODY }}
      onContextMenu={event => event.preventDefault()}
    >
      <div ref={frame} className="absolute inset-0" onPointerDown={() => setHintGone(true)} onWheel={() => setHintGone(true)} />

      {showList && (
        <div
          data-workshop="skill-tree"
          className="absolute inset-0 overflow-y-auto bg-slate-950"
          style={{ paddingLeft: mapInsets.left, paddingRight: mapInsets.right, paddingTop: mapInsets.top + 20, paddingBottom: 16 }}
        >
          <div className="mx-auto max-w-4xl">
            {webglError && (
              <p className="mb-3 rounded-lg border border-amber-300/35 bg-slate-950/85 px-3 py-2 text-xs text-amber-100">
                WebGL is unavailable in this browser ({webglError}). Pick any skill below to open its sheet.
              </p>
            )}
            <input
              ref={searchBox}
              type="search"
              data-academy-search
              aria-label="Search all skills"
              placeholder={`Search all ${content.skills.length} skills`}
              value={search}
              onChange={event => setSearch(event.target.value)}
              className="mb-3 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2 text-[16px] text-white placeholder:text-white/45 focus:border-amber-300/70 focus:outline-none sm:text-sm"
            />
            {listed.length === 0 && <p role="status" className="text-sm text-white/65">No skill matches that.</p>}
            {content.lanes.map(item => {
              const skills = listed.filter(skill => skill.lane === item.id)
              if (!skills.length) return null
              return (
                <section key={item.id} className="mb-4">
                  <h3
                    className="mb-2 border-b border-white/15 pb-1 text-xs font-bold uppercase tracking-wider"
                    style={{ color: academyLaneColor(item.id) }}
                  >
                    {item.name}
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {skills.map(skill => (
                      <button
                        key={skill.id}
                        type="button"
                        data-workshop-skill={skill.id}
                        aria-pressed={openSkillId === skill.id}
                        onClick={() => setOpenSkillId(skill.id)}
                        className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm transition ${
                          openSkillId === skill.id
                            ? 'border-amber-300 bg-amber-400/20'
                            : 'border-white/15 bg-slate-950/75 hover:bg-white/10'
                        }`}
                      >
                        <SkillArt id={skill.id} color={academyLaneColor(skill.lane)} size={40} />
                        <span className="min-w-0">
                          <span className="block font-bold">
                            {tried.has(skill.id) ? '✓ ' : ''}
                            {skill.name}
                          </span>
                          <span className="block text-[11px] text-white/55">
                            {skill.xp > 0 ? `${skill.xp} XP · ` : ''}about {skill.mins} min
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )
            })}
          </div>
        </div>
      )}

      <div ref={overlay} className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-start gap-1.5 p-2.5 sm:max-h-full sm:gap-2 sm:p-4">
        <div className="flex w-full flex-wrap items-center justify-between gap-1.5 sm:gap-3">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950 px-2.5 py-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.4)] sm:gap-2 sm:px-3 sm:py-2">
            <span
              className="flex items-baseline gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] sm:py-1 sm:text-[11.5px]"
              title="Your own checklist saved in this browser — not a checked qualification"
            >
              {triedCount === 0 ? (
                <span className="text-white/60">{content.skills.length} skills to find</span>
              ) : (
                <>
                  <span className="font-bold text-amber-300">{trainee.level.name}</span>
                  <span className="text-white/60">
                    {trainee.xp.score} XP{trainee.level.next ? ` / ${trainee.level.next.xp}` : ''}
                  </span>
                  <span className="text-white/45">
                    · {triedCount} of {content.skills.length} tried
                  </span>
                </>
              )}
            </span>
            <span className="hidden text-[10.5px] text-white/50 sm:inline">progress saved in this browser</span>
          </div>

          {hintOnTop && <div data-academy-map-hint className="min-w-0 flex-1 truncate text-center text-[11px] text-white/65">{hint}</div>}
          <div className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-slate-950 px-1.5 py-1.5 sm:px-2 sm:py-2">
            <button
              type="button"
              data-academy-map-keychain
              className={BUTTON}
              onClick={openKeychain}
              title="Which keys you hold: ticking a key lights its gem on the map"
            >
              Keys
            </button>
            {!webglError && (
              <button
                type="button"
                data-academy-map-list
                aria-pressed={listOpen}
                className={`${BUTTON} ${listOpen ? 'border-amber-300/80 bg-amber-400/25' : ''}`}
                onClick={() => setListOpen(open => !open)}
                title="Every skill as a list you can search and use with the keyboard"
              >
                {listOpen ? 'Map' : 'List'}
              </button>
            )}
            {!showList && (
              <>
            <button type="button" aria-label="Closer" className={BUTTON} onClick={() => engine.current?.zoomBy(-260)} title="Closer (wheel)">
              +
            </button>
            <button type="button" aria-label="Further" className={BUTTON} onClick={() => engine.current?.zoomBy(260)} title="Further (wheel)">
              −
            </button>
            <button
              type="button"
              data-academy-map-fit
              className={BUTTON}
              onClick={() => engine.current?.fit()}
              title="The whole map (double-click the background)"
            >
              fit
            </button>
              </>
            )}
          </div>
        </div>

        {/* Nobody has an agent here: what the skills do, where they work, and the way there (the owner, 1 Jan). */}
        <div
          data-academy-get
          className="pointer-events-auto flex w-full shrink-0 items-center gap-2 rounded-xl border border-amber-300/30 bg-slate-950 px-2.5 py-1.5 text-[12.5px] text-white/90 shadow-[0_10px_30px_rgba(0,0,0,0.4)] sm:w-[290px] sm:flex-col sm:items-start sm:px-3"
        >
          <span className="min-w-0 flex-1">This is what your agents can learn. It works in the Oasis on your own computer.</span>
          <button
            type="button"
            data-academy-get-oasis
            onClick={() => void showOwnOasisNote()}
            className="min-h-[36px] shrink-0 rounded-md border border-amber-300/50 bg-amber-400/20 px-2.5 py-1 text-[12px] font-bold text-amber-50 transition hover:bg-amber-400/35"
          >
            Get the Oasis
          </button>
        </div>

        {agents.length > 0 && (
          <div
            data-academy-agents
            data-agents-open={agentsOpen ? '1' : '0'}
            className={`pointer-events-auto w-full rounded-xl border-2 bg-slate-950 shadow-[0_14px_40px_rgba(0,0,0,0.5)] sm:flex sm:min-h-0 sm:w-[290px] sm:flex-col ${
              agentsOpen ? 'p-2.5 sm:p-3' : 'px-2.5 py-1.5 sm:p-3'
            }`}
            style={{ borderColor: `${academyLaneColor(lane || 'core')}aa` }}
          >
            <div className={`flex items-center justify-between gap-2 ${agentsOpen ? 'mb-2 items-start' : ''}`}>
              <div
                className={agentsOpen ? 'text-[17px] leading-tight text-amber-100 sm:text-[19px]' : 'truncate text-[14px] leading-tight text-amber-100 sm:text-[17px]'}
                style={{ fontFamily: HOSTED_ACADEMY_FONT_DISPLAY }}
              >
                {agentsOpen ? 'What agent do you want to build?' : `Agent path: ${activeAgent ? activeAgent.name : 'All skills'}`}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  data-academy-agent="all"
                  aria-pressed={lane === null}
                  onClick={() => pickAgent(null)}
                  className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider transition ${
                    lane === null
                      ? 'border-amber-300/80 bg-amber-400/25 text-amber-50'
                      : 'border-white/15 bg-white/5 text-white/65 hover:bg-white/15 hover:text-white'
                  }`}
                  title={`Light up all ${content.skills.length} skills on the map`}
                >
                  All
                </button>
                <button
                  type="button"
                  data-academy-agents-toggle
                  aria-expanded={agentsOpen}
                  aria-label={agentsOpen ? 'Hide agent paths' : 'Show agent paths'}
                  onClick={() => setAgentsOpen(open => !open)}
                  className="rounded-md border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] font-bold text-white/70 transition hover:bg-white/15 hover:text-white"
                >
                  {agentsOpen ? '−' : '+'}
                </button>
              </div>
            </div>
            {agentsOpen && (
              <div className="flex max-h-[38vh] flex-col gap-1.5 overflow-y-auto pr-0.5 sm:max-h-none sm:min-h-0 sm:flex-1 [&>*]:shrink-0">
                {agents.map(item => {
                  const color = academyLaneColor(item.lane)
                  const on = item.lane === lane
                  const done = content.skills.filter(
                    skill => skill.lane === item.lane && tried.has(skill.id),
                  ).length
                  return (
                    <button
                      key={item.lane}
                      type="button"
                      data-academy-agent={item.lane}
                      aria-pressed={on}
                      onClick={() => pickAgent(item.lane)}
                      className="rounded-lg border-2 px-3 py-2 text-left transition hover:brightness-125"
                      style={{
                        borderColor: on ? color : `${color}44`,
                        background: on ? `${color}26` : 'rgba(255,255,255,0.03)',
                        boxShadow: on ? `0 0 18px ${color}66, inset 0 0 12px ${color}33` : 'none',
                      }}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className="text-[17px] font-bold"
                          style={{ color: on ? '#fff' : color, fontFamily: HOSTED_ACADEMY_FONT_DISPLAY }}
                        >
                          {item.name}
                        </span>
                        <span className="text-[11px] text-white/55">
                          {done} of {item.count}
                        </span>
                      </div>
                      <div className="text-[11.5px] leading-snug text-white/70">{item.what}</div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {!showList && !hintGone && !hintOnTop && (
        <div
          data-academy-map-hint
          className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-slate-950 px-3 py-1 text-[11px] text-white/65 sm:bottom-4"
        >
          {hint}
        </div>
      )}

      {sheetNode && (typeof document !== 'undefined' ? createPortal(sheetNode, document.body) : sheetNode)}
    </div>
  )
}
