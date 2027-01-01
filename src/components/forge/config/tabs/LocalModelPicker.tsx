'use client'
// Settings → Sound, under a voice switch set to local: which model hears him (the owner, 1 Dec: Moonshine or Parakeet v3
// for voice typing; for voice messages also a third). Since 9 Dec that third is Cohere Nano (the owner: "make it an
// option, and make it the default option ... Whisper Turbo can just basically go"): it needs a one-time download, which
// starts when he picks it (picking is the yes) and shows its progress here; a failed one has a button to try again. It
// goes through the agent engine (src/ears.js startCohereAddonInstall). With nothing picked on this browser, the list
// shows the machine's own default for voice messages (lib/voice/machine-voice-defaults.ts), which the engine then uses.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import {
  DEFAULT_LOCAL_MODEL, MESSAGE_LOCAL_MODELS, TYPING_LOCAL_MODELS,
  getSavedLocalModel, setLocalModel, subscribeLocalModels, type LocalVoiceUse,
} from '@/lib/voice/local-voice-models'
import { getMachineVoiceDefaults, subscribeMachineVoiceDefaults, type MachineVoiceDefaults } from '@/lib/voice/machine-voice-defaults'
import { pickVoiceMessageModel } from '@/lib/voice/voice-message-engine'
import { onCoherePicked, onCohereState, type CohereAddonStateName } from '@/lib/voice/cohere-install-intent'

const NO_MACHINE_DEFAULTS: MachineVoiceDefaults = {}

type AddonState = { state: CohereAddonStateName; text: string }

/** Cohere Nano's add-on as the engine has it (asked once, then every 2 s while it installs), and a way to start it. */
function useCohereAddon(enabled: boolean) {
  const [addon, setAddon] = useState<AddonState>({ state: 'unknown', text: '' })
  const ask = useRef<(install?: boolean) => void>(() => {})
  useEffect(() => {
    if (!enabled) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const run = async (install = false) => {
      if (timer) { clearTimeout(timer); timer = null }
      try {
        const next = await getAgentEngineClient().earsCohereAddon(install)
        if (!live) return
        setAddon(next)
        if (next.state === 'installing') timer = setTimeout(() => void run(), 2000)
      } catch {
        if (live) setAddon({ state: 'unavailable', text: 'The agent engine does not answer, or is older than this choice: it takes effect at its next restart.' })
      }
    }
    ask.current = (install = false) => void run(install)
    void run()
    return () => { live = false; if (timer) clearTimeout(timer); ask.current = () => {} }
  }, [enabled])
  return { addon, install: () => ask.current(true) }
}

function CohereAddon({ addon, install }: { addon: AddonState; install: () => void }) {
  if (addon.state === 'ready' || addon.state === 'unknown') return null
  return (
    <div className="mt-1 text-[10px] leading-snug text-amber-200/80">
      {addon.state === 'idle' || addon.state === 'failed' ? (
        <>
          <div>{addon.text || 'Cohere Nano needs a one-time download first.'}</div>
          <button
            type="button"
            onClick={install}
            className="mt-1 rounded border border-amber-200/30 bg-amber-500/10 px-2 py-0.5 font-bold text-amber-100 hover:bg-amber-500/20"
          >
            {addon.state === 'failed' ? 'Try again' : 'Download it'}
          </button>
        </>
      ) : (
        <div>{addon.text || 'Installing Cohere Nano…'}</div>
      )}
      {addon.state !== 'unavailable' && <div className="mt-0.5 text-white/40">Until it is ready, another local model hears your messages.</div>}
    </div>
  )
}

export function LocalModelPicker({ use }: { use: LocalVoiceUse }) {
  const saved = useSyncExternalStore(subscribeLocalModels, () => getSavedLocalModel(use), () => null)
  const { addon, install } = useCohereAddon(use === 'messages')
  const models = use === 'typing' ? TYPING_LOCAL_MODELS : MESSAGE_LOCAL_MODELS
  const machine = useSyncExternalStore(subscribeMachineVoiceDefaults, getMachineVoiceDefaults, () => NO_MACHINE_DEFAULTS)
  const machineDefault = use === 'messages' && machine.messageModel && models.some(m => m.id === machine.messageModel) ? machine.messageModel : DEFAULT_LOCAL_MODEL
  const value = saved ?? machineDefault
  const chosen = models.find(m => m.id === value) || models[0]
  // Picking Cohere is the yes to its download, also before the engine said whether it is there (cohere-install-intent.ts).
  const wantsInstall = useRef(false)
  const pick = (id: string) => {
    if (use === 'messages') pickVoiceMessageModel(id)
    else setLocalModel(use, id)
    const step = id === 'cohere-nano' ? onCoherePicked(addon.state) : { install: false, keep: false }
    wantsInstall.current = step.keep
    if (step.install) install()
  }
  useEffect(() => {
    const step = onCohereState(addon.state, wantsInstall.current)
    wantsInstall.current = step.keep
    if (step.install) install()
    // install is a new function each render but always the same call (ask.current); the state is what matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addon.state])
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
              onClick={() => pick(m.id)}
              className={`px-1.5 py-1 text-[10px] font-bold transition ${active ? 'bg-sky-500/20 text-sky-200' : 'bg-black/30 text-white/55 hover:bg-white/5'}`}
            >
              {m.label}
            </button>
          )
        })}
      </div>
      <div className="mt-1 text-[10px] leading-snug text-white/50">{chosen.note}</div>
      {chosen.id === 'cohere-nano' && <CohereAddon addon={addon} install={install} />}
    </div>
  )
}
