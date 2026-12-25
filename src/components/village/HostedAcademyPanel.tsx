'use client'

// ░▒▓ HOSTED ACADEMY PANEL — the real interactive WebGL skill map on the deployed demo ▓▒░
// Same cosmic wheel (academy-map-engine.ts), same agent-path highlighting, same game-styled skill
// sheet as the local Academy — fed strictly from the cleared public catalog and the visitor's own
// browser checklists (workshopSkills + workshopKeys). Zero local API calls, zero engine imports.

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLayer } from '@/lib/ui-kit/layers'
import {
  ACADEMY_KEY_COLOR,
  academyAgentsIn,
  academyLaneColor,
  inAgentPath,
  nodeLook,
  type AcademyContent,
  type AcademyKeyKind,
  type AcademyNodeLook,
  type AcademySkill,
  type AcademyTraineeView,
} from '../../lib/village/village-academy'
import { academyLaneLook, layoutAcademyMap } from '../../lib/village/academy-map'
import {
  HOSTED_ACADEMY_CONTENT,
  HOSTED_ACADEMY_FONT_BODY,
  HOSTED_ACADEMY_FONT_DISPLAY,
  HOSTED_ACADEMY_TYPE_CLASS,
  buildHostedTraineeView,
  hostedKeyStates,
  hostedNextStep,
  hostedSheetGeometry,
  readHostedAcademyAgent,
  writeHostedAcademyAgent,
} from '../../lib/village/hosted-academy'
import { registerHostedSkillSheetCloser } from '../../lib/village/hosted-academy-sheet'
import { AcademyMapEngine, type MapNodeSpec } from './academy-map-engine'
import { setCharacterTab } from './character-store'
import { workshopKeys, workshopSkills } from './workshop-progress'

const BUTTON =
  'rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-bold text-white/85 transition hover:bg-white/15'
const KIND_WORD: Record<AcademyKeyKind, string> = {
  subscription: 'subscription',
  api: 'API key',
  account: 'account',
  hardware: 'hardware',
}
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

