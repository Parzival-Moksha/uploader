'use client'

// ░▒▓ VILLAGE ACADEMY KEYCHAIN — every key an agent can hold, and which of them you hold ▓▒░
// The Character menu's Keys tab (CharacterMenu.tsx owns the frame, the keys and closing): a card per key,
// with its provider's logo, grouped by kind, in three tabs: All, Mine, To get. Behind "why": where it was
// found (a file and a variable's name, a login, a plugin: never a value), the spells and skills it opens.
//
// Adding a key: a masked field that writes the value into this Oasis's local .env. The field is not a
// React-controlled input, it is read once when you press Save and emptied at once; the answer from the
// server carries no value, and nothing here sends it to an agent.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { ACADEMY_KEY_COLOR, type AcademyKeyKind } from '../../lib/village/village-academy'
import type { KeychainKeyView } from '../../lib/village/keychain'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { HostedKeychainPanel } from './HostedKeychainPanel'
import { workshopKeys } from './workshop-progress'
import { showNotice } from '../forge/GlobalNotice'
import { changeKeychain, getKeychainState, refreshKeychain, subscribeKeychain } from './keychain-store'
import { KitButton, KitCard, KitTabs, useKitStyle } from '../ui-kit'

// Three groups (Anorak, 30 Nov): hardware goes with the accounts.
const GROUPS: Array<{ title: string; kinds: AcademyKeyKind[]; color: AcademyKeyKind }> = [
  { title: 'Subscriptions', kinds: ['subscription'], color: 'subscription' },
  { title: 'API keys', kinds: ['api'], color: 'api' },
  { title: 'Accounts', kinds: ['account', 'hardware'], color: 'account' },
]
const HAVE = '#34d399'
const PARCHMENT_HAVE = '#065f46'
const PARCHMENT_KEY_COLOR: Record<AcademyKeyKind, string> = {
  subscription: '#7c2d12',
  api: '#1e3a8a',
  account: '#5b21b6',
  hardware: '#5b21b6',
}
// Three tabs (the owner, 30 Nov: "I don't know the difference between missing and unknown"): what you hold, and
// what to get; a key no script can see is "to get", marked "not checked".
type Filter = 'all' | 'mine' | 'get'
const FILTER_WORD: Record<Filter, string> = { all: 'All', mine: 'Mine', get: 'To get' }

/** Keys that actually have a site PNG in public/ui/keys (excludes pexels, openai-realtime, gpu so no 404s fire, and registrar which draws its own domain sign). */
const SITE_ICONS = new Set([
  'ads', 'agentmail', 'anthropic', 'appledev', 'assemblyai', 'card', 'chatgpt', 'claude', 'comet', 'coverr',
  'cryptowallet', 'deepgram', 'elevenlabs', 'fal', 'gemini', 'giphy', 'github', 'google', 'googleplay', 'grok',
  'groq', 'instagram', 'linkedin', 'mac', 'meshy', 'minimax', 'mistral', 'netlify', 'openai', 'openrouter',
  'paidstock', 'pi', 'pixabay', 'resend', 'speechmatics', 'stability', 'stripe', 'supabase', 'telegram', 'telnyx',
  'tripo', 'twilio', 'vercel', 'vps', 'whatsapp', 'xai',
])

/** Keys with a CC0 brand icon in public/ui/keys-open (Simple Icons, see its NOTICE.md). */
const OPEN_ICONS = new Set(['anthropic', 'claude', 'github', 'google', 'netlify', 'openrouter', 'resend', 'stripe', 'supabase', 'vercel', 'xai', 'gemini', 'grok', 'elevenlabs', 'deepgram', 'mistral', 'giphy', 'telegram', 'whatsapp', 'googleplay', 'appledev', 'pixabay', 'card', 'instagram', 'ads', 'comet', 'vps', 'pi', 'mac'])

export type KeyLogoStage = 'domain' | 'site' | 'open' | 'initials'

/** Initial icon stage for a key id: never asks the browser for a missing PNG. */
export function initialKeyLogoStage(id: string): KeyLogoStage {
  if (id === 'registrar') return 'domain'
  if (SITE_ICONS.has(id)) return 'site'
  if (OPEN_ICONS.has(id)) return 'open'
  return 'initials'
}

/** Simple globe sign for "A domain" (instead of Vercel's triangle). */
function DomainSign({ size, color }: { size: number; color: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9.5" />
      <ellipse cx="12" cy="12" rx="4.2" ry="9.5" />
      <path d="M2.8 12h18.4M4.3 7.5h15.4M4.3 16.5h15.4" />
    </svg>
  )
}

