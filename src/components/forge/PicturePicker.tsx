'use client'
// ░▒▓ PICTURE PICKER — two menus, Provider and Model ▓▒░
// The owner (14 Dec 2026): "so every user always knows whether they are spending OpenRouter money or their own
// subscription". Provider lists what this Oasis found (Antigravity, the ChatGPT plan, OpenRouter; GET /api/imagine),
// the ones not set up greyed out with why; Model lists only the chosen provider's models; one line under them says who
// pays. Used by the Text to Pic spell (GeneratePicBody) and the Wizard console's Imagine tab. The choice is kept in
// this browser, so both panels and the next visit start where the person left off.

import { useCallback, useEffect, useState } from 'react'
import { usePicturePlanRead, type PicturePlanInfo } from '@/lib/picture-plan-client'
import { PICTURE_PROVIDERS, pictureProvider, resolvePicturePick, type PicturePick } from '@/lib/picture-providers'

const STORE_KEY = 'oasis:picture-pick'

interface Chosen { provider: string | null; model: string | null }

function readChosen(): Chosen {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORE_KEY) || 'null') as Partial<Chosen> | null
    return { provider: typeof raw?.provider === 'string' ? raw.provider : null, model: typeof raw?.model === 'string' ? raw.model : null }
  } catch {
    return { provider: null, model: null }
  }
}

function keepChosen(chosen: Chosen) {
  try { window.localStorage.setItem(STORE_KEY, JSON.stringify(chosen)) } catch { /* private mode: this visit only */ }
}

export interface PicturePickState {
  info: PicturePlanInfo | null
  /** The providers read failed: nothing is picked, so Imagine stays off until retry() gets an answer. */
  failed: boolean
  retry: () => void
  pick: PicturePick
  chooseProvider: (provider: string) => void
  chooseModel: (model: string) => void
}

/** The two menus' state: what the server offers, what the person chose, and what that resolves to here. */
export function usePicturePick(): PicturePickState {
  const { info, failed, retry } = usePicturePlanRead()
  const [chosen, setChosen] = useState<Chosen>({ provider: null, model: null })
  useEffect(() => { setChosen(readChosen()) }, [])
  const pick = resolvePicturePick({
    availability: info?.providers ?? [],
    defaultModel: info?.defaultModel,
    chosenProvider: chosen.provider,
    chosenModel: chosen.model,
  })
  const chooseProvider = useCallback((provider: string) => {
    const next = { provider, model: null }
    keepChosen(next)
    setChosen(next)
  }, [])
  const chooseModel = useCallback((model: string) => {
    setChosen(current => {
      const next = { provider: current.provider ?? pick.provider, model }
      keepChosen(next)
      return next
    })
  }, [pick.provider])
  return { info, failed, retry, pick, chooseProvider, chooseModel }
}

export function PicturePicker({ state, accentColor = '#EC4899' }: { state: PicturePickState; accentColor?: string }) {
  const { info, failed, retry, pick, chooseProvider, chooseModel } = state
  const selectClass = 'text-[10px] bg-black/60 rounded px-2 py-1 text-pink-200 font-mono focus:outline-none cursor-pointer disabled:cursor-default disabled:opacity-50'
  const border = { border: `1px solid ${accentColor}55` }
  const provider = pictureProvider(pick.provider)
  const rows = info?.providers ?? []
  return (
    <div className="space-y-1" data-picture-picker>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-[9px] uppercase tracking-wider font-mono" style={{ color: `${accentColor}aa` }}>
          Provider
          <select
            aria-label="Picture provider"
            value={pick.provider ?? ''}
            disabled={!info || pick.providers.length === 0}
            onChange={e => chooseProvider(e.target.value)}
            className={selectClass}
            style={border}
          >
            {!info && <option value="">{failed ? 'Could not check' : 'Looking…'}</option>}
            {info && pick.providers.length === 0 && <option value="">None set up</option>}
            {PICTURE_PROVIDERS.map(p => {
              const row = rows.find(r => r.key === p.key)
              if (!info) return null
              return row?.available
                ? <option key={p.key} value={p.key}>{p.label}{p.free ? ' · free' : ' · paid'}</option>
                : <option key={p.key} value={p.key} disabled title={row?.reason}>{p.label} · not set up</option>
            })}
          </select>
        </label>
        <label className="flex items-center gap-1 text-[9px] uppercase tracking-wider font-mono" style={{ color: `${accentColor}aa` }}>
          Model
          <select
            aria-label="Picture model"
            value={pick.model ?? ''}
            disabled={pick.models.length <= 1}
            onChange={e => chooseModel(e.target.value)}
            className={selectClass}
            style={border}
          >
            {pick.models.length === 0 && <option value="">—</option>}
            {pick.models.map(m => (
              <option key={m.key} value={m.key} title={m.desc}>{m.label}</option>
            ))}
          </select>
        </label>
      </div>
      {failed && (
        <div className="flex items-center gap-2 text-[9px] font-mono text-amber-300" data-picture-providers-failed>
          Could not check which picture providers this Oasis has.
          <button type="button" onClick={retry} className="underline cursor-pointer" data-picture-providers-retry>Try again</button>
        </div>
      )}
      <div className="text-[9px] font-mono" style={{ color: provider?.free ? '#86efac' : `${accentColor}cc` }} data-picture-pays>
        {provider
          ? provider.pays
          : info
            ? 'No picture provider here yet: sign in to Antigravity (agy) or Codex on this computer, or set an OpenRouter key.'
            : ''}
      </div>
    </div>
  )
}