function Label({ children }: { children: string }) {
  return <div className="mb-1 text-[9.5px] uppercase tracking-[0.2em] text-white/45">{children}</div>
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
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle')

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

  useEffect(() => {
    setCopyState('idle')
  }, [skill.id])

  const color = academyLaneColor(skill.lane)
  const look = nodeLook(trainee, skill)
  const isTried = tried.has(skill.id)
  const geometry = hostedSheetGeometry(viewport.width, viewport.height)
  const positionStyle =
    geometry.side === 'right'
      ? { right: geometry.margin, top: geometry.margin, width: geometry.width, height: geometry.height }
      : { left: geometry.margin, right: geometry.margin, bottom: geometry.margin, height: geometry.height }
  const smallButton =
    'rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[10.5px] font-bold text-white/85 transition hover:bg-white/15'
  const keys = skill.keys.map(
    id => content.keys.find(key => key.id === id) || { id, name: id, short: id, kind: 'account' as const, cost: '', link: '' },
  )
  const needs = skill.needs
    .map(id => content.skills.find(item => item.id === id))
    .filter((item): item is AcademySkill => Boolean(item))

  const copyPrompt = async () => {
    const ok = await copyText(skill.prompt)
    setCopyState(ok ? 'copied' : 'error')
  }

  return (
    <div
      data-ui-panel="village-academy"
      data-workshop="skill-detail"
      className={`fixed flex flex-col gap-2.5 rounded-xl border bg-slate-950/95 p-3.5 text-white shadow-[0_24px_70px_rgba(0,0,0,0.55)] backdrop-blur-xl ${HOSTED_ACADEMY_TYPE_CLASS}`}
      style={{ ...positionStyle, zIndex, borderColor: `${color}88`, fontFamily: HOSTED_ACADEMY_FONT_BODY }}
    >
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-[0.26em]" style={{ color }}>
            Your quest · {skill.lane} · skill {skill.order}
          </div>
          <div
            className="break-words text-[24px] font-bold leading-tight tracking-wide"
            style={{ fontFamily: HOSTED_ACADEMY_FONT_DISPLAY }}
          >
            {skill.name}
          </div>
        </div>
        <button type="button" data-academy-sheet-close className={`${smallButton} text-[12px]`} onClick={onClose} title="Close (Esc)">
          ✕
        </button>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5 text-[11.5px]">
        <span
          className="flex items-baseline gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 py-0.5"
          title="Personal progress saved in this browser"
        >
          <span className="font-bold text-amber-300">{trainee.level.name}</span>
          <span className="text-white/60">
            {trainee.xp.score} XP{trainee.level.next ? ` / ${trainee.level.next.xp}` : ''}
          </span>
        </span>
        <span
          data-academy-state={look}
          className="rounded-md border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.14em]"
          style={{
            borderColor: look === 'locked' ? '#4b5563' : `${color}aa`,
            color: look === 'locked' ? '#9ca3af' : color,
            background: look === 'verified' ? `${color}22` : 'transparent',
          }}
        >
          {HOSTED_LOOK_WORD[look]}
          {look === 'verified' ? ' ✓' : ''}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto break-words pr-2 text-[12.5px] leading-relaxed text-white/90">
        <Label>Your quest</Label>
        <div className="mb-3 text-[15px] leading-snug text-white">{skill.what}</div>

        {skill.menu && skill.menu.length > 0 && (
          <>
            <Label>It asks you</Label>
            <div data-academy-menu className="mb-3 flex flex-col gap-1">
              {skill.menu.map(item => (
                <div key={item.label} className="rounded-md border border-white/10 bg-white/5 px-2 py-1">
                  <span className="font-bold" style={{ color }}>
                    {item.label}
                  </span>
                  <span className="text-white/85"> · {item.options}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="mb-1 flex items-center justify-between gap-2">
          <Label>Try this in your AI</Label>
          <button
            type="button"
            data-academy-copy
            data-workshop-copy
            className={`${smallButton} ${copyState === 'copied' ? 'border-emerald-300/50 bg-emerald-400/20 text-emerald-50' : ''}`}
            onClick={() => {
              void copyPrompt()
            }}
          >
            {copyState === 'copied' ? 'Copied ✓' : 'Copy prompt'}
          </button>
        </div>
        <div
          tabIndex={0}
          data-workshop="prompt"
          className="mb-3 select-text whitespace-pre-wrap rounded-lg border border-white/12 bg-black/45 px-3 py-2 font-mono text-[12px] leading-relaxed text-emerald-50"
        >
          {skill.prompt}
        </div>
        {copyState === 'error' && (
          <p role="status" className="mb-3 text-[12px] text-amber-200">
            Select the prompt above and copy it with your keyboard.
          </p>
        )}

        <Label>See if it works</Label>
        <div className="mb-3">{skill.proof}</div>

        {keys.length > 0 && (
          <>
            <Label>{keys.length > 1 ? 'Keys: any one of these is enough' : 'Key'}</Label>
            <div className="mb-3 flex flex-col gap-1">
              {keys.map(key => {
                const have = heldKeys.has(key.id)
                return (
                  <div
                    key={key.id}
                    data-academy-key={key.id}
                    data-key-state={have ? 'have' : 'missing'}
                    className="flex items-start gap-2 rounded-md border border-white/10 bg-white/5 px-2 py-1"
                  >
                    <span
                      className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                      style={
                        have
                          ? {
                              background: ACADEMY_KEY_COLOR[key.kind],
                              boxShadow: `0 0 8px ${ACADEMY_KEY_COLOR[key.kind]}`,
                              border: '1.5px solid #fff',
                            }
                          : { border: `1.5px solid ${ACADEMY_KEY_COLOR[key.kind]}88` }
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-bold text-white">{key.name}</span>
                        <span
                          className="text-[9.5px] uppercase tracking-[0.14em]"
                          style={{ color: ACADEMY_KEY_COLOR[key.kind] }}
                        >
                          {KIND_WORD[key.kind]}
                        </span>
                        {have && (
                          <span className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-emerald-300">
                            you have it
                          </span>
                        )}
                      </div>
                      {key.cost && <div className="text-[11.5px] text-white/65">{key.cost}</div>}
                    </div>
                    {key.link && (
                      <a
                        href={key.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 text-[11px] font-bold text-sky-300 hover:underline"
                      >
                        get it ↗
                      </a>
                    )}
                  </div>
                )
              })}
              {skill.way && <div className="text-[11.5px] text-white/60">Easiest way: {skill.way}</div>}
              <button
                type="button"
                data-academy-open-keychain
                className="self-start text-[11px] font-bold text-amber-200 hover:underline"
                onClick={onOpenKeychain}
              >
                open the keychain
              </button>
            </div>
          </>
        )}

        <div className="mb-3 flex flex-wrap gap-1.5">
          {skill.xp > 0 && (
            <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5">
              <span className="font-bold" style={{ color }}>
                {skill.xp} XP
              </span>
            </span>
          )}
          <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-white/75">
            about {skill.mins} min
          </span>
        </div>

        {needs.length > 0 && (
          <>
            <Label>Needs first</Label>
            <div className="flex flex-wrap gap-1.5">
              {needs.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={smallButton}
                  onClick={() => onPickSkill(item.id)}
                  title="Open this skill"
                >
                  {item.name} · {tried.has(item.id) ? 'tried' : 'not yet'}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-1 border-t border-white/10 pt-2.5">
        <div className="flex items-center gap-2">
          <label
            data-workshop-tried={skill.id}
            className="flex flex-1 cursor-pointer items-center justify-center gap-2.5 rounded-xl border-2 px-4 py-3 text-[20px] font-bold tracking-wide text-white transition hover:brightness-125"
            style={{
              fontFamily: HOSTED_ACADEMY_FONT_DISPLAY,
              borderColor: color,
              background: isTried
                ? `linear-gradient(180deg, ${color}77, ${color}33)`
                : `linear-gradient(180deg, ${color}45, ${color}1c)`,
              boxShadow: `0 0 22px ${color}55, inset 0 0 14px ${color}33`,
            }}
          >
            <input
              type="checkbox"
              checked={isTried}
              onChange={event => onToggleTried(skill.id, event.target.checked)}
              className="h-4 w-4 cursor-pointer accent-amber-300"
            />
            <span>{isTried ? 'Tried ✓' : 'I tried this skill'}</span>
          </label>
          {isTried && (
            <button
              type="button"
              data-workshop-reset
              onClick={() => onToggleTried(skill.id, false)}
              className={smallButton}
              title="Uncheck this skill"
            >
              undo
            </button>
          )}
        </div>
        <div className="text-[10.5px] text-white/55">
          Saved in this browser. Your own checklist — not a checked qualification.
        </div>
      </div>
    </div>
  )
}

/** Hosted visitors explore the real WebGL skill map without contacting a local API or the engine. */
export function HostedAcademyPanel({ initialSkillId = null }: { initialSkillId?: string | null } = {}) {
  const content = HOSTED_ACADEMY_CONTENT
  const tried = workshopSkills.useFlags()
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
  const [openSkillId, setOpenSkillId] = useState<string | null>(() =>
    initialSkillId && content.skills.some(skill => skill.id === initialSkillId) ? initialSkillId : null,
  )
  const [webglError, setWebglError] = useState<string | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const engine = useRef<AcademyMapEngine | null>(null)
  const initialFramed = useRef(false)
  const [boardSize, setBoardSize] = useState({ width: 0, height: 0 })

  const trainee = useMemo(() => buildHostedTraineeView(tried, content), [tried, content])
  const layout = useMemo(() => layoutAcademyMap(content.skills, content.lanes), [content])
  const nextStep = useMemo(() => hostedNextStep(trainee, content, lane), [trainee, content, lane])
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
      return { left: 8, top: agentsOpen ? 230 : 148, right: 8, bottom: 36 }
    }
    return { left: agentsOpen ? 316 : 16, top: 112, right: 16, bottom: 38 }
  }, [boardSize.width, agentsOpen])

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
    engine.current = made
    initialFramed.current = false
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
      initialFramed.current = false
      if (process.env.NODE_ENV !== 'production') {
        delete (window as unknown as Record<string, unknown>).__oasisAcademyMap
      }
    }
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
    const immediate = !initialFramed.current
    initialFramed.current = true
    if (focusNodeIds && focusNodeIds.length) {
      // Frame the picked agent + Core into the unobstructed area at a readable zoom (names clear at 1280px).
      engine.current.frameNodes(focusNodeIds, {
        immediate,
        pad: compact ? 2.0 : 2.3,
        maxSpan: compact ? 38 : 28,
      })
    } else {
      engine.current.frameNodes(null, { immediate, pad: 2.8 })
    }
  }, [focusNodeIds, mapInsets, boardSize.width, boardSize.height])

  useEffect(() => {
    engine.current?.setSelected(openSkillId)
  }, [openSkillId])

  const pickAgent = (nextLane: string | null) => {
    setLane(nextLane)
    writeHostedAcademyAgent(nextLane)
  }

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
      <div ref={frame} className="absolute inset-0" />

      {webglError && (
        <div
          data-workshop="skill-tree"
          className="absolute inset-0 overflow-y-auto px-4 pb-12 pt-36"
        >
          <div className="mx-auto max-w-4xl">
            <p className="mb-3 rounded-lg border border-amber-300/35 bg-slate-950/85 px-3 py-2 text-xs text-amber-100">
              WebGL is unavailable in this browser ({webglError}). Pick any skill below to open its sheet.
            </p>
            {content.lanes
              .filter(item => !lane || item.id === lane || item.id === 'core')
              .map(item => {
                const skills = content.skills.filter(skill => skill.lane === item.id)
                if (!skills.length) return null
                return (
                  <section key={item.id} className="mb-4">
                    <h3
                      className="mb-2 border-b border-white/15 pb-1 text-xs font-bold uppercase tracking-wider"
                      style={{ color: academyLaneColor(item.id) }}
                    >
                      {item.name}
                    </h3>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {skills.map(skill => (
                        <button
                          key={skill.id}
                          type="button"
                          data-workshop-skill={skill.id}
                          aria-pressed={openSkillId === skill.id}
                          onClick={() => setOpenSkillId(skill.id)}
                          className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                            openSkillId === skill.id
                              ? 'border-amber-300 bg-amber-400/20'
                              : 'border-white/15 bg-slate-950/75 hover:bg-white/10'
                          }`}
                        >
                          <span className="block font-bold">
                            {tried.has(skill.id) ? '✓ ' : ''}
                            {skill.name}
                          </span>
                          <span className="block text-[11px] text-white/55">
                            {skill.xp} XP · about {skill.mins} min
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

      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-start gap-1.5 p-2.5 sm:gap-2 sm:p-4">
        <div className="flex w-full flex-wrap items-center justify-between gap-1.5 sm:gap-3">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/70 px-2.5 py-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.4)] sm:gap-2 sm:px-3 sm:py-2">
            <span
              className="flex items-baseline gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] sm:py-1 sm:text-[11.5px]"
              title="Your own checklist saved in this browser — not a checked qualification"
            >
              <span className="font-bold text-amber-300">{trainee.level.name}</span>
              <span className="text-white/60">
                {trainee.xp.score} XP{trainee.level.next ? ` / ${trainee.level.next.xp}` : ''}
              </span>
              <span className="text-white/45">
                · {triedCount} of {content.skills.length} tried
              </span>
            </span>
            <span className="hidden text-[10.5px] text-white/50 sm:inline">saved in this browser</span>
          </div>

          <div className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-slate-950/70 px-1.5 py-1.5 sm:px-2 sm:py-2">
            <button
              type="button"
              data-academy-map-keychain
              className={BUTTON}
              onClick={openKeychain}
              title="Which keys you hold: ticking a key lights its gem on the map"
            >
              Keys
            </button>
            <button type="button" className={BUTTON} onClick={() => engine.current?.zoomBy(-260)} title="Closer (wheel)">
              +
            </button>
            <button type="button" className={BUTTON} onClick={() => engine.current?.zoomBy(260)} title="Further (wheel)">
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
          </div>
        </div>

        <div
          data-academy-next={nextStep.kind}
          className="pointer-events-auto flex w-full max-w-[640px] items-center gap-2 rounded-xl border border-amber-300/30 bg-slate-950/80 px-2.5 py-1.5 text-[11.5px] text-white/90 shadow-[0_10px_30px_rgba(0,0,0,0.4)] sm:w-auto sm:px-3 sm:text-[12px]"
        >
          <span className="min-w-0 flex-1">
            {nextStep.kind === 'do'
              ? nextStep.first
                ? `Start with ${nextStep.skill.name}: open it, copy the prompt into your AI, then tick it when you have tried it.`
                : `Next up: ${nextStep.skill.name}${nextStep.skill.xp > 0 ? `, ${nextStep.skill.xp} XP` : ''}, about ${nextStep.skill.mins} min.`
              : `You have ticked all ${content.skills.length} skills on this map.`}
          </span>
          {nextStep.kind === 'do' && (
            <button
              type="button"
              data-academy-next-open={nextStep.skill.id}
              onClick={() => setOpenSkillId(nextStep.skill.id)}
              className="shrink-0 rounded-md border border-amber-300/50 bg-amber-400/20 px-2.5 py-1 text-[11px] font-bold text-amber-50 transition hover:bg-amber-400/35 sm:text-[11.5px]"
            >
              {nextStep.first ? `Open ${nextStep.skill.name}` : 'Open'}
            </button>
          )}
        </div>

        {agents.length > 0 && (
          <div
            data-academy-agents
            data-agents-open={agentsOpen ? '1' : '0'}
            className={`pointer-events-auto w-full rounded-xl border-2 bg-slate-950/85 shadow-[0_14px_40px_rgba(0,0,0,0.5)] sm:mt-1 sm:w-[290px] ${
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
                  title="Light up all 79 skills on the map"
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
              <div className="flex max-h-[38vh] flex-col gap-1.5 overflow-y-auto pr-0.5 sm:max-h-none">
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

      <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/45 px-3 py-1 text-[10.5px] uppercase tracking-[0.18em] text-white/55">
        drag to move · wheel to zoom · click a skill
      </div>

      {sheetNode && (typeof document !== 'undefined' ? createPortal(sheetNode, document.body) : sheetNode)}
    </div>
  )
}
