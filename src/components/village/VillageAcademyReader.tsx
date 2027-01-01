'use client'

// ░▒▓ VILLAGE ACADEMY READER — "E open" at a node of the skill tree, and the node's sheet ▓▒░
// Plain DOM over the canvas (mounted by VillageHud), in the mission reader's look: what the skill is,
// what you give your agent for it, what you should see when it works, and "It works", your own word for it. Academy, a
// read-only AI agent, can check it instead: it reads one agent's conversation. A failed check never marks a skill.
// It also keeps the academy's data fresh and tells the tree which trainee you last picked.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { useLayer } from '@/lib/ui-kit/layers'
import { useInputManager, useUILayer } from '../../lib/input-manager'
import { createLazyPanel } from '../forge/lazy-panels'
import { AcademyProfileProgress } from './AcademyProfileProgress'
import { refreshAcademyProfile } from './academy-store'
import { requestProfCheck, watchProfCheck, type ProfJobView } from '../../lib/village/academy-prof-client'
import { isLocalAcademyPlay, isLocalGame } from '../../lib/village/local-academy-play-ids'
import {
  OASIS_TRAINEE,
  academyKeyAction,
  academyLaneColor,
  missingKeysLine,
  nodeLook,
  withDeviceSkills,
  skillKeysHeld,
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
  useDeviceSkills,
} from './academy-store'
import { KeyPrompt, PromptBanner } from './VillageHud'
import { getCharacterState, subscribeCharacter } from './character-store'
import { getKeychainState, openKeychain, refreshKeychainIfOlder, subscribeKeychain } from './keychain-store'
import { AcademyTraineeSelect } from './AcademyGuide'
import { SkillLabel, SkillParts, sheetBack } from './SkillParts'
import { KitButton, KitCard, KitChip, KitPanel, useKitStyle } from '../ui-kit'

const LocalAcademyPlaySheet = createLazyPanel(
  () => import('./LocalAcademyPlaySheet').then(mod => mod.LocalAcademyPlaySheet),
  { label: 'Academy game' },
)

const LOOK_WORD: Record<AcademyNodeLook, string> = { locked: 'locked', available: 'ready to learn', claimed: 'claimed', verified: 'works' }
/** The prompt's last line: one agent learns it, all of them have it. */
const PROMPT_TAIL = "When it works, write down how it's done where my other agents find it, so they can all do it."

/** What the computer still lacks, with the keys as they are now: the server's answer can be older than the keychain. */
export function resolveSheetMachineNeeds(
  skill: Pick<AcademySkill, 'keys' | 'combos'>,
  machine: AcademyNeeds | null,
  held: ReadonlyMap<string, KeyState>,
  keys: ReadonlyArray<{ id: string; name: string }>,
  fromMap: boolean,
): AcademyNeeds | null {
  if (!machine || machine.met) return null
  if (machine.keys) {
    if (skillKeysHeld(skill, id => held.get(id) === 'have')) return null
    return {
      ...machine,
      missing: missingKeysLine(skill, id => keys.find(key => key.id === id)?.name || id) || machine.missing,
      setup: fromMap ? 'Add it in the Keys tab above.' : machine.setup,
    }
  }
  return machine
}

