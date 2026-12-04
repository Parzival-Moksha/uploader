'use client'
// ░▒▓ PORTAL CRAFT — the body of the Portal Craft window (Spells > Portal Craft) ▓▒░
// The owner, 27 Nov: "I go to Spells, I go to Portal Craft, I select a portal style, and then there is a question:
// where do you want the portal to go?" Two steps, nothing else: the style (each shown as the real rendered gate,
// public/portal-thumbs/<style>.webp, made by scripts/portal-thumbs/capture.mjs), then New world or Existing world.
// Every portal is two-way: the same style stands in the other world and leads back. No demo router, no
// private/public/free-for-all question: a new world is the owner's own locally and free for all on the hosted Oasis.
// Props in, one choice out (onPlace); PortalCraftSpellTab puts it in the world.

import { useEffect, useMemo, useRef, useState } from 'react'
import { KitButton, KitChip, KitPickTile, KitTextField } from '@/components/ui-kit'
import { PORTAL_GATE_VARIANT_DEFS, type PortalGateVariant } from '@/lib/portal-gates'

export type PortalDestination =
  | { kind: 'new'; name: string }
  | { kind: 'existing'; worldId: string; worldName: string }

export interface PortalCraftChoice {
  variant: PortalGateVariant
  destination: PortalDestination
}

export interface PortalCraftWorld {
  id: string
  name: string
  icon?: string
}

export interface PortalCraftBodyProps {
  /** Worlds a portal may lead to (the current one is left out here). */
  worlds: PortalCraftWorld[]
  activeWorldId: string
  activeWorldName: string
  /** The hosted Oasis: a new world is free for all; locally it is the owner's own. */
  hosted: boolean
  onPlace: (choice: PortalCraftChoice) => void
  /** Thumbnail address for a style (default /portal-thumbs/<style>.webp). */
  thumbFor?: (variant: PortalGateVariant) => string
}

export const portalThumbUrl = (variant: PortalGateVariant, base = process.env.NEXT_PUBLIC_BASE_PATH || '') => `${base}/portal-thumbs/${variant}.webp`

/** The two destinations' own pictures: a new world (a globe with a spark) and an existing one (a globe with a way in). */
function DestinationPicture({ kind }: { kind: 'new' | 'existing' }) {
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="20" cy="24" r="14" />
      <ellipse cx="20" cy="24" rx="14" ry="5.5" opacity="0.7" />
      <ellipse cx="20" cy="24" rx="5.5" ry="14" opacity="0.7" />
      {kind === 'new'
        ? <path d="M35 3 L36.6 7.4 L41 9 L36.6 10.6 L35 15 L33.4 10.6 L29 9 L33.4 7.4 Z" fill="currentColor" stroke="none" />
        : <path d="M29 9 H41 M36 4 L41 9 L36 14" />}
    </svg>
  )
}

/** One of the two big halves: the chosen one filled with its colour. */
function DestinationCard({ kind, chosen, onPick, color }: { kind: 'new' | 'existing'; chosen: boolean; onPick: () => void; color: string }) {
  return (
    <button type="button" onClick={onPick} aria-pressed={chosen} data-portal-destination={kind}
      className="flex flex-1 flex-col items-center justify-center gap-1.5 rounded-lg border-2 px-2 py-4 text-center transition hover:brightness-125"
      style={chosen ? { borderColor: color, background: `${color}2e`, color: '#fff', boxShadow: `0 0 20px ${color}55` } : { borderColor: `${color}77`, color }}>
      <DestinationPicture kind={kind} />
      <span className="text-[15px] font-black uppercase tracking-[0.1em]">{kind === 'new' ? 'New world' : 'Existing world'}</span>
      <span className="text-[11.5px] font-normal normal-case tracking-normal opacity-75">{kind === 'new' ? 'Make one and name it' : 'Pick one you have'}</span>
    </button>
  )
}

