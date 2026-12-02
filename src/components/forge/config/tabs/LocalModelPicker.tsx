'use client'
// Settings → Sound, under a voice switch set to local: which model hears him (the owner, 1 Dec: Moonshine or Parakeet v3
// for voice typing; for voice messages also Whisper Turbo on the graphics card). Whisper needs a one-time add-on: a
// button installs it through the agent engine (src/ears.js startGpuAddonInstall) and shows its progress.

import { useEffect, useState, useSyncExternalStore } from 'react'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import {
  DEFAULT_LOCAL_MODEL, MESSAGE_LOCAL_MODELS, TYPING_LOCAL_MODELS,
  getLocalModel, setLocalModel, subscribeLocalModels, type LocalVoiceUse,
} from '@/lib/voice/local-voice-models'

type AddonState = { state: 'ready' | 'installing' | 'failed' | 'idle' | 'unavailable' | 'unknown'; text: string }

function GpuAddon() {
  const [addon, setAddon] = useState<AddonState>({ state: 'unknown', text: '' })
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const ask = async (install = false) => {
      try {
        const next = await getAgentEngineClient().earsGpuAddon(install)
        if (!live) return
        setAddon(next)
        if (next.state === 'installing') timer = setTimeout(() => void ask(), 2000)
      } catch {
        if (live) setAddon({ state: 'unavailable', text: 'The agent engine does not answer, or is older than this choice: it takes effect at its next restart.' })
      }
    }
    void ask()
    const onInstall = () => void ask(true)
    window.addEventListener('oasis:install-gpu-addon', onInstall)
    return () => { live = false; if (timer) clearTimeout(timer); window.removeEventListener('oasis:install-gpu-addon', onInstall) }
  }, [])
  if (addon.state === 'ready' || addon.state === 'unknown') return null
  return (
    <div className="mt-1 text-[10px] leading-snug text-amber-200/80">
      {addon.state === 'idle' || addon.state === 'failed' ? (
        <>
          {addon.text ? <div>{addon.text}</div> : <div>Whisper needs its graphics-card add-on first (once).</div>}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('oasis:install-gpu-addon'))}
            className="mt-1 rounded border border-amber-200/30 bg-amber-500/10 px-2 py-0.5 font-bold text-amber-100 hover:bg-amber-500/20"
          >
            Install the add-on
          </button>
        </>
      ) : (
        <div>{addon.text || 'Installing the add-on…'}</div>
      )}
    </div>
  )
}

export function LocalModelPicker({ use }: { use: LocalVoiceUse }) {
  const value = useSyncExternalStore(subscribeLocalModels, () => getLocalModel(use), () => DEFAULT_LOCAL_MODEL)
  const models = use === 'typing' ? TYPING_LOCAL_MODELS : MESSAGE_LOCAL_MODELS
  const chosen = models.find(m => m.id === value) || models[0]
  return (
    <div className="mt-1.5">
      <div className={`grid overflow-hidden rounded-lg border border-white/10 ${models.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`} role="radiogroup" aria-label={use === 'typing' ? 'Local voice typing model' : 'Local voice message model'}>
        {models.map(m => {
          const active = m.id === value
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setLocalModel(use, m.id)}
              className={`px-1.5 py-1 text-[10px] font-bold transition ${active ? 'bg-sky-500/20 text-sky-200' : 'bg-black/30 text-white/55 hover:bg-white/5'}`}
            >
              {m.label}
            </button>
          )
        })}
      </div>
      <div className="mt-1 text-[10px] leading-snug text-white/50">{chosen.note}</div>
      {chosen.id === 'whisper-turbo' && <GpuAddon />}
    </div>
  )
}
