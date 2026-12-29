'use client'

// ░▒▓ VILLAGE ACADEMY READER — "E open" at a node of the skill tree, and the node's sheet ▓▒░
// Plain DOM over the canvas (mounted by VillageHud), in the mission reader's look: what the skill is,
// the prompt with a Copy button, the proof, keys, XP, and "I'm ready": Prof, a real read-only AI agent,
// reads the selected agent's conversation and checks its work. A failed request never claims or verifies a skill.
// It also keeps the academy's data fresh and tells the tree which trainee you last picked.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { useLayer } from '@/lib/ui-kit/layers'
import { useInputManager, useUILayer } from '../../lib/input-manager'
import { createLazyPanel } from '../forge/lazy-panels'
import { requestProfCheck } from '../../lib/village/academy-prof-client'
import { isLocalAcademyPlay, isLocalGame } from '../../lib/village/local-academy-play-ids'
import {
  ACADEMY_KEY_COLOR,
  academyKeyAction,
  academyLaneColor,
  nodeLook,
  type AcademyContent,
  type AcademyNeeds,
  type AcademyNodeLook,
  type AcademySkill,
  type AcademyTraineeView,
} from '../../lib/village/village-academy'
import type { KeyState } from '../../lib/village/keychain'
import { showNotice } from '../forge/GlobalNotice'
import { addVillageProximityRival, getNearbyVillageMini, getSessionPanelGeometry, isTypingTarget, subscribeNearbyVillageMini } from './village-actions'
import {
  VILLAGE_ACADEMY_LAYER,
  academyKeyOf,
  closeAcademyReader,
  getAcademyState,
  openAcademyReader,
  postAcademy,
  refreshSkillNeeds,
  skillNeeds,
  subscribeSkillNeeds,
  refreshAcademy,
  readerContent,
  readerTrainee,
  selectAcademyTrainee,
  selectedTrainee,
  startAcademyRefresh,
  subscribeAcademy,
  updateAcademyProximity,
  useAcademyEnabled,
} from './academy-store'
import { KeyPrompt, PromptBanner } from './VillageHud'
import { getCharacterState, subscribeCharacter } from './character-store'
import { getKeychainState, openKeychain, refreshKeychainIfOlder, subscribeKeychain } from './keychain-store'
import { VILLAGE_FONT_BODY, VILLAGE_FONT_DISPLAY, VILLAGE_TYPE_CLASS } from './village-status'
import { AcademyTraineeSelect } from './AcademyGuide'

const LocalAcademyPlaySheet = createLazyPanel(
  () => import('./LocalAcademyPlaySheet').then(mod => mod.LocalAcademyPlaySheet),
  { label: 'Academy game' },
)

const LOOK_WORD: Record<AcademyNodeLook, string> = { locked: 'locked', available: 'ready', claimed: 'claimed', verified: 'verified' }
const KIND_WORD = { subscription: 'subscription', api: 'API key', account: 'account', hardware: 'hardware' } as const

/** Until played lessons mount locally (Branch 2), Agent 101 must not promise cards or a quiz that aren't here. */
export function localSkillCopy(skill: Pick<AcademySkill, 'id' | 'what' | 'proof'>): { what: string; proof: string } {
  if (skill.id === 'agent101' && /four short cards|mini quiz/i.test(`${skill.what} ${skill.proof}`)) {
    return {
      what: 'Learn the four parts of an AI agent — its spirit, body, keychain and home — by talking them through with your agent.',
      proof: 'Ask your agent the prompt below and answer its four check questions.',
    }
  }
  return { what: skill.what, proof: skill.proof }
}

/** Avoid showing a stale "Needs a key" banner when this skill's own key list already has a key you hold. */
export function resolveSheetMachineNeeds(
  skill: Pick<AcademySkill, 'keys'>,
  machine: AcademyNeeds | null,
  held: ReadonlyMap<string, KeyState>,
  keys: ReadonlyArray<{ id: string; name: string }>,
  fromMap: boolean,
): AcademyNeeds | null {
  if (!machine || machine.met) return null
  if (machine.missing?.startsWith('Needs a key:')) {
    if (skill.keys.length > 0 && skill.keys.some(id => held.get(id) === 'have')) return null
    const names = keys.map(key => key.name)
    return {
      ...machine,
      missing: names.length ? `Needs a key: ${names.length > 1 ? `any one of ${names.join(', ')}` : names[0]}.` : machine.missing,
      setup: fromMap ? 'Add it in the Keys tab above.' : machine.setup,
    }
  }
  return machine
}

