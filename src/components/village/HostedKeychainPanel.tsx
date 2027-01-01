'use client'

import { useEffect, useRef, useState } from 'react'
import catalog from '@/lib/village/academy-public-catalog.json'
import { HEADING, keySections, OPEN_ICONS, ownedStyle } from './keychain-layout'
import { KitToggle, useKitStyle, KitCard, KitTextField, KitSelectField } from '../ui-kit'
import { workshopKeys } from './workshop-progress'

/** The first two letters of a service's name: what its tile shows when it has no picture (as the owner's Keys tab does). */
export function keyInitials(name: string): string {
  return name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?'
}

/** The tile's picture, given whether it failed to load (so both looks can be shown and tested). */
export function KeyLogoView({ name, logo, failed, onError, imgRef }: { name: string; logo: string; failed: boolean; onError?: () => void; imgRef?: React.Ref<HTMLImageElement> }) {
  if (failed) return <span data-workshop-logo="initials" className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-black/30 text-[13px] font-black">{keyInitials(name)}</span>
  return <img loading="lazy" decoding="async" ref={imgRef} data-workshop-logo src={logo} alt="" width={36} height={36} onError={onError} className={`h-9 w-9 shrink-0 rounded object-contain ${logo.endsWith('.svg') ? 'bg-white p-1' : 'bg-black/20'}`} />
}

/** Use the demo's open-license icons; "A domain" draws its own globe sign; a service without one shows initials. */
function KeyLogo({ id, name }: { id: string; name: string }) {
  const logo = `/ui/keys-open/${id}.svg`
  const [failed, setFailed] = useState(false)
  const img = useRef<HTMLImageElement>(null)
  // A picture that failed before the page woke up has already fired its error: read it from the element.
  useEffect(() => { const el = img.current; if (el && el.complete && el.naturalWidth === 0) setFailed(true) }, [logo])
  if (id === 'registrar') {
    return (
      <span data-workshop-logo="domain" className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-black/30">
        <svg aria-hidden width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9.5" />
          <ellipse cx="12" cy="12" rx="4.2" ry="9.5" />
          <path d="M2.8 12h18.4M4.3 7.5h15.4M4.3 16.5h15.4" />
        </svg>
      </span>
    )
  }
  return <KeyLogoView name={name} logo={logo} failed={failed || !OPEN_ICONS.has(id)} onError={() => setFailed(true)} imgRef={img} />
}

/** No key input, local scan, request or server write exists in this hosted checklist. */
export function HostedKeychainPanel() {
  const theme = useKitStyle()
  const held = workshopKeys.useFlags()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const keys = catalog.keys.filter(item => `${item.name} ${item.kind}`.toLowerCase().includes(query.toLowerCase()) && (filter === 'all' || (filter === 'mine') === held.has(item.id)))
  return <div data-workshop="keys" className="flex h-full min-h-0 flex-col gap-3">
    <div className="shrink-0"><h2 className="text-xl font-bold">Your keys and accounts</h2><p className="text-sm opacity-75">Tick what you have. Your checklist stays in this browser.</p><p className="text-sm opacity-75">No secret keys are needed or collected here.</p></div>
    <div className="flex shrink-0 gap-2"><div className="min-w-0 flex-1"><KitTextField data-voice-mic="off" aria-label="Find a service" placeholder="Find a service" value={query} onChange={event => setQuery(event.target.value)} className="w-full" /></div><KitSelectField aria-label="Key filter" value={filter} onChange={event => setFilter(event.target.value)} className="rounded px-2"><option value="all">All {catalog.keys.length}</option><option value="mine">Have it</option><option value="get">To get</option></KitSelectField></div>
    <div className="min-h-0 flex-1 overflow-y-auto pr-1">
      {keySections(keys).map(({ title, rows }) => (
        <section key={title} className="mb-5">
          <h3 className={HEADING}>{title}</h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {rows.map(item => (
              <KitCard key={item.id} data-workshop-key={item.id} style={ownedStyle(theme, held.has(item.id))}>
                <div className="mb-2 flex items-start gap-2">
                  <KeyLogo id={item.id} name={item.name} />
                  <h4 className="min-w-0 flex-1 font-bold [overflow-wrap:anywhere]">{item.name}</h4>
                  <a href={item.link} target="_blank" rel="noopener noreferrer" className="shrink-0 text-[12px] font-bold underline underline-offset-2">Get it ↗</a>
                </div>
                <KitToggle label="Have it" name={`Have ${item.name}`} checked={held.has(item.id)} onChange={checked => workshopKeys.set(item.id, checked)} />
              </KitCard>
            ))}
          </div>
        </section>
      ))}
      {!keys.length && <p className="p-3 text-sm">No matching services.</p>}
    </div>
  </div>
}