export function PortalCraftBody({ worlds, activeWorldId, activeWorldName, hosted, onPlace, thumbFor = v => portalThumbUrl(v) }: PortalCraftBodyProps) {
  const [variant, setVariant] = useState<PortalGateVariant | null>(null)
  const [kind, setKind] = useState<'new' | 'existing' | null>(null)
  const [newName, setNewName] = useState('')
  const [worldId, setWorldId] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  // The style folds to one line once chosen, so the next step is obvious; 'Change' opens it again (the owner's
  // playtest, 3 Dec, item 7).
  const [stylesOpen, setStylesOpen] = useState(true)
  const stepTwo = useRef<HTMLElement>(null)
  // The style grid is tall: once a style is picked, bring the question into view.
  // After picking a door (and when 'new' or 'existing' opens its part), scroll the window all the way down so the button
  // under step two is in view (the owner, 1 Dec: it stopped short, with 'Choose where it leads' just out of sight).
  const stepEnd = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!variant) return
    const t = window.setTimeout(() => stepEnd.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }), 60)
    return () => window.clearTimeout(t)
  }, [variant, kind])

  const others = useMemo(() => worlds.filter(world => world.id !== activeWorldId), [worlds, activeWorldId])
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return q ? others.filter(world => world.name.toLowerCase().includes(q)) : others
  }, [others, filter])
  const chosenWorld = others.find(world => world.id === worldId) || null
  const styleLabel = PORTAL_GATE_VARIANT_DEFS.find(def => def.id === variant)?.label
  const ready = Boolean(variant && (kind === 'new' || (kind === 'existing' && chosenWorld)))

  const place = () => {
    if (!variant || !kind) return
    if (kind === 'new') onPlace({ variant, destination: { kind: 'new', name: newName.trim() || 'New World' } })
    else if (chosenWorld) onPlace({ variant, destination: { kind: 'existing', worldId: chosenWorld.id, worldName: chosenWorld.name } })
  }

  return (
    <div className="flex flex-col gap-3" data-portal-craft>
      <section data-portal-step="style">
        <span className="kit-label">1 · The portal</span>
        {variant && !stylesOpen ? (
          <div className="flex items-center gap-3 rounded-lg border border-white/15 bg-white/5 p-2" data-portal-style-chosen>
            <img src={thumbFor(variant)} alt="" className="h-14 w-14 rounded-md object-cover" />
            <span className="min-w-0 flex-1 text-[15px] font-bold">{styleLabel}</span>
            <KitChip onClick={() => setStylesOpen(true)} data-portal-style-change>Change</KitChip>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {PORTAL_GATE_VARIANT_DEFS.map(def => (
              <KitPickTile
                key={def.id}
                picture={thumbFor(def.id)}
                label={def.label}
                accent={def.accent}
                selected={variant === def.id}
                onClick={() => { setVariant(def.id); setStylesOpen(false) }}
                title={def.desc}
              />
            ))}
          </div>
        )}
      </section>

      {variant && (
        <section ref={stepTwo}>
          <span className="kit-label">2 · Where does it lead?</span>
          <div className="flex gap-2">
            <DestinationCard kind="new" chosen={kind === 'new'} onPick={() => setKind('new')} color="#3ef3e0" />
            <DestinationCard kind="existing" chosen={kind === 'existing'} onPick={() => setKind('existing')} color="#f5c96a" />
          </div>
          {kind === 'new' && (
            <div className="mt-2">
              <KitTextField
                label="Its name"
                placeholder="New World"
                value={newName}
                maxLength={60}
                onChange={event => setNewName((event.target as HTMLInputElement).value)}
                hint={hosted ? 'A new world, open to everyone (free for all).' : 'A new world of your own.'}
              />
            </div>
          )}
          {kind === 'existing' && (
            <div className="mt-2 flex flex-col gap-1.5">
              {others.length > 8 && (
                <KitTextField placeholder="Find a world…" value={filter} onChange={event => setFilter((event.target as HTMLInputElement).value)} />
              )}
              <div className="flex max-h-48 flex-col gap-1 overflow-y-auto pr-1" role="listbox" aria-label="Worlds">
                {shown.map(world => (
                  <KitChip key={world.id} role="option" aria-selected={world.id === worldId} pressed={world.id === worldId} onClick={() => setWorldId(world.id)} className="!justify-start !whitespace-normal text-left">
                    <span aria-hidden>{world.icon || '🌐'}</span> {world.name}
                  </KitChip>
                ))}
                {shown.length === 0 && <span className="kit-hint">{others.length ? 'No world by that name.' : 'There is no other world yet: make a new one.'}</span>}
              </div>
            </div>
          )}
        </section>
      )}

      {ready && (
        <span className="kit-hint">
          Two-way: a {styleLabel} also stands in {kind === 'new' ? (newName.trim() || 'the new world') : chosenWorld?.name} and leads back to {activeWorldName}.
        </span>
      )}
      <div ref={stepEnd} className="flex flex-col">
        {/* 'A big satisfying button' (the owner, 3 Dec): tall, gold, glowing when it can be pressed. */}
        <KitButton variant="primary" disabled={!ready} onClick={place} data-portal-place
          className={`!py-4 !text-[18px] font-black tracking-[0.14em] ${ready ? 'shadow-[0_0_26px_rgba(245,201,106,0.55)]' : ''}`}>
          {ready ? 'PLACE PORTAL' : variant ? 'Choose where it leads' : 'Choose a portal'}
        </KitButton>
      </div>
    </div>
  )
}
