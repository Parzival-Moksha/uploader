// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// CRAFT SPELL BODY — Text-to-3D / LLM procedural-scene panel body
// ─═̷─ A trimmed-down craft surface for the standalone Text-to-3D spelltab.
// Reuses the same streaming craft endpoint and oasisStore.craftedScenes list
// as the Wizard Console's full Craft tab, so output lands in the same place. ─═̷─
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CRAFT_INTERRUPT_HEADER, craftStreamEnd, CRAFT_MAX_MS, CRAFT_MAX_PIECES, CRAFT_PREMIUM_CAP_CODE, craftShouldStop, craftStopLine, type CraftStop } from '../../../../lib/craft-limits'
import { beginCraft, craftsRunning, stopCrafts, subscribeCrafts } from '../../../../lib/craft-activity'
import { useOasisStore } from '../../../../store/oasisStore'
import { useInputManager } from '../../../../lib/input-manager'
import { dispatch } from '../../../../lib/event-bus'
import { extractPartialCraftData, isCompleteCraftResponse } from '../../../../lib/craft-stream'
import { shownWorldOf } from '../../../../lib/realtime/call-visit'
import { addToSceneLibrary, getSceneLibrary } from '../../../../lib/forge/scene-library'
import { generateSingleCraftedThumbnail } from '../../../../hooks/useThumbnailGenerator'
import { awardXp } from '../../../../hooks/useXp'
import { derivePlayerCastSpawn } from '../../../../lib/player-avatar-runtime'
import { STREAM_DISTANCE, craftPlacement, streamStart } from '../../../../lib/forge/craft-spawn'
import { CRAFT_MODEL_OPTIONS, craftChoices, craftPicker, DEFAULT_CRAFT_MODEL } from '../../../../lib/craft-models'
import { aimCraft, CraftedGallery, useCraftedGalleryCount } from '../../CraftedGallery'
import type { CraftedScene } from '../../../../lib/conjure/types'
import { CollapsibleSection, scrollIntoViewOnFocus } from '../SpellTabFrame'
import { KitPrice, KitToggle } from '../../../ui-kit'
import { creditsComeBackLine, refreshDemoCredits, useDemoCredits, useDemoCreditsStatus } from '../../../../lib/demo-credits'

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

export interface CraftSpellBodyProps {
  defaultExpandNew?: boolean
  defaultExpandGallery?: boolean
  active?: boolean
  onCraftStarted?: (at: [number, number, number]) => void
  onCraftFailed?: (message: string) => void
  onCraftPartial?: (message: string) => void
  /** Name and fixed origin of the finished craft. */
  onCraftDone?: (name: string, at: [number, number, number]) => void
}

export function CraftSpellBody(props: CraftSpellBodyProps) {
  return useCraftSpellContent(props)
}

