// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// CRAFT SPELL BODY — Text-to-3D / LLM procedural-scene panel body
// ─═̷─ A trimmed-down craft surface for the standalone Text-to-3D spelltab.
// Reuses the same streaming craft endpoint and oasisStore.craftedScenes list
// as the Wizard Console's full Craft tab, so output lands in the same place. ─═̷─
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CRAFT_MAX_MS, CRAFT_MAX_PIECES, craftShouldStop, craftStopLine, type CraftStop } from '../../../../lib/craft-limits'
import { beginCraft, craftsRunning, stopCrafts, subscribeCrafts } from '../../../../lib/craft-activity'
import { useOasisStore } from '../../../../store/oasisStore'
import { dispatch } from '../../../../lib/event-bus'
import { extractPartialCraftData } from '../../../../lib/craft-stream'
import { addToSceneLibrary, getSceneLibrary } from '../../../../lib/forge/scene-library'
import { generateSingleCraftedThumbnail } from '../../../../hooks/useThumbnailGenerator'
import { awardXp } from '../../../../hooks/useXp'
import { derivePlayerCastSpawn } from '../../../../lib/player-avatar-runtime'
import { CRAFT_MODEL_OPTIONS } from '../../../../lib/craft-models'
import { CraftedGallery, galleryScenes } from '../../CraftedGallery'
import type { CraftedScene } from '../../../../lib/conjure/types'
import { CollapsibleSection, scrollIntoViewOnFocus } from '../SpellTabFrame'
import { KitPrice } from '../../../ui-kit'
import { creditsComeBackLine, refreshDemoCredits, useDemoCredits } from '../../../../lib/demo-credits'

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

export interface CraftSpellBodyProps {
  defaultExpandNew?: boolean
  defaultExpandGallery?: boolean
}