/**
 * The provider's logo: "A domain" draws its own globe sign; the owner's own copy has the sites' icons
 * (public/ui/keys, never shipped); the package has the CC0 Simple Icons set (public/ui/keys-open), drawn
 * in one plain colour; otherwise the key's initials with no missing-file request.
 */
function Logo({ item, size = 40 }: { item: KeychainKeyView; size?: number }) {
  const [stage, setStage] = useState<KeyLogoStage>(() => initialKeyLogoStage(item.id))
  const color = ACADEMY_KEY_COLOR[item.kind]
  const held = item.state === 'have'
  const frame: CSSProperties = {
    width: size,
    height: size,
    borderRadius: size * 0.24,
    background: '#0b0f19',
    border: `2px solid ${held ? color : `${color}55`}`,
    boxShadow: held ? `0 0 14px ${color}88` : 'none',
    filter: held ? 'none' : 'grayscale(0.55) brightness(0.85)',
  }
  const inner = size * 0.62
  const openUrl = `/ui/keys-open/${item.id}.svg`
  return (
    <span data-key-logo={item.id} data-logo-stage={stage} className="flex shrink-0 items-center justify-center overflow-hidden" style={frame}>
      {stage === 'domain' && <DomainSign size={inner} color="#e5e7eb" />}
      {stage === 'site' && <img src={`/ui/keys/${item.id}.png`} alt="" width={inner} height={inner} draggable={false} onError={() => setStage(OPEN_ICONS.has(item.id) ? 'open' : 'initials')} style={{ width: inner, height: inner, objectFit: 'contain' }} />}
      {/* One plain colour, the shape unchanged: the icon is a mask over a flat fill. */}
      {stage === 'open' && <span aria-hidden style={{ width: inner, height: inner, background: '#e5e7eb', WebkitMaskImage: `url(${openUrl})`, maskImage: `url(${openUrl})`, WebkitMaskSize: 'contain', maskSize: 'contain', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat', WebkitMaskPosition: 'center', maskPosition: 'center' }} />}
      {stage === 'initials' && <span className="font-black" style={{ color, fontSize: size * 0.36 }}>{(item.short || item.name).slice(0, 2).toUpperCase()}</span>}
    </span>
  )
}

function KeyCard({ item, focused = false }: { item: KeychainKeyView; focused?: boolean }) {
  // Shown because something needed it: its field is open at once, if it is a key you paste.
  const localHeld = workshopKeys.useFlags()
  const [adding, setAdding] = useState(focused && item.state !== 'have' && item.envNames.length > 0)
  const [why, setWhy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(item.envNames[0] || '')
  const input = useRef<HTMLInputElement>(null)
  const kitStyle = useKitStyle()
  const color = ACADEMY_KEY_COLOR[item.kind]
  const held = item.state === 'have'
  const reported = item.kind === 'api' && localHeld.has(item.id)
  const blocked = !held ? item.skills.filter(skill => !skill.open) : []
  const others = item.skills.filter(skill => !blocked.includes(skill))
  const details = Boolean(item.note || item.found.length || item.spells.length || item.skills.length)

  const save = async () => {
    const field = input.current
    if (!field) return
    const value = field.value
    // Emptied before anything is awaited: it lives in the field and in this one call, nowhere else.
    field.value = ''
    if (!value.trim()) return
    setBusy(true)
    const result = await changeKeychain({ key: item.id, action: 'store', value, name })
    setBusy(false)
    if (!result.ok) {
      showNotice(`Keychain: ${result.error}`, 'error')
      return
    }
    setAdding(false)
    showNotice(result.restart
      ? `${item.name} saved to this Oasis's ${result.file || '.env'}. Restart the Oasis (Settings) for the spells to see it.`
      : `${item.name} saved to this Oasis's ${result.file || '.env'}; the Oasis reads it again in a few seconds.`, 'info')
    if (result.warning) showNotice(result.warning, 'warn')
  }
  const mark = async (action: 'have' | 'unmark') => {
    setBusy(true)
    const result = await changeKeychain({ key: item.id, action })
    setBusy(false)
    if (!result.ok) showNotice(`Keychain: ${result.error}`, 'error')
  }

  return (
    <KitCard
      data-keychain-row={item.id}
      data-state={item.state}
      data-focused={focused ? '1' : undefined}
      className="transition-shadow"
      style={focused ? { boxShadow: `0 0 0 2px ${color}, 0 0 22px ${color}88` } : undefined}
    >
      {/* The kit's card is a block: the card's layout lives in here. */}
      <div className="flex items-start gap-3">
        <Logo item={item} />
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-bold leading-tight">{item.name}</div>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[11.5px]">
            {held || reported
              ? <span data-key-state="have" className="font-bold" style={{ color: kitStyle === 'parchment' ? PARCHMENT_HAVE : HAVE }}>✓ Have</span>
              : item.state === 'unknown'
                ? <span data-key-state="not-checked" className="opacity-70" title="No script can see this one on your machine: press I have it if you do">To get · not checked</span>
                : <span data-key-state="to-get" className="opacity-70">To get</span>}
            {item.cost && <span className="opacity-70">{item.cost}</span>}
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {item.envNames.length > 0 && !adding && <KitButton variant={held ? 'plain' : 'primary'} data-keychain-add disabled={busy} onClick={() => setAdding(true)}>{held ? 'replace' : 'add key'}</KitButton>}
        <label className="flex cursor-pointer items-center gap-1.5 text-[12px]" title={held && !item.marked ? 'Already detected on this computer' : item.kind === 'api' ? 'An access checklist only; Add key still configures the app' : 'Mark this account as held'}>
          <input data-keychain-have type="checkbox" checked={held || localHeld.has(item.id)} disabled={busy || (held && !item.marked)} onChange={event => {
            if (item.kind === 'api') workshopKeys.set(item.id, event.target.checked)
            else void mark(event.target.checked ? 'have' : 'unmark')
          }} />Have it
        </label>
        {item.link && <a href={item.link} target="_blank" rel="noreferrer" className="text-[12px] font-bold underline underline-offset-2">get it ↗</a>}
        {details && <button type="button" data-keychain-why className="ml-auto text-[11px] underline underline-offset-2 opacity-60 hover:opacity-100" onClick={() => setWhy(open => !open)}>{why ? 'less' : 'why'}</button>}
      </div>

      {why && (
        <div className="mt-2 flex flex-col gap-1 text-[11.5px] leading-snug">
          {item.found.map((found, index) => (
            <div key={index} title={found.file}>
              <span className="mr-1 font-bold" style={{ color: kitStyle === 'parchment' ? PARCHMENT_HAVE : HAVE }}>✓ found:</span>
              {found.source === 'env-file' ? <><span className="font-mono font-bold">{found.name}</span><span className="opacity-70"> in {found.file}</span></> : found.label}
            </div>
          ))}
          {item.spells.length > 0 && <div className="opacity-85"><span className="mr-1 opacity-70">{held ? 'spells it opens:' : 'spells waiting for it:'}</span>{item.spells.join(', ')}</div>}
          {blocked.length > 0 && <div className="font-bold"><span className="mr-1" style={{ color: kitStyle === 'parchment' ? '#9f1239' : '#fb7185' }}>blocks:</span>{blocked.map(skill => skill.name).join(', ')}</div>}
          {others.length > 0 && <div className="opacity-85"><span className="mr-1 opacity-70">{held ? 'opens:' : 'also for:'}</span>{others.map(skill => skill.name).join(', ')}</div>}
          {item.note && <div className="opacity-65">{item.note}</div>}
        </div>
      )}

      {adding && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {item.envNames.length > 1 && (
            <span data-kit-style={kitStyle} className="kit-field"><select value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation() }} className="font-mono text-[11px]">
              {item.envNames.map(option => <option key={option} value={option}>{option}</option>)}
            </select></span>
          )}
          {item.envNames.length === 1 && <span className="font-mono text-[11px] opacity-70">{item.envNames[0]}=</span>}
          {/* A text field drawn as dots, not a password field: a password field outside a form that
              disappears after a request is what browsers take for a login, and they offer to save it. */}
          <span data-kit-style={kitStyle} className="kit-field min-w-[180px] flex-1"><input
            ref={input}
            type="text"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            autoFocus
            spellCheck={false}
            data-lpignore="true"
            data-1p-ignore="true"
            data-form-type="other"
            // No voice-typing mic on a key (VoiceTypeMic offers one on every text field).
            data-voice-mic="off"
            placeholder="paste the key"
            disabled={busy}
            style={{ WebkitTextSecurity: 'disc' } as CSSProperties}
            onKeyDown={event => {
              if (event.key === 'Escape') { if (input.current) input.current.value = ''; setAdding(false); return }
              event.stopPropagation()
              if (event.key === 'Enter') void save()
            }}
            className="font-mono text-[12px]"
          /></span>
          <KitButton variant="primary" disabled={busy} onClick={() => { void save() }}>save</KitButton>
          <KitButton disabled={busy} onClick={() => { if (input.current) input.current.value = ''; setAdding(false) }}>cancel</KitButton>
          <div className="basis-full text-[10.5px] opacity-60">Saved on this computer only, never shown again, never sent to an agent.</div>
        </div>
      )}
    </KitCard>
  )
}

/** The keychain, filling the box it is put in (the Character menu's Keys tab). `focusKey`: a key to show. */
function LocalKeychainPanel({ focusKey, focusNonce }: { focusKey: string | null; focusNonce: number }) {
  const localHeld = workshopKeys.useFlags()
  const { keys, sources, loading, error, scannedAt } = useSyncExternalStore(subscribeKeychain, getKeychainState, getKeychainState)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [lit, setLit] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const kitStyle = useKitStyle()
  const held = keys.filter(key => key.state === 'have' || localHeld.has(key.id)).length
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase()
    const inTab = (key: KeychainKeyView) => filter === 'all' || (filter === 'mine' ? key.state === 'have' || localHeld.has(key.id) : key.state !== 'have' && !localHeld.has(key.id))
    return keys.filter(key => inTab(key) && (!words || `${key.name} ${key.short} ${key.id} ${key.kind}`.toLowerCase().includes(words)))
  }, [keys, filter, query, localHeld])
  const counts: Record<Filter, number> = { all: keys.length, mine: held, get: keys.length - held }
  const [looked, setLooked] = useState(false)

  // "Needs a key" somewhere: show that key, lit, with its field open if it is one you paste.
  useEffect(() => {
    if (!focusKey) return
    setFilter('all')
    setQuery('')
    setLit(focusKey)
    const timer = window.setTimeout(() => setLit(current => (current === focusKey ? null : current)), 4000)
    return () => window.clearTimeout(timer)
  }, [focusKey, focusNonce])
  useEffect(() => {
    if (!lit || !keys.length) return
    const row = list.current?.querySelector(`[data-keychain-row="${CSS.escape(lit)}"]`)
    row?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [lit, keys.length])

  return (
    <div data-ui-panel="village-academy-keychain" className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="mr-1 text-[12px] opacity-75">{keys.length ? `${held} of ${keys.length} keys held` : loading ? 'Looking…' : 'No keys yet'}{scannedAt ? <span className="opacity-60"> · looked {new Date(scannedAt).toLocaleTimeString()}</span> : null}</div>
        <div className="min-w-[260px]" data-keychain-filters>
          <KitTabs tabs={(['all', 'mine', 'get'] as Filter[]).map(choice => ({ id: choice, label: `${FILTER_WORD[choice]} ${counts[choice]}` }))} active={filter} onChange={setFilter} />
        </div>
        <span data-kit-style={kitStyle} className="kit-field min-w-[140px] flex-1"><input
          value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation() }}
          placeholder="find a key"
          data-voice-mic="off"
          className="text-[12px]"
        /></span>
        <KitButton data-keychain-rescan onClick={() => { void refreshKeychain(true) }} title="Look again on this machine">look again</KitButton>
      </div>

      <div ref={list} className="min-h-0 flex-1 overflow-y-auto pr-1">
        {error && <KitCard className="mb-2 text-[12px] font-bold">{error}</KitCard>}
        {GROUPS.map(group => {
          const rows = shown.filter(key => group.kinds.includes(key.kind))
          if (!rows.length) return null
          return (
            <section key={group.title} className="mb-4">
              <div className="mb-1.5 text-[12px] font-black uppercase tracking-[0.2em]" style={{ color: kitStyle === 'parchment' ? PARCHMENT_KEY_COLOR[group.color] : ACADEMY_KEY_COLOR[group.color] }}>{group.title}</div>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{rows.map(item => <KeyCard key={`${item.id}:${lit === item.id ? focusNonce : 0}`} item={item} focused={lit === item.id} />)}</div>
            </section>
          )
        })}
        {!shown.length && !loading && <div className="py-8 text-center text-[12px] opacity-60">{keys.length ? 'No key matches.' : 'Nothing to show.'}</div>}
      </div>

      <div className="shrink-0 pt-2 text-[10.5px] leading-snug opacity-60">
        Have it notes your access. Add key configures an API on this computer; your access checkmarks stay in this browser.{' '}
        {sources && <button type="button" className="underline underline-offset-2" onClick={() => setLooked(open => !open)}>{looked ? 'less' : 'where it looked'}</button>}
        {looked && sources && <div className="mt-1">{`${sources.envFiles} .env file${sources.envFiles === 1 ? '' : 's'} (this Oasis and ${Math.max(0, sources.folders - 1)} agent folder${sources.folders === 2 ? '' : 's'}) · Claude CLI: ${sources.claudeLogin} · Codex CLI: ${sources.codexLogin} · GitHub CLI: ${sources.ghLogin} · ${sources.plugins} Claude plugin${sources.plugins === 1 ? '' : 's'}`}</div>}
      </div>
    </div>
  )
}

/** Hosted visitors get only the browser-local checklist; local secret entry never mounts there. */
export function KeychainPanel(props: { focusKey: string | null; focusNonce: number }) {
  const hosted = useIsHostedOasis()
  return hosted ? <HostedKeychainPanel /> : <LocalKeychainPanel {...props} />
}