// Keep the draft and the in-flight job in the tab when its frame closes to show the scene.
export function useCraftSpellContent({
  defaultExpandNew = true, defaultExpandGallery = true, active = true, onCraftStarted, onCraftFailed, onCraftPartial, onCraftDone,
}: CraftSpellBodyProps) {
  // The starter crafts are read only once this tab is open (it is mounted while closed; Merge Kid on 1bd448f4).
  const galleryCount = useCraftedGalleryCount(active)
  const addCraftedScene = useOasisStore(s => s.addCraftedScene)
  const updateCraftedScene = useOasisStore(s => s.updateCraftedScene)
  const craftModel = useOasisStore(s => s.craftModel)
  const setCraftModel = useOasisStore(s => s.setCraftModel)

  const [prompt, setPrompt] = useState('')
  const promptRevision = useRef(0)
  const [choices, setChoices] = useState<ReturnType<typeof craftPicker> | null>(null)
  const [interactive, setInteractive] = useState(false)
  const [answered, setAnswered] = useState('')
  useEffect(() => {
    if (!active) return
    let live = true
    const current = useOasisStore.getState().craftModel
    fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/craft/models?current=${encodeURIComponent(current)}`, { cache: 'no-store' })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!live) return
        if (!Array.isArray(data?.options)) { setChoices([]); return }
        setChoices(data.options)
        // A saved choice this machine cannot run moves to the first one it can.
        if (current === useOasisStore.getState().craftModel && typeof data.suggested === 'string' && data.suggested !== useOasisStore.getState().craftModel) useOasisStore.getState().setCraftModel(data.suggested)
      })
      .catch(() => { if (live) setChoices([]) })
    return () => { live = false }
  }, [active])
  const options = choices ?? []
  const noneAvailable = options.length === 0
  const [activeCrafts, setActiveCrafts] = useState(0)
  const [error, setError] = useState<string | null>(null)
  // One craft at a time, and it ends (lib/craft-limits.ts; the owner's playtest, 3 Dec: a runaway crocodile, and the
  // next prompt went in while it still ran). The button says it is busy, counts the pieces, and Stop keeps what is made.
  const busyRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)
  const [craftPieces, setCraftPieces] = useState(0)
  const [stopNote, setStopNote] = useState('')
  // A craft goes on when this window is closed (lib/craft-activity.ts): a reopened one still says it is busy.
  const running = useSyncExternalStore(subscribeCrafts, craftsRunning, craftsRunning)
  const busy = activeCrafts > 0 || running > 0
  const [expandNew, setExpandNew] = useState(defaultExpandNew)
  const [expandGallery, setExpandGallery] = useState(defaultExpandGallery)

  const creditStatus = useDemoCreditsStatus()
  const credits = useDemoCredits()
  const pricesPending = creditStatus === 'loading' || creditStatus === 'unavailable'
  const demoClosed = credits?.open === false
  const demoPrices = credits?.prices.craftModels ?? { [DEFAULT_CRAFT_MODEL]: credits?.prices.craft ?? 0 }
  const demoOptions = CRAFT_MODEL_OPTIONS.filter(option => Object.hasOwn(demoPrices, option.id))
  const selectedModel = credits && !Object.hasOwn(demoPrices, craftModel) ? DEFAULT_CRAFT_MODEL : craftModel
  const craftPrice = credits ? demoPrices[selectedModel] : null
  const cannotAfford = credits !== null && craftPrice !== null && credits.creditsLeft < craftPrice

  const handleCraft = useCallback(async () => {
    const text = prompt.trim()
    if (!text || pricesPending || demoClosed || cannotAfford || busyRef.current || craftsRunning() > 0) return
    const submittedRevision = promptRevision.current
    busyRef.current = true
    const controller = new AbortController()
    abortRef.current = controller
    const startedAt = Date.now()
    let stop: CraftStop = null
    setAnswered('')
    setError(null)
    setStopNote('')
    setCraftPieces(0)
    setActiveCrafts(n => n + 1)
    // Where the scene will stand: the conjuring effect plays there from the first second (the owner, 1 Dec).
    const stoodAt = derivePlayerCastSpawn(0).position
    const at = streamStart(stoodAt, derivePlayerCastSpawn(STREAM_DISTANCE).position)
    const endCraft = beginCraft(text, at, () => controller.abort())
    // A stream that goes silent never reaches the checks below (they run on each chunk): the clock ends it too.
    const watchdog = window.setTimeout(() => controller.abort(), CRAFT_MAX_MS + 10_000)
    // Visiting an open-build world leaves the home activeWorldId unchanged.
    const originWorldId = useOasisStore.getState().activeWorldId
    const displayedWorldId = shownWorldOf(useOasisStore.getState())
    const here = () => shownWorldOf(useOasisStore.getState()) === displayedWorldId
    const place = craftPlacement(at, stoodAt)

    const sceneId = `craft_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    const visibleScene = () => here() ? useOasisStore.getState().craftedScenes.find(s => s.id === sceneId) : undefined
    const placeholderScene: CraftedScene = {
      id: sceneId,
      name: 'Crafting...',
      prompt: text,
      objects: [],
      position: at,
      model: selectedModel,
      createdAt: new Date().toISOString(),
    }

    try {
      onCraftStarted?.(at)
      const res = await fetch(`${OASIS_BASE}/api/craft/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [CRAFT_INTERRUPT_HEADER]: 'rs' },
        body: JSON.stringify({ prompt: text, model: selectedModel }),
        signal: controller.signal,
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: 'Craft failed' }))
        if (credits && data.code === CRAFT_PREMIUM_CAP_CODE && useOasisStore.getState().craftModel === selectedModel) {
          setCraftModel(DEFAULT_CRAFT_MODEL)
        }
        throw new Error(data.error || `HTTP ${res.status}`)
      }
      if (!res.body) throw new Error('No stream body')

      const actual = res.headers.get('X-Craft-Actual-Model') || selectedModel
      const provider = res.headers.get('X-Craft-Provider')
      const backend = craftChoices.find(m => m.id === actual)
      const label = backend ? (provider === 'openrouter' ? 'OpenRouter · ' : '') + backend.label : ''
      if (label) setAnswered(label)
      if (here() && !interactive) addCraftedScene({ ...placeholderScene, model: actual })

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let accumulated = ''
      let lastObjectCount = 0
      let interrupted = false
      while (true) {
        let chunk: ReadableStreamReadResult<Uint8Array>
        try { chunk = await reader.read() } catch { interrupted = true; break }
        if (chunk.done) break
        accumulated += decoder.decode(chunk.value, { stream: true })
        const partial = extractPartialCraftData(accumulated)
        if (!interactive && here() && partial.name && partial.name !== 'Crafting...') {
          updateCraftedScene(sceneId, { name: partial.name })
        }
        const shown = partial.objects.slice(0, CRAFT_MAX_PIECES)
        if (shown.length > lastObjectCount) {
          if (!interactive && here()) updateCraftedScene(sceneId, place(shown))
          lastObjectCount = shown.length
          setCraftPieces(shown.length)
        }
        stop = craftShouldStop(partial.objects.length, Date.now() - startedAt)
        if (stop) { await reader.cancel().catch(() => {}); break }
      }

      const end = craftStreamEnd(accumulated)
      accumulated = end.text
      interrupted ||= end.interrupted
      if (end.timedOut) stop = 'time'
      const parsed = extractPartialCraftData(accumulated)
      const finalParsed = { ...parsed, objects: parsed.objects.slice(0, CRAFT_MAX_PIECES) }
      if (finalParsed.objects.length === 0) {
        throw new Error(interrupted ? 'The build was interrupted before the first piece arrived.' : 'LLM returned no valid objects')
      }
      const partialLine = stop ? craftStopLine(stop)
        : controller.signal.aborted ? 'Stopped. The pieces built so far were kept.'
        : interrupted || !isCompleteCraftResponse(accumulated) ? 'The build was interrupted. The pieces built so far were kept.'
        : ''
      if (partialLine && visibleScene()) setStopNote(partialLine)
      if (promptRevision.current === submittedRevision) setPrompt('')
      const finalScene: CraftedScene = {
        id: sceneId,
        name: finalParsed.name || 'Unnamed Scene',
        prompt: text,
        ...place(finalParsed.objects),
        createdAt: placeholderScene.createdAt,
        model: actual,
      }
      if (visibleScene()) updateCraftedScene(sceneId, { name: finalScene.name, objects: finalScene.objects, position: finalScene.position })
      addToSceneLibrary(finalScene).then(() =>
        getSceneLibrary().then(lib => useOasisStore.setState({ sceneLibrary: lib })),
      )
      generateSingleCraftedThumbnail(finalScene).catch(() => {})
      awardXp('CRAFT_SCENE', originWorldId)
      // The visitor may have left or removed the craft while it was growing.
      if (interactive && here()) {
        // A newer action takes priority over an asynchronous result.
        if (useOasisStore.getState().placementPending || useInputManager.getState()._uiLayerStack.some(id => id !== 'spelltab-text-to-3d')) {
          onCraftPartial?.((partialLine || 'Your craft is ready.') + ' Choose it under Your Crafts to place it.')
          return
        }
        aimCraft(finalScene)
        onCraftPartial?.([partialLine, label, 'Aim and place your craft.'].filter(Boolean).join(' · '))
        return
      }
      const standing = visibleScene()
      if (standing && standing.objects.length > 0) {
        dispatch({ type: 'SAVE_WORLD' })
        if (partialLine) onCraftPartial?.(partialLine)
        else onCraftDone?.(standing.name, standing.position)
        if (label && actual !== selectedModel) onCraftPartial?.('Built by ' + label)
      }
    } catch (err) {
      const message = controller.signal.aborted ? 'Stopped before the first piece.' : err instanceof Error ? err.message : 'Craft failed'
      setError(message)
      onCraftFailed?.(message)
      const existing = visibleScene()
      if (existing && existing.objects.length === 0) {
        dispatch({ type: 'REMOVE_CRAFTED_SCENE', payload: { id: sceneId } })
      }
    } finally {
      busyRef.current = false
      abortRef.current = null
      void refreshDemoCredits()
      window.clearTimeout(watchdog)
      endCraft(Boolean(visibleScene()?.objects.length))
      setActiveCrafts(n => Math.max(0, n - 1))
    }
  }, [interactive, prompt, selectedModel, pricesPending, demoClosed, cannotAfford, credits, setCraftModel, addCraftedScene, updateCraftedScene, onCraftStarted, onCraftFailed, onCraftPartial, onCraftDone])

  if (!active) return null
  return (
    <div className="flex min-h-0 flex-col space-y-2">
      <CollapsibleSection
        label="New Craft"
        accentColor="#60A5FA"
        expanded={expandNew}
        onToggle={() => setExpandNew(e => !e)}
        rightSlot={pricesPending ? undefined : credits ? demoOptions.find(m => m.id === selectedModel)?.label : options.find(m => m.id === selectedModel)?.tier}
      >
        {pricesPending ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-blue-200" role="status">
            {creditStatus === 'loading' ? 'Checking craft prices...' : 'Craft prices are unavailable.'}
            {creditStatus === 'unavailable' && (
              <button type="button" className="underline" onClick={() => void refreshDemoCredits()}>Retry</button>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <select
              value={!credits && noneAvailable ? '' : selectedModel}
              disabled={!credits && noneAvailable}
              aria-label="Craft model"
              onChange={e => setCraftModel(e.target.value)}
              className="min-w-0 flex-1 text-[10px] bg-black/60 border border-blue-500/30 rounded px-2 py-1 text-blue-200 font-mono focus:outline-none focus:border-blue-400/60 cursor-pointer"
            >
              {credits ? demoOptions.map(m => (
                <option key={m.id} value={m.id}>{m.label} ({demoPrices[m.id]} {demoPrices[m.id] === 1 ? 'credit' : 'credits'})</option>
              )) : noneAvailable ? <option value="">{choices ? 'No model ready' : 'Checking models…'}</option>
                : (['Subscription', 'API'] as const).map(tier => {
                  const models = options.filter(m => m.tier === tier)
                  return models.length > 0 && <optgroup key={tier} label={tier}>
                    {models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </optgroup>
                })}
            </select>
            {craftPrice !== null && <KitPrice credits={craftPrice} />}
          </div>
        )}
        {!pricesPending && !credits && choices && noneAvailable && (
          <div className="text-[10px] font-mono text-amber-300/90">
            Sign in to a supported CLI or add an API key in Keychain. You can still place starters below.
          </div>
        )}

        {!credits && options.some(m => m.id === selectedModel && m.tier === 'Subscription') && (
          <div className="text-[11px] opacity-80">If this login reaches its limit, Craft can try another configured Claude account.</div>
        )}
        {answered && <div className="text-xs font-semibold" role="status">Last reply · {answered}</div>}
        <KitToggle label="Place with reticle" checked={interactive} disabled={busy} onChange={setInteractive} />
        <textarea
          value={prompt}
          onChange={e => {
            promptRevision.current++
            setPrompt(e.target.value)
          }}
          onFocus={scrollIntoViewOnFocus}
          rows={3}
          placeholder="craft a red house with a blue door and chimney..."
          className="w-full text-xs bg-black/60 border border-blue-500/30 rounded-lg px-3 py-2 text-gray-200 placeholder-gray-600 resize-none focus:outline-none focus:border-blue-400/60 font-mono"
        />

        <div className="flex items-center justify-between gap-2">
          <span className="text-[9px] text-blue-400/60 font-mono">
            {demoClosed ? 'Paid spells are closed.' : pricesPending ? '' : credits && craftPrice !== null
              ? (cannotAfford ? creditsComeBackLine(credits) : `This craft: ${craftPrice} credit${craftPrice === 1 ? '' : 's'}. You have ${credits.creditsLeft}.`)
              : 'Streaming LLM scene composer'}
          </span>
          <div className="flex items-center gap-1.5">
            {busy && (
              <button
                onClick={stopCrafts}
                data-craft-stop
                title="Stop: the craft keeps the pieces it has made"
                className="px-2 py-1.5 rounded-lg text-xs font-bold"
                style={{ background: 'rgba(239, 68, 68, 0.22)', color: '#fca5a5', border: '1px solid rgba(239, 68, 68, 0.5)' }}
              >
                Stop
              </button>
            )}
            <button
              onClick={handleCraft}
              data-craft-busy={busy ? '1' : '0'}
              disabled={!prompt.trim() || pricesPending || demoClosed || (!credits && noneAvailable) || cannotAfford || busy}
              className="px-3 py-1.5 rounded-lg text-xs font-bold transition-all disabled:opacity-30 disabled:cursor-not-allowed"
              style={{
                background: 'rgba(59, 130, 246, 0.3)',
                color: '#93C5FD',
                border: '1px solid rgba(59, 130, 246, 0.5)',
              }}
            >
              {activeCrafts > 0 ? `Crafting… ${craftPieces} piece${craftPieces === 1 ? '' : 's'}` : busy ? 'Crafting…' : 'Craft ⚙'}
            </button>
          </div>
        </div>

        {stopNote && (
          <div className="text-[10px] text-amber-300/90 font-mono">{stopNote}</div>
        )}
        {error && (
          <div className="text-[10px] text-red-400 font-mono">{error}</div>
        )}
      </CollapsibleSection>

      <CollapsibleSection
        label={`Gallery (${galleryCount})`}
        accentColor="#60A5FA"
        expanded={expandGallery}
        onToggle={() => setExpandGallery(e => !e)}
      >
        <CraftedGallery defaultColumns={3} previewHeight={220} />
      </CollapsibleSection>
    </div>
  )
}