export function CraftSpellBody({ defaultExpandNew = true, defaultExpandGallery = true }: CraftSpellBodyProps) {
  const craftedScenes = useOasisStore(s => s.craftedScenes)
  const sceneLibrary = useOasisStore(s => s.sceneLibrary)
  const addCraftedScene = useOasisStore(s => s.addCraftedScene)
  const updateCraftedScene = useOasisStore(s => s.updateCraftedScene)
  const craftModel = useOasisStore(s => s.craftModel)
  const setCraftModel = useOasisStore(s => s.setCraftModel)

  const [prompt, setPrompt] = useState('')
  // Which models this machine can run (GET /api/craft/models: Claude Code signed in, an OpenRouter key). The owner,
  // 27 Nov: active or greyed out by the subscriptions and keys you have. null until the answer is in.
  const [choices, setChoices] = useState<Array<{ id: string; label: string; available: boolean; why: string }> | null>(null)
  useEffect(() => {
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
  }, [])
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

  const handleCraft = useCallback(async () => {
    const text = prompt.trim()
    if (!text || busyRef.current || craftsRunning() > 0) return
    busyRef.current = true
    const controller = new AbortController()
    abortRef.current = controller
    const startedAt = Date.now()
    let stop: CraftStop = null
    setError(null)
    setStopNote('')
    setCraftPieces(0)
    setPrompt('')
    setActiveCrafts(n => n + 1)
    // Where the scene will stand: the conjuring effect plays there from the first second (the owner, 1 Dec).
    const spawn = derivePlayerCastSpawn(4)
    const endCraft = beginCraft(text, spawn.position, () => controller.abort())
    // A stream that goes silent never reaches the checks below (they run on each chunk): the clock ends it too.
    const watchdog = window.setTimeout(() => controller.abort(), CRAFT_MAX_MS + 10_000)
    const originWorldId = useOasisStore.getState().activeWorldId

    const sceneId = `craft_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    const placeholderScene: CraftedScene = {
      id: sceneId,
      name: 'Crafting...',
      prompt: text,
      objects: [],
      position: spawn.position,
      model: craftModel,
      createdAt: new Date().toISOString(),
    }

    try {
      const res = await fetch(`${OASIS_BASE}/api/craft/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: text, model: craftModel }),
        signal: controller.signal,
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: 'Craft failed' }))
        throw new Error(data.error || `HTTP ${res.status}`)
      }
      if (!res.body) throw new Error('No stream body')

      if (useOasisStore.getState().activeWorldId === originWorldId) {
        addCraftedScene(placeholderScene)
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let accumulated = ''
      let lastObjectCount = 0
      while (true) {
        let chunk: ReadableStreamReadResult<Uint8Array>
        try { chunk = await reader.read() } catch { break } // Stop pressed: keep what came
        if (chunk.done) break
        accumulated += decoder.decode(chunk.value, { stream: true })
        const partial = extractPartialCraftData(accumulated)
        if (partial.name && partial.name !== 'Crafting...') {
          updateCraftedScene(sceneId, { name: partial.name })
        }
        const shown = partial.objects.slice(0, CRAFT_MAX_PIECES)
        if (shown.length > lastObjectCount) {
          updateCraftedScene(sceneId, { objects: [...shown] })
          lastObjectCount = shown.length
          setCraftPieces(shown.length)
        }
        stop = craftShouldStop(partial.objects.length, Date.now() - startedAt)
        if (stop) { await reader.cancel().catch(() => {}); break }
      }

      const parsed = extractPartialCraftData(accumulated)
      const finalParsed = { ...parsed, objects: parsed.objects.slice(0, CRAFT_MAX_PIECES) }
      if (stop) setStopNote(craftStopLine(stop))
      else if (controller.signal.aborted) setStopNote('Stopped: the craft keeps what it made.')
      if (finalParsed.objects.length === 0) {
        dispatch({ type: 'REMOVE_CRAFTED_SCENE', payload: { id: sceneId } })
        throw new Error('LLM returned no valid objects')
      }
      const finalScene: CraftedScene = {
        id: sceneId,
        name: finalParsed.name || 'Unnamed Scene',
        prompt: text,
        objects: finalParsed.objects,
        position: spawn.position,
        createdAt: placeholderScene.createdAt,
        model: craftModel,
      }
      updateCraftedScene(sceneId, { name: finalScene.name, objects: finalScene.objects })
      addToSceneLibrary(finalScene).then(() =>
        getSceneLibrary().then(lib => useOasisStore.setState({ sceneLibrary: lib })),
      )
      generateSingleCraftedThumbnail(finalScene).catch(() => {})
      awardXp('CRAFT_SCENE', originWorldId)
      dispatch({ type: 'SAVE_WORLD' })
    } catch (err) {
      setError(controller.signal.aborted ? 'Stopped before the first piece.' : err instanceof Error ? err.message : 'Craft failed')
      const existing = useOasisStore.getState().craftedScenes.find(s => s.id === sceneId)
      if (existing && existing.objects.length === 0) {
        dispatch({ type: 'REMOVE_CRAFTED_SCENE', payload: { id: sceneId } })
      }
    } finally {
      busyRef.current = false
      abortRef.current = null
      void refreshDemoCredits()
      window.clearTimeout(watchdog)
      endCraft(useOasisStore.getState().craftedScenes.some(s => s.id === sceneId && s.objects.length > 0))
      setActiveCrafts(n => Math.max(0, n - 1))
    }
  }, [prompt, craftModel, addCraftedScene, updateCraftedScene])

  // The deployed Oasis crafts with one pinned model at a fixed price (the doorman); its button shows that price, and
  // what a craft costs and what is left shows before crafting (the owner at the event, 28 Nov).
  const credits = useDemoCredits()
  const craftPrice = credits ? credits.prices.craft : null
  const cannotAfford = credits !== null && craftPrice !== null && credits.creditsLeft < craftPrice

  return (
    <div className="space-y-2">
      <CollapsibleSection
        label="New Craft"
        accentColor="#60A5FA"
        expanded={expandNew}
        onToggle={() => setExpandNew(e => !e)}
        rightSlot={credits ? 'DeepSeek' : CRAFT_MODEL_OPTIONS.find(m => m.id === craftModel)?.label || craftModel}
      >
        {credits && craftPrice !== null ? (
          <div className="flex items-center justify-between gap-2 rounded border border-blue-500/30 bg-black/60 px-2 py-1 text-[10px] font-mono text-blue-200" title="The model this Oasis crafts with">
            <span>DeepSeek V4.1 Flash</span>
            <KitPrice credits={craftPrice} />
          </div>
        ) : (
        <select
          value={craftModel}
          onChange={e => setCraftModel(e.target.value)}
          className="w-full text-[10px] bg-black/60 border border-blue-500/30 rounded px-2 py-1 text-blue-200 font-mono focus:outline-none focus:border-blue-400/60 cursor-pointer"
        >
          {options.map(m => (
            <option key={m.id} value={m.id} disabled={!m.available} title={m.why || undefined}>
              {m.available ? m.label : `${m.label} · ${m.why}`}
            </option>
          ))}
        </select>
        )}
        {!credits && noneAvailable && (
          <div className="text-[10px] font-mono text-amber-300/90">
            No model can craft here yet: sign in to Claude Code, or add an OpenRouter key in the Keychain.
          </div>
        )}

        <textarea
          value={prompt}
          onChange={e => setPrompt(e.target.value)}
          onFocus={scrollIntoViewOnFocus}
          rows={3}
          placeholder="craft a red house with a blue door and chimney..."
          className="w-full text-xs bg-black/60 border border-blue-500/30 rounded-lg px-3 py-2 text-gray-200 placeholder-gray-600 resize-none focus:outline-none focus:border-blue-400/60 font-mono"
        />

        <div className="flex items-center justify-between gap-2">
          <span className="text-[9px] text-blue-400/60 font-mono">
            {credits && craftPrice !== null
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
              disabled={!prompt.trim() || (!credits && noneAvailable) || cannotAfford || busy}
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
        label={`Gallery (${galleryScenes(craftedScenes, sceneLibrary).length})`}
        accentColor="#60A5FA"
        expanded={expandGallery}
        onToggle={() => setExpandGallery(e => !e)}
      >
        {/* Thumbnails, not names: click places, ⓘ opens the rotating preview (CraftedGallery). */}
        <CraftedGallery defaultColumns={3} />
      </CollapsibleSection>
    </div>
  )
}