/** The line under "It works": what to press, or what comes first. */
export function sheetFooterHint(look: AcademyNodeLook, needs: ReadonlyArray<Pick<AcademySkill, 'name'>>, xp: number): string {
  if (look === 'locked') return `Locked: finish ${needs.map(item => item.name).join(' and ') || 'the earlier skill'} first.`
  if (look === 'verified') return 'Marked for your whole Oasis.'
  return `Saw it work? Press It works.${xp > 0 ? ` ${xp} XP.` : ''}`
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

const PROF_CSS = `@keyframes profDots{0%,20%{opacity:.2}50%{opacity:1}100%{opacity:.2}}@keyframes profPass{0%{box-shadow:0 0 0 0 rgba(253,224,71,.9);filter:brightness(2)}100%{box-shadow:0 0 28px 2px rgba(253,224,71,.25);filter:brightness(1)}}`

/** What Academy is doing, then the verdict. */
function ProfPanel({ job, skill }: { job: ProfJobView; skill: AcademySkill }) {
  return (
    <div data-academy-prof={job.state} className="max-h-[30dvh] overflow-y-auto rounded-lg border px-3 py-2 text-[12.5px]" style={{ borderColor: job.state === 'passed' ? '#d9a520' : 'color-mix(in srgb, currentColor 30%, transparent)', animation: job.state === 'passed' ? 'profPass 900ms ease-out' : undefined }}>
      <style>{PROF_CSS}</style>
      {job.checker && <div data-academy-checker className="mb-1 break-words opacity-80">{job.checker}</div>}
      {job.state === 'checking' && (
        <>
          <div><b>Academy is checking:</b> {skill.proof}</div>
          <div className="opacity-75">It reads your agent&apos;s conversation and changes nothing.</div>
          {job.steps.slice(-3).map((step, index, all) => (
            <div key={`${index}-${step}`} className={index === all.length - 1 ? '' : 'opacity-60'}>
              {step}{index === all.length - 1 && <span style={{ animation: 'profDots 1.2s infinite' }}> …</span>}
            </div>
          ))}
        </>
      )}
      {job.state === 'passed' && job.verdict && <div><b>Academy check passed.</b> {job.verdict.line}</div>}
      {job.state === 'not-yet' && job.verdict && (
        <div><b>Academy needs more proof.</b> {job.verdict.missing}<div className="opacity-70">{job.verdict.line}</div></div>
      )}
      {job.state === 'error' && <div><b>The Academy check did not finish.</b> {job.error || 'No answer.'} Press Try again.</div>}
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
      <KitButton data-academy-setup disabled={state === 'running' || state === 'done'} onClick={() => { void run() }}>
        {state === 'done' ? 'Set up ✓' : 'One-time setup, about a minute'}
      </KitButton>
      {line && <span role="status" className={state === 'error' ? 'font-bold' : 'opacity-80'}>{line}</span>}
    </div>
  )
}

export function AcademySheet({ skill, content, trainee: marks, trainees }: { skill: AcademySkill; content: AcademyContent; trainee: AcademyTraineeView | null; trainees: AcademyTraineeView[] }) {
  // The place layer (src/lib/ui-kit/layers.ts), opened after the Character menu: over it, and Esc closes the sheet first.
  const zIndex = useLayer('village-academy', 'place', true, closeAcademyReader)
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  const [busy, setBusy] = useState(false)
  const kit = useKitStyle()
  const [plainFor, setPlainFor] = useState<string | null>(null)
  const { readerMap, agent } = useSyncExternalStore(subscribeAcademy, getAcademyState, getAcademyState)
  const canPlay = isLocalAcademyPlay(skill.id)
  const playView = canPlay && plainFor !== skill.id
  const isServerSkill = content.skills.some(item => item.id === skill.id)
  // Which of its keys you hold (the keychain looks once per skill opened; the server reuses a look for 45 s).
  const keychainKeys = useSyncExternalStore(subscribeKeychain, () => getKeychainState().keys, () => getKeychainState().keys)
  const held = useMemo(() => new Map(keychainKeys.map(item => [item.id, item.state])), [keychainKeys])
  useEffect(() => { if (!playView) void refreshKeychainIfOlder() }, [skill.id, playView])
  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const color = academyLaneColor(skill.lane)
  const rawMachine = useSyncExternalStore(subscribeSkillNeeds, () => skillNeeds(skill.id), () => null)
  const onDevice = useDeviceSkills(true)
  const trainee = useMemo(() => withDeviceSkills(marks, content.skills, onDevice), [marks, content, onDevice])
  const look = nodeLook(trainee, skill, onDevice.has(skill.id))
  const localDefault = onDevice.has(skill.id) && look === 'verified' && trainee?.skills[skill.id]?.state !== 'verified'
  const progress = trainee?.skills[skill.id]
  const geometry = getSessionPanelGeometry(viewport.width, viewport.height)
  const style = geometry.side === 'right'
    ? { right: geometry.margin, top: geometry.margin, width: geometry.width, height: geometry.height }
    : { left: geometry.margin, right: geometry.margin, bottom: geometry.margin, height: Math.round(viewport.height * 0.86) } // two parts to read on a phone
  const needs = skill.needs.map(id => content.skills.find(item => item.id === id)).filter((item): item is AcademySkill => Boolean(item))

  /** The agent whose conversation the Academy can read. The Oasis itself has none. */
  const reading = trainee && trainee.key !== OASIS_TRAINEE.key ? trainee : null

  /** Your own word: it works, for the whole Oasis. */
  const works = async () => {
    setBusy(true)
    const result = await postAcademy({ trainee: OASIS_TRAINEE.key, name: OASIS_TRAINEE.name, skill: skill.id, state: 'verified', by: 'you' })
    setBusy(false)
    if (!result.ok) showNotice(`Academy: ${result.error}`, 'error')
  }

  /** Back to not done: the mark leaves every record that has it, or another agent's would still light it. */
  const reset = async () => {
    setBusy(true)
    const result = await postAcademy({ everyone: true, skill: skill.id, state: 'none' })
    setBusy(false)
    if (!result.ok) showNotice(`Academy: ${result.error}`, 'error')
  }

  // Academy reads the conversation, then answers. Machine needs remain a separate capability check.
  // Does this machine have what the skill needs? (academy-store skillNeeds; the Studio's stations read the same.)
  const fromMap = useSyncExternalStore(subscribeAcademy, () => getAcademyState().readerMap, () => false)
  const machine = useMemo(
    () => resolveSheetMachineNeeds(skill, rawMachine, held, content.keys, fromMap),
    [skill, rawMachine, held, content.keys, fromMap],
  )
  const footerHint = sheetFooterHint(look, needs, skill.xp)
  const [prof, setProf] = useState<ProfJobView | null>(null)
  const profKey = reading && !playView && isServerSkill ? `${reading.key}|${skill.id}` : ''
  const watcher = useRef<ReturnType<typeof watchProfCheck> | null>(null)
  useEffect(() => {
    setProf(null)
    setBusy(false)
    if (!reading || playView || !isServerSkill) return
    const current = watchProfCheck(reading.key, skill.id, setProf, passed => {
      void refreshAcademy()
      if (passed) void refreshAcademyProfile()
    })
    watcher.current = current
    return () => { current.dispose(); watcher.current = null }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profKey])

  const ready = async () => {
    const current = watcher.current
    if (!reading || !current || busy) return
    current.pause()
    setBusy(true)
    const result = await requestProfCheck({ trainee: reading.key, skill: skill.id, name: reading.name })
    if (watcher.current !== current) return
    setBusy(false)
    if (result.ok) {
      current.started(result.job)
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
      role="dialog"
      aria-label={skill.name}
      data-ui-panel="village-academy"
      data-academy-sheet={skill.id}
      className={`fixed flex flex-col outline-none ${sheetBack(kit)}`}
      style={{ ...style, zIndex }}
    >
      <KitPanel title={skill.name} onClose={closeAcademyReader} className="h-full w-full">
        <div className="flex h-full min-h-0 flex-col gap-2.5">
          <div className="min-h-0 flex-1 overflow-y-auto break-words pr-1 [scrollbar-width:thin]">
            <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
              <span data-academy-state={look} className="font-bold" style={{ borderLeft: `4px solid ${color}`, paddingLeft: 7 }}>
                {localDefault ? 'on this device' : LOOK_WORD[look]}{look === 'verified' ? ' ✓' : ''}
              </span>
              {skill.xp > 0 && <span>{skill.xp} XP</span>}
              <span>about {skill.mins} min</span>
              {/* The map shows it above its own bar. */}
              {!readerMap && <AcademyProfileProgress trainee={trainee} skills={content.skills} />}
              {canPlay && <KitChip data-academy-play-back onClick={() => setPlainFor(null)}>Play it</KitChip>}
            </div>
            <p className="mb-3 text-[15px] leading-snug">{skill.what}</p>

            {progress && progress.state !== 'none' && progress.proof && (
              <div className="mb-3 text-[12.5px]">
                <SkillLabel>{`What was seen${progress.by ? `, by ${progress.by}` : ''}${progress.at ? `, ${when(progress.at)}` : ''}`}</SkillLabel>
                {progress.proof}
              </div>
            )}

            {needs.length > 0 && look === 'locked' && (
              <div className="mb-3">
                <SkillLabel>First comes</SkillLabel>
                <div className="flex flex-wrap gap-1.5">
                  {needs.map(item => {
                    const state = trainee?.skills[item.id]?.state || 'none'
                    return (
                      <KitChip key={item.id} data-academy-need={item.id} onClick={() => openAcademyReader(item.id, getAcademyState().readerMap)} title={`Open ${item.name}`}>
                        {item.name} · {state === 'verified' ? 'works' : state === 'claimed' ? 'claimed' : 'not yet'}
                      </KitChip>
                    )
                  })}
                </div>
              </div>
            )}

            <SkillParts
              skill={skill}
              content={content}
              keyState={id => held.get(id) || 'unknown'}
              copyText={copyText}
              onOpenKeychain={openKeychain}
              onPickSkill={id => openAcademyReader(id, getAcademyState().readerMap)}
              promptTail={PROMPT_TAIL}
              harnesses={rawMachine?.harnesses}
              missing={machine && (
                <KitCard data-academy-needs className="mb-3">
                  {/* What this computer still lacks for it (a key, ffmpeg, a transcriber), and how to get it. */}
                  <b>{machine.missing}</b>
                  {machine.setup && <div>{machine.setup}</div>}
                  {machine.setupAction === 'studio' && <StudioSetupButton />}
                </KitCard>
              )}
            />
          </div>

          {/* "It works" is your own word. The Academy's check marks nothing before its answer. */}
          <div className="flex shrink-0 flex-col gap-1.5 border-t pt-2" style={{ borderColor: 'color-mix(in srgb, currentColor 25%, transparent)' }}>
            {isLocalAcademyPlay(skill.id) && !isServerSkill ? (
              <KitButton variant="primary" data-academy-play-back-cta className="min-h-[44px] w-full text-[16px]" onClick={() => setPlainFor(null)}>
                {isLocalGame(skill.id) ? 'Play this game' : 'Play this lesson'}
              </KitButton>
            ) : (
              <>
                {prof && <ProfPanel job={prof} skill={skill} />}
                <div className="flex items-center gap-2">
                  <KitButton
                    variant="primary"
                    data-academy-works
                    className="min-h-[44px] flex-1 text-[16px]"
                    disabled={busy || checking || (look === 'verified' && !localDefault) || look === 'locked'}
                    onClick={() => { void works() }}
                  >
                    {look === 'verified' && !localDefault ? 'Done ✓' : look === 'locked' ? 'Locked' : 'It works'}
                  </KitButton>
                  {!localDefault && (look === 'claimed' || look === 'verified') && (
                    <KitChip data-academy-reset disabled={busy} onClick={() => { void reset() }} title="Back to not done">Start over</KitChip>
                  )}
                </div>
                <p data-academy-footer-hint className="text-[13px] opacity-90">{footerHint}</p>
                {look !== 'locked' && (look !== 'verified' || localDefault) && (
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span>Or the Academy checks</span>
                    <AcademyTraineeSelect
                      trainee={trainee}
                      trainees={trainees}
                      className={`min-h-[32px] min-w-0 max-w-[170px] flex-1 rounded-md border px-1.5 text-[13px] ${kit === 'parchment' ? 'border-[#6b4423]/50 bg-[#fbf0d6] text-[#241508]' : 'border-white/25 bg-[#0b0f18] text-white'}`}
                    />
                    <KitChip
                      data-academy-ready
                      disabled={busy || checking || !reading}
                      onClick={() => { void ready() }}
                      title={reading ? `The Academy reads ${reading.name}'s conversation and looks for the proof` : 'Pick the agent that did it first'}
                    >
                      {checking ? 'Checking…' : prof?.state === 'error' ? 'Try again' : 'Check it'}
                    </KitChip>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </KitPanel>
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
