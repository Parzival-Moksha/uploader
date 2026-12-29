// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// CRAFT SPELL BODY — Text-to-3D / LLM procedural-scene panel body
// ─═̷─ A trimmed-down craft surface for the standalone Text-to-3D spelltab.
// Reuses the same streaming craft endpoint and oasisStore.craftedScenes list
// as the Wizard Console's full Craft tab, so output lands in the same place. ─═̷─
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CRAFT_MAX_MS, CRAFT_MAX_PIECES, CRAFT_PREMIUM_CAP_CODE, craftShouldStop, craftStopLine, type CraftStop } from '../../../../lib/craft-limits'
import { beginCraft, craftsRunning, stopCrafts, subscribeCrafts } from '../../../../lib/craft-activity'
import { useOasisStore } from '../../../../store/oasisStore'
import { dispatch } from '../../../../lib/event-bus'
import { extractPartialCraftData, isCompleteCraftResponse } from '../../../../lib/craft-stream'
import { shownWorldOf } from '../../../../lib/realtime/call-visit'
import { addToSceneLibrary, getSceneLibrary } from '../../../../lib/forge/scene-library'
import { generateSingleCraftedThumbnail } from '../../../../hooks/useThumbnailGenerator'
import { awardXp } from '../../../../hooks/useXp'
import { derivePlayerCastSpawn } from '../../../../lib/player-avatar-runtime'
import { STREAM_DISTANCE, craftPlacement, streamStart } from '../../../../lib/forge/craft-spawn'
import { CRAFT_MODEL_OPTIONS, DEFAULT_CRAFT_MODEL } from '../../../../lib/craft-models'
import { CraftedGallery, useCraftedGalleryCount } from '../../CraftedGallery'
import type { CraftedScene } from '../../../../lib/conjure/types'
import { CollapsibleSection, scrollIntoViewOnFocus } from '../SpellTabFrame'
import { KitPrice } from '../../../ui-kit'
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
  // Which models this machine can run (GET /api/craft/models: Claude Code signed in, an OpenRouter key). The owner,
  // 27 Nov: active or greyed out by the subscriptions and keys you have. null until the answer is in.
  const [choices, setChoices] = useState<Array<{ id: string; label: string; available: boolean; why: string }> | null>(null)
  useEffect(() => {
    if (!active) return
    let live = true
    fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/craft/models?current=${encodeURIComponent(useOasisStore.getState().craftModel)}`, { cache: 'no-store' })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!live || !data) return
        setChoices(data.options)
        // A saved choice this machine cannot run moves to the first one it can.
        if (typeof data.suggested === 'string' && data.suggested !== useOasisStore.getState().craftModel) useOasisStore.getState().setCraftModel(data.suggested)
      })
      .catch(() => {})
    return () => { live = false }
  }, [active])
  const options = choices ?? CRAFT_MODEL_OPTIONS.map(option => ({ id: option.id, label: option.label, available: true, why: '' }))
  const noneAvailable = choices !== null && !choices.some(choice => choice.available)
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
        headers: { 'Content-Type': 'application/json' },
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

      if (here()) addCraftedScene(placeholderScene)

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
        if (here() && partial.name && partial.name !== 'Crafting...') {
          updateCraftedScene(sceneId, { name: partial.name })
        }
        const shown = partial.objects.slice(0, CRAFT_MAX_PIECES)
        if (shown.length > lastObjectCount) {
          if (here()) updateCraftedScene(sceneId, place(shown))
          lastObjectCount = shown.length
          setCraftPieces(shown.length)
        }
        stop = craftShouldStop(partial.objects.length, Date.now() - startedAt)
        if (stop) { await reader.cancel().catch(() => {}); break }
      }

      const parsed = extractPartialCraftData(accumulated)
      const finalParsed = { ...parsed, objects: parsed.objects.slice(0, CRAFT_MAX_PIECES) }
      if (finalParsed.objects.length === 0) {
        throw new Error('LLM returned no valid objects')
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
        model: selectedModel,
      }
      if (visibleScene()) updateCraftedScene(sceneId, { name: finalScene.name, objects: finalScene.objects, position: finalScene.position })
      addToSceneLibrary(finalScene).then(() =>
        getSceneLibrary().then(lib => useOasisStore.setState({ sceneLibrary: lib })),
      )
      generateSingleCraftedThumbnail(finalScene).catch(() => {})
      awardXp('CRAFT_SCENE', originWorldId)
      // The visitor may have left or removed the craft while it was growing.
      const standing = visibleScene()
      if (standing && standing.objects.length > 0) {
        dispatch({ type: 'SAVE_WORLD' })
        if (partialLine) onCraftPartial?.(partialLine)
        else onCraftDone?.(standing.name, standing.position)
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
  }, [prompt, selectedModel, pricesPending, demoClosed, cannotAfford, credits, setCraftModel, addCraftedScene, updateCraftedScene, onCraftStarted, onCraftFailed, onCraftPartial, onCraftDone])

  if (!active) return null
  return (
    <div className="space-y-2">
      <CollapsibleSection
        label="New Craft"
        accentColor="#60A5FA"
        expanded={expandNew}
        onToggle={() => setExpandNew(e => !e)}
        rightSlot={pricesPending ? undefined : CRAFT_MODEL_OPTIONS.find(m => m.id === selectedModel)?.label || selectedModel}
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
              value={selectedModel}
              aria-label="Craft model"
              onChange={e => setCraftModel(e.target.value)}
              className="min-w-0 flex-1 text-[10px] bg-black/60 border border-blue-500/30 rounded px-2 py-1 text-blue-200 font-mono focus:outline-none focus:border-blue-400/60 cursor-pointer"
            >
              {credits ? demoOptions.map(m => (
                <option key={m.id} value={m.id}>{m.label} ({demoPrices[m.id]} {demoPrices[m.id] === 1 ? 'credit' : 'credits'})</option>
              )) : options.map(m => (
                <option key={m.id} value={m.id} disabled={!m.available} title={m.why || undefined}>
                  {m.available ? m.label : `${m.label} · ${m.why}`}
                </option>
              ))}
            </select>
            {craftPrice !== null && <KitPrice credits={craftPrice} />}
          </div>
        )}
        {!pricesPending && !credits && noneAvailable && (
          <div className="text-[10px] font-mono text-amber-300/90">
            No model can craft here yet: sign in to Claude Code, or add an OpenRouter key in the Keychain.
          </div>
        )}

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
        {/* Thumbnails, not names: a tap places a copy in front of the player, ⓘ opens the rotating preview (CraftedGallery). */}
        <CraftedGallery defaultColumns={3} />
      </CollapsibleSection>
    </div>
  )
}