/** Clear footer wording for a skill sheet: locked skills explain what to finish first. */
export function sheetFooterHint(
  look: AcademyNodeLook,
  trainee: Pick<AcademyTraineeView, 'name'> | null,
  needs: ReadonlyArray<Pick<AcademySkill, 'name'>>,
  xp: number,
): string {
  if (look === 'locked') {
    const names = needs.map(item => item.name).join(' and ')
    return `Locked: finish ${names || 'the earlier skill'} first.`
  }
  const base = trainee
    ? `Press ready if ${trainee.name} can do it.`
    : 'Pick your agent above first, then press ready when it can do it.'
  return xp > 0 ? `${base} ${xp} XP.` : base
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

function when(at: number | undefined): string {
  if (!at) return ''
  const date = new Date(at)
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`
}

function Label({ children }: { children: string }) {
  return <div className="mb-1 text-[9.5px] uppercase tracking-[0.2em] text-white/45">{children}</div>
}

interface ProfJobView {
  state: 'checking' | 'passed' | 'not-yet' | 'error'
  steps: string[]
  verdict: { pass: boolean; line: string; missing: string } | null
  error: string | null
}

const PROF_CSS = `@keyframes profDots{0%,20%{opacity:.2}50%{opacity:1}100%{opacity:.2}}@keyframes profPass{0%{box-shadow:0 0 0 0 rgba(253,224,71,.9);filter:brightness(2)}100%{box-shadow:0 0 28px 2px rgba(253,224,71,.25);filter:brightness(1)}}`

/** What Prof is doing, then the verdict. */
function ProfPanel({ job, skill, color }: { job: ProfJobView; skill: AcademySkill; color: string }) {
  return (
    <div data-academy-prof={job.state} className="rounded-lg border px-3 py-2 text-[12.5px]" style={{ borderColor: job.state === 'passed' ? '#fde047' : `${color}88`, background: job.state === 'passed' ? 'rgba(253,224,71,0.12)' : 'rgba(255,255,255,0.04)', animation: job.state === 'passed' ? 'profPass 900ms ease-out' : undefined }}>
      <style>{PROF_CSS}</style>
      {job.state === 'checking' && (
        <>
          <div className="font-bold" style={{ fontFamily: VILLAGE_FONT_DISPLAY, color }}>Prof is checking: <span className="font-normal text-white/85" style={{ fontFamily: VILLAGE_FONT_BODY }}>{skill.proof}</span></div>
          <div className="text-white/65">Prof is an AI agent using Claude Code (Sonnet). It reads your agent&apos;s conversation and checks the proof.</div>
          {job.steps.slice(-3).map((step, index, all) => (
            <div key={`${index}-${step}`} className={index === all.length - 1 ? 'text-white/85' : 'text-white/45'}>
              {step}{index === all.length - 1 && <span style={{ animation: 'profDots 1.2s infinite' }}> …</span>}
            </div>
          ))}
        </>
      )}
      {job.state === 'passed' && job.verdict && (
        <div><span className="font-bold text-yellow-200" style={{ fontFamily: VILLAGE_FONT_DISPLAY }}>Prof: passed! +{skill.xp} XP</span><div className="text-white/85">{job.verdict.line}</div></div>
      )}
      {job.state === 'not-yet' && job.verdict && (
        <div><span className="font-bold text-amber-200" style={{ fontFamily: VILLAGE_FONT_DISPLAY }}>Prof: not yet.</span> <span className="text-white/85">{job.verdict.missing}</span><div className="text-white/55">{job.verdict.line}</div></div>
      )}
      {job.state === 'error' && <div><span className="font-bold text-rose-200" style={{ fontFamily: VILLAGE_FONT_DISPLAY }}>Prof did not finish.</span> <span className="text-white/85">{job.error || 'No answer.'} Nothing was marked: press Try again.</span></div>}
    </div>
  )
}

/** Tyler's one-time setup from a skill's sheet (POST /api/studio/tyler, then its progress), then a fresh look. */
function StudioSetupButton() {
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'error'>('idle')
  const [line, setLine] = useState('')
  const run = async () => {
    setState('running')
    setLine('Getting the tools ready…')
    const response = await fetch('/api/studio/tyler', { method: 'POST' }).catch(() => null)
    const started = response ? await response.json().catch(() => null) as { ok?: boolean; error?: string } | null : null
    if (!started?.ok) { setState('error'); setLine(started?.error || 'The setup could not start.'); return }
    for (let i = 0; i < 200; i++) {
      await new Promise(resolve => setTimeout(resolve, 3000))
      const progress = await fetch('/api/studio/tyler', { cache: 'no-store' }).then(r => r.json()).catch(() => null) as { setup?: { done?: boolean; error?: string | null; bytes?: number; expected?: number } } | null
      const setup = progress?.setup
      if (setup?.error) { setState('error'); setLine(setup.error); return }
      if (setup?.done) { setState('done'); setLine('Ready.'); void refreshSkillNeeds(); return }
      if (setup?.expected) setLine(`Getting the tools ready… ${Math.min(99, Math.round(((setup.bytes || 0) / setup.expected) * 100))}%`)
    }
    setState('error')
    setLine('It is taking long: look again in a minute.')
    void refreshSkillNeeds()
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" data-academy-setup disabled={state === 'running' || state === 'done'} onClick={() => { void run() }} className="rounded-md border border-amber-300/60 bg-amber-400/20 px-3 py-1.5 text-[12px] font-bold text-amber-50 transition hover:bg-amber-400/35 disabled:opacity-50">
        {state === 'done' ? 'Set up ✓' : 'One-time setup, about a minute'}
      </button>
      {line && <span className={state === 'error' ? 'text-rose-200' : 'text-white/75'}>{line}</span>}
    </div>
  )
}

export function AcademySheet({ skill, content, trainee, trainees }: { skill: AcademySkill; content: AcademyContent; trainee: AcademyTraineeView | null; trainees: AcademyTraineeView[] }) {
  // The place layer (src/lib/ui-kit/layers.ts), opened after the Character menu: over it, and Esc closes the sheet first.
  const zIndex = useLayer('village-academy', 'place', true, closeAcademyReader)
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [plainFor, setPlainFor] = useState<string | null>(null)
  const { readerMap, agent } = useSyncExternalStore(subscribeAcademy, getAcademyState, getAcademyState)
  const canPlay = isLocalAcademyPlay(skill.id)
  const playView = canPlay && plainFor !== skill.id
  const isServerSkill = content.skills.some(item => item.id === skill.id)
  const promptRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [promptCanScroll, setPromptCanScroll] = useState(false)
  const [bodyCanScroll, setBodyCanScroll] = useState(false)
  // Which of its keys you hold (the keychain looks once per skill opened; the server reuses a look for 45 s).
  const keychainKeys = useSyncExternalStore(subscribeKeychain, () => getKeychainState().keys, () => getKeychainState().keys)
  const held = useMemo(() => new Map(keychainKeys.map(item => [item.id, item.state])), [keychainKeys])
  useEffect(() => { if (!playView) void refreshKeychainIfOlder() }, [skill.id, playView])
  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  useEffect(() => { setCopied(false) }, [skill.id])
  useEffect(() => {
    const checkScroll = () => {
      const p = promptRef.current
      if (p) setPromptCanScroll(p.scrollHeight - p.clientHeight > 6 && p.scrollTop + p.clientHeight < p.scrollHeight - 4)
      const b = bodyRef.current
      if (b) setBodyCanScroll(b.scrollHeight - b.clientHeight > 6 && b.scrollTop + b.clientHeight < b.scrollHeight - 4)
    }
    checkScroll()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(checkScroll) : null
    if (observer && promptRef.current) observer.observe(promptRef.current)
    if (observer && bodyRef.current) observer.observe(bodyRef.current)
    return () => observer?.disconnect()
  }, [skill.id, viewport.width, viewport.height])

  const color = academyLaneColor(skill.lane)
  const look = nodeLook(trainee, skill)
  const progress = trainee?.skills[skill.id]
  const geometry = getSessionPanelGeometry(viewport.width, viewport.height)
  const style = geometry.side === 'right'
    ? { right: geometry.margin, top: geometry.margin, width: geometry.width, height: geometry.height }
    : { left: geometry.margin, right: geometry.margin, bottom: geometry.margin, height: geometry.height }
  const button = 'rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[10.5px] font-bold text-white/85 transition hover:bg-white/15 disabled:opacity-40'
  const keys = skill.keys.map(id => content.keys.find(key => key.id === id) || { id, name: id, short: id, kind: 'account' as const, cost: '', link: '' })
  const needs = skill.needs.map(id => content.skills.find(item => item.id === id)).filter((item): item is AcademySkill => Boolean(item))

  const mark = async (state: 'none'): Promise<boolean> => {
    if (!trainee) return false
    setBusy(true)
    const result = await postAcademy({ trainee: trainee.key, skill: skill.id, state, by: 'owner' })
    setBusy(false)
    if (!result.ok) showNotice(`Academy: ${result.error}`, 'error')
    return result.ok
  }

  // Prof reads the conversation, then answers. Machine needs remain a separate capability check.
  // Does this machine have what the skill needs? (academy-store skillNeeds; the Studio's stations read the same.)
  const rawMachine = useSyncExternalStore(subscribeSkillNeeds, () => skillNeeds(skill.id), () => null)
  const fromMap = useSyncExternalStore(subscribeAcademy, () => getAcademyState().readerMap, () => false)
  const machine = useMemo(
    () => resolveSheetMachineNeeds(skill, rawMachine, held, keys, fromMap),
    [skill, rawMachine, held, keys, fromMap],
  )
  const copy = useMemo(() => localSkillCopy(skill), [skill])
  const footerHint = useMemo(() => sheetFooterHint(look, trainee, needs, skill.xp), [look, trainee, needs, skill.xp])
  const [prof, setProf] = useState<ProfJobView | null>(null)
  const profKey = trainee && !playView && isServerSkill ? `${trainee.key}|${skill.id}` : ''
  useEffect(() => {
    setProf(null)
    if (!trainee || playView || !isServerSkill) return
    let gone = false
    let timer: number | undefined
    let seenChecking = false
    const poll = async () => {
      const response = await fetch(`/api/academy/prof?trainee=${encodeURIComponent(trainee.key)}&skill=${encodeURIComponent(skill.id)}`, { cache: 'no-store' }).catch(() => null)
      const data = response && response.ok ? await response.json().catch(() => null) as { job?: ProfJobView | null } | null : null
      if (gone) return
      const job = data?.job || null
      setProf(job)
      if (job?.state === 'checking') {
        seenChecking = true
        timer = window.setTimeout(() => { void poll() }, 1200)
      } else if (seenChecking && job) {
        void refreshAcademy()
        if (job.state === 'passed') window.dispatchEvent(new CustomEvent('oasis:quest-xp', { detail: { id: `academy-${skill.id}`, xp: skill.xp } }))
      }
    }
    void poll()
    const onStart = (event: Event) => { if ((event as CustomEvent<string>).detail === profKey) { window.clearTimeout(timer); void poll() } }
    window.addEventListener('oasis:prof-start', onStart)
    return () => { gone = true; window.clearTimeout(timer); window.removeEventListener('oasis:prof-start', onStart) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profKey])

  const ready = async () => {
    if (!trainee) return
    // Nothing is claimed before Prof answers: Prof's verdict writes the skill (a pass, or not yet); a check that does
    // not answer writes nothing (the owner, 4 Dec: 'Prof stopped, no answer', then 'Image gen claimed').
    setBusy(true)
    const result = await requestProfCheck({ trainee: trainee.key, skill: skill.id, name: trainee.name })
    setBusy(false)
    if (result.ok) {
      window.dispatchEvent(new CustomEvent('oasis:prof-start', { detail: profKey }))
      return
    }
    setProf({ state: 'error', steps: [], verdict: null, error: result.error })
  }
  const checking = prof?.state === 'checking'

  if (playView && isLocalAcademyPlay(skill.id)) {
    return (
      <LocalAcademyPlaySheet
        skillId={skill.id}
        levels={content.levels}
        agent={agent}
        readerMap={readerMap}
        side={geometry.side}
        margin={geometry.margin}
        zIndex={zIndex}
        baseStyle={style}
        onClose={closeAcademyReader}
        onOpenSkill={(id, fromMap) => { setPlainFor(null); openAcademyReader(id, fromMap) }}
        onShowPlain={() => setPlainFor(skill.id)}
        onLazyError={() => setPlainFor(skill.id)}
      />
    )
  }

  return (
    <div
      data-ui-panel="village-academy"
      className={`fixed flex flex-col gap-2.5 rounded-xl border bg-slate-950/95 p-3.5 text-white shadow-[0_24px_70px_rgba(0,0,0,0.55)] backdrop-blur-xl ${VILLAGE_TYPE_CLASS}`}
      style={{ ...style, zIndex, borderColor: `${color}88`, fontFamily: VILLAGE_FONT_BODY }}
    >
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-[0.26em]" style={{ color }}>Your quest · {skill.lane} · skill {skill.order}</div>
          <div className="break-words text-[24px] font-bold leading-tight tracking-wide" style={{ fontFamily: VILLAGE_FONT_DISPLAY }}>{skill.name}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {canPlay && (
            <button type="button" data-academy-play-back className={button} onClick={() => setPlainFor(null)}>
              Play it
            </button>
          )}
          <button type="button" className={`${button} text-[12px]`} onClick={closeAcademyReader} title="Back to the world (Esc)">✕</button>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5 text-[11.5px]">
        <label className="flex min-w-0 items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-0.5">
          <span className="text-[9.5px] uppercase tracking-[0.14em] text-white/50">your agent</span>
          <AcademyTraineeSelect
            data="sheet"
            trainee={trainee}
            trainees={trainees}
            className="max-w-[190px] rounded border border-white/15 bg-black/50 px-1 py-0.5 text-[11.5px] text-white outline-none focus:border-sky-300/70"
          />
        </label>
        {trainee && (
          <span className="flex items-baseline gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 py-0.5" title="Level: verified XP plus half of the claimed XP">
            <span className="font-bold text-amber-300">{trainee.level.name}</span>
            <span className="text-white/60">{trainee.xp.score} XP{trainee.level.next ? ` / ${trainee.level.next.xp}` : ''}</span>
          </span>
        )}
        <span data-academy-state={look} className="rounded-md border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.14em]" style={{ borderColor: look === 'locked' ? '#4b5563' : `${color}aa`, color: look === 'locked' ? '#9ca3af' : color, background: look === 'verified' ? `${color}22` : 'transparent' }}>
          {LOOK_WORD[look]}{look === 'verified' ? ' ✓' : ''}
        </span>
      </div>

      <div
        ref={bodyRef}
        onScroll={() => {
          const b = bodyRef.current
          if (b) setBodyCanScroll(b.scrollHeight - b.clientHeight > 6 && b.scrollTop + b.clientHeight < b.scrollHeight - 4)
        }}
        className="min-h-0 flex-1 overflow-y-auto break-words pr-2 text-[12.5px] leading-relaxed text-white/90 [scrollbar-width:thin]"
      >
        {progress && progress.state !== 'none' && (
          <div className="mb-3 rounded-lg border-l-2 bg-white/5 px-3 py-2" style={{ borderColor: color }}>
            <Label>{`${progress.state}${progress.by ? ` by ${progress.by}` : ''}${progress.at ? ` · ${when(progress.at)}` : ''}`}</Label>
            <div>{progress.proof || (progress.state === 'claimed' ? 'Claimed, not checked yet.' : 'No note.')}</div>
          </div>
        )}

        {/* What this machine still lacks for it (a key, ffmpeg, a transcriber), and what to ask your agent. */}
        {machine && !machine.met && (
          <div data-academy-needs className="mb-3 rounded-lg border border-amber-300/40 bg-amber-400/10 px-3 py-2">
            <div className="font-bold text-amber-100">{machine.missing}</div>
            {machine.setup && <div className="mt-0.5 text-white/80">{machine.setup}</div>}
            {machine.setupAction === 'studio' && <StudioSetupButton />}
          </div>
        )}

        <Label>Your quest</Label>
        <div className="mb-3 text-[15px] leading-snug text-white">{copy.what}</div>

        {skill.menu && skill.menu.length > 0 && (
          <>
            {/* What the skill unlocks: the choices the agent now offers and asks you about. */}
            <Label>It asks you</Label>
            <div data-academy-menu className="mb-3 flex flex-col gap-1">
              {skill.menu.map(item => (
                <div key={item.label} className="rounded-md border border-white/10 bg-white/5 px-2 py-1">
                  <span className="font-bold" style={{ color }}>{item.label}</span>
                  <span className="text-white/85"> · {item.options}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="mb-1 flex items-center justify-between gap-2">
          <Label>What you do: say this to your agent</Label>
          <button
            type="button"
            data-academy-copy
            className={`${button} ${copied ? 'border-emerald-300/50 bg-emerald-400/20 text-emerald-50' : ''}`}
            onClick={() => { void copyText(skill.prompt).then(ok => { setCopied(ok); if (!ok) showNotice('Could not copy: select the text instead.', 'warn') }) }}
          >
            {copied ? 'copied ✓' : 'Copy'}
          </button>
        </div>
        <div className="relative mb-3">
          <div
            ref={promptRef}
            data-academy-prompt-scroll
            onScroll={() => {
              const p = promptRef.current
              if (p) setPromptCanScroll(p.scrollHeight - p.clientHeight > 6 && p.scrollTop + p.clientHeight < p.scrollHeight - 4)
            }}
            className="max-h-[150px] select-text overflow-y-auto whitespace-pre-wrap rounded-lg border border-white/12 bg-black/45 px-3 py-2 font-mono text-[12px] leading-relaxed text-emerald-50 [scrollbar-width:thin] sm:max-h-[220px]"
          >
            {skill.prompt}
          </div>
          {promptCanScroll && (
            <div
              data-academy-prompt-scroll-cue
              className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-end rounded-b-lg bg-gradient-to-t from-slate-950/95 via-slate-950/60 to-transparent px-2.5 pb-1 pt-5 text-[10px] font-bold uppercase tracking-[0.14em] text-amber-200/90"
            >
              Scroll prompt ↓
            </div>
          )}
        </div>

        <Label>How it is checked</Label>
        <div className="mb-3">{copy.proof}</div>

        {keys.length > 0 && (
          <>
            <Label>{keys.length > 1 ? 'Keys: any one of these is enough' : 'Key'}</Label>
            <div className="mb-3 flex flex-col gap-1">
              {keys.map(key => (
                <div key={key.id} data-academy-key={key.id} data-key-state={held.get(key.id) || 'unknown'} className="flex items-start gap-2 rounded-md border border-white/10 bg-white/5 px-2 py-1">
                  {/* Held: the gem is lit with a white rim; missing: an outline. */}
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={held.get(key.id) === 'have'
                    ? { background: ACADEMY_KEY_COLOR[key.kind], boxShadow: `0 0 8px ${ACADEMY_KEY_COLOR[key.kind]}`, border: '1.5px solid #fff' }
                    : held.get(key.id) === 'missing'
                      ? { border: `1.5px solid ${ACADEMY_KEY_COLOR[key.kind]}88` }
                      : { background: ACADEMY_KEY_COLOR[key.kind], boxShadow: `0 0 8px ${ACADEMY_KEY_COLOR[key.kind]}` }} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-bold text-white">{key.name}</span>
                      <span className="text-[9.5px] uppercase tracking-[0.14em]" style={{ color: ACADEMY_KEY_COLOR[key.kind] }}>{KIND_WORD[key.kind]}</span>
                      {held.get(key.id) === 'have' && <span className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-emerald-300">you have it</span>}
                    </div>
                    {key.cost && <div className="text-[11.5px] text-white/65">{key.cost}</div>}
                  </div>
                  {key.link && <a href={key.link} target="_blank" rel="noreferrer" className="shrink-0 text-[11px] font-bold text-sky-300 hover:underline">get it ↗</a>}
                </div>
              ))}
              {skill.way && <div className="text-[11.5px] text-white/60">Easiest way: {skill.way}</div>}
              <button type="button" data-academy-open-keychain className="self-start text-[11px] font-bold text-amber-200 hover:underline" onClick={() => openKeychain(skill.keys.find(id => getKeychainState().keys.find(item => item.id === id)?.state !== "have") || null)}>open the keychain</button>
            </div>
          </>
        )}

        <div className="mb-3 flex flex-wrap gap-1.5">
          {skill.xp > 0 && <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5"><span className="font-bold" style={{ color }}>{skill.xp} XP</span></span>}
          <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-white/75">about {skill.mins} min</span>
        </div>

        {needs.length > 0 && (
          <>
            <Label>Needs first</Label>
            <div className="flex flex-wrap gap-1.5">
              {needs.map(item => {
                const state = trainee?.skills[item.id]?.state || 'none'
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-academy-need={item.id}
                    className={`${button} border-amber-200/35 text-amber-100 underline decoration-amber-200/45 underline-offset-2 hover:border-amber-200/70`}
                    onClick={() => openAcademyReader(item.id, getAcademyState().readerMap)}
                    title={`Open ${item.name}`}
                  >
                    {item.name} · {state === 'none' ? 'not yet' : state} →
                  </button>
                )
              })}
            </div>
          </>
        )}
      </div>

      {/* "I'm ready" starts the real checker. No claim or pass is made before its answer. */}
      <div className="flex shrink-0 flex-col gap-1 border-t border-white/10 pt-2.5">
        {bodyCanScroll && (
          <div data-academy-body-scroll-cue className="text-right text-[10px] font-bold uppercase tracking-[0.14em] text-amber-200/80">
            Scroll for more ↓
          </div>
        )}
        {isLocalAcademyPlay(skill.id) && !isServerSkill ? (
          <button
            type="button"
            data-academy-play-back-cta
            onClick={() => setPlainFor(null)}
            className="w-full rounded-xl border-2 px-4 py-3 text-[18px] font-bold tracking-wide text-white transition hover:brightness-125"
            style={{ fontFamily: VILLAGE_FONT_DISPLAY, borderColor: color, background: `linear-gradient(180deg, ${color}55, ${color}22)` }}
          >
            {isLocalGame(skill.id) ? 'Play this game' : 'Play this lesson'}
          </button>
        ) : (
          <>
            {prof && <ProfPanel job={prof} skill={skill} color={color} />}
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-academy-ready
                disabled={busy || checking || !trainee || look === 'verified' || look === 'locked'}
                onClick={() => { void ready() }}
                className="flex-1 rounded-xl border-2 px-4 py-3 text-[20px] font-bold tracking-wide text-white transition hover:brightness-125 disabled:opacity-40"
                style={{ fontFamily: VILLAGE_FONT_DISPLAY, borderColor: color, background: `linear-gradient(180deg, ${color}55, ${color}22)`, boxShadow: `0 0 22px ${color}55, inset 0 0 14px ${color}33` }}
                title={look === 'locked' ? footerHint : !trainee ? 'Pick your agent first (above)' : 'Prof looks at what your agent did and lights the skill when the proof is there'}
              >
                {look === 'verified' ? 'Done ✓' : checking ? 'Prof is checking…' : look === 'locked' ? 'Locked: finish what it needs first' : prof?.state === 'error' ? 'Try again' : look === 'claimed' ? "I'm ready again" : "I'm ready"}
              </button>
              {(look === 'claimed' || look === 'verified') && (
                <button type="button" data-academy-reset disabled={busy} onClick={() => { void mark('none') }} className={button} title="Back to not done (for another take)">
                  reset
                </button>
              )}
            </div>
            <div data-academy-footer-hint className="text-[10.5px] text-white/50">
              {footerHint}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export function VillageAcademyReader() {
  const enabled = useAcademyEnabled()
  const { content, trainees, nearby, reader, readerMap } = useSyncExternalStore(subscribeAcademy, getAcademyState, getAcademyState)
  // The Character menu (skills, keys) covers the world: no prompts for the tree behind it.
  const menuOpen = useSyncExternalStore(subscribeCharacter, () => getCharacterState().open, () => false)
  // The open sheet reads the set it was opened from: the map's, or the world's.
  const sheetContent = useSyncExternalStore(subscribeAcademy, () => readerContent(), () => null)
  const sheetTrainee = useSyncExternalStore(subscribeAcademy, () => readerTrainee(), () => null)
  const trainee = useSyncExternalStore(subscribeAcademy, () => selectedTrainee(), () => null)
  const focusedAgentId = useOasisStore(s => s.agentEngine.focusedAgentId)
  const nearMini = useSyncExternalStore(subscribeNearbyVillageMini, getNearbyVillageMini, () => null)
  const open = enabled && reader ? sheetContent?.skills.find(skill => skill.id === reader) || null : null
  const readerActive = Boolean(open || (enabled && reader && readerMap && isLocalAcademyPlay(reader)))
  const near = enabled && nearby && !menuOpen ? content?.skills.find(skill => skill.id === nearby) || null : null
  useUILayer(VILLAGE_ACADEMY_LAYER, readerActive)

  // Progress: every few seconds and when the window is looked at again.
  useEffect(() => (enabled ? startAcademyRefresh() : undefined), [enabled])

  // Which node the owner looks at: the village's proximity tick asks.
  useEffect(() => {
    if (!enabled) return
    const remove = addVillageProximityRival(updateAcademyProximity)
    return () => {
      remove()
      updateAcademyProximity(null, null)
      closeAcademyReader()
    }
  }, [enabled])

  // Reading needs a free mouse (scroll, buttons, the Copy button).
  useEffect(() => {
    if (readerActive) useInputManager.getState().releasePointerLock()
  }, [readerActive])

  // Opening an agent that is in training turns the tree to it; its panel takes the reader's place.
  useEffect(() => {
    if (!focusedAgentId) return
    closeAcademyReader()
    const agent = useOasisStore.getState().agentEngine.agents[focusedAgentId]
    const key = agent ? academyKeyOf(agent) : null
    if (key && getAcademyState().trainees.some(item => item.key === key && item.training)) selectAcademyTrainee(key)
  }, [focusedAgentId])

  // A canvas click pops every UI layer: that closes the reader too.
  useEffect(() => useInputManager.subscribe((state, prev) => {
    if (prev._uiLayerStack.includes(VILLAGE_ACADEMY_LAYER) && !state._uiLayerStack.includes(VILLAGE_ACADEMY_LAYER)) closeAcademyReader()
  }), [])

  // E at a node, E / Esc while reading: before the world's own bindings.
  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      const current = getAcademyState()
      const village = useOasisStore.getState().agentEngine
      const action = academyKeyAction({
        code: event.code,
        ctrl: event.ctrlKey,
        meta: event.metaKey,
        alt: event.altKey,
        repeat: event.repeat,
        typing: isTypingTarget(event.target),
        readerOpen: Boolean(current.reader),
        nearby: Boolean(current.nearby) && !getCharacterState().open,
        agent: Boolean(village.focusedAgentId || village.nearbyAgentId || getNearbyVillageMini()),
        worldKeysFree: useInputManager.getState().can().enterFocuses,
      })
      if (!action) return
      if (action === 'close') closeAcademyReader()
      else if (current.nearby) openAcademyReader(current.nearby)
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [enabled])

  const shown = enabled && Boolean(content) && !focusedAgentId
  return (
    <>
      {shown && near && !open && !nearMini && (
        <PromptBanner accent={academyLaneColor(near.lane)} title={`${near.name} · ${LOOK_WORD[nodeLook(trainee, near)]}`}>
          <KeyPrompt control="use" label="Open skill" accent="#38bdf8" primary />
        </PromptBanner>
      )}
      {/* A sheet opened from the skill map is the Character menu's to show (CharacterMenu.tsx). */}
      {shown && open && sheetContent && !readerMap && <AcademySheet skill={open} content={sheetContent} trainee={sheetTrainee} trainees={trainees} />}
    </>
  )
}
