'use client'

// ░▒▓ FOLDER BROWSER — "change" for a new agent's working folder ▓▒░
// Walks the folders of the machine the agents run on (GET /api/local/dirs), from any device: a desktop
// browser, an iPad or a phone. Paste a path into the field, tap a folder to open it, tap the path to jump back up,
// "Use this folder" to pick. A new folder, or a pasted one that is not there yet, is made when the agent is summoned.
// Recent folders (from your sessions) are one tap away at the top level.

import { useCallback, useEffect, useRef, useState } from 'react'

import { KitButton, KitChip, KitDialog, KitTextField, KitToggle } from '@/components/ui-kit'
import { useUILayer } from '@/lib/input-manager'
import type { DirListing } from '@/lib/local-dirs'
import { folderInside, folderNameProblem, isWholePath, pastedPath, pathCrumbs } from '@/lib/path-crumbs'

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
/** Lines and quiet plates in the menu's own ink, so every theme draws them (SessionPicker's rows do the same). */
const ink = (percent: number) => `color-mix(in srgb, currentColor ${percent}%, transparent)`
const ROW = 'flex min-h-[40px] min-w-0 items-center gap-2 rounded px-2 text-left text-[14px] font-semibold hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)]'
/** The list scrolls by itself; on a phone held sideways there is no room for that, and the whole window scrolls instead. */
const LIST = 'min-h-[180px] max-h-[min(400px,48vh)] flex-1 overflow-y-auto rounded [scrollbar-width:thin] [@media(max-height:500px)]:max-h-none [@media(max-height:500px)]:flex-none [@media(max-height:500px)]:overflow-visible'
const HEAD = 'kit-label px-2 pt-2'

export function FolderBrowser({ initialPath, recent, onPick, onClose }: {
  initialPath: string
  /** Folders your sessions ran in, newest first. */
  recent: string[]
  /** isNew: nothing is there yet; it is made when the agent is summoned. */
  onPick: (path: string, isNew?: boolean) => void
  onClose: () => void
}) {
  useUILayer('folder-browser', true)
  const [listing, setListing] = useState<DirListing | null>(null)
  const [loading, setLoading] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const [error, setError] = useState('')
  const [typed, setTypedState] = useState(initialPath)
  const typedRef = useRef(initialPath)
  const setTyped = (text: string) => { typedRef.current = text; setTypedState(text) }
  /** The name of a folder being made, or null. */
  const [newName, setNewName] = useState<string | null>(null)
  const askedRef = useRef(0)
  // A finger taps folders: no keyboard over them until the field is touched.
  const [byTouch] = useState(() => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches)

  /** Shows a folder; what came back, or null when there was no answer (or a newer question overtook it). */
  const open = useCallback(async (dir: string, hidden: boolean): Promise<DirListing | null> => {
    const asked = ++askedRef.current
    const before = typedRef.current
    setLoading(true)
    setError('')
    setNewName(null)
    try {
      const response = await fetch(`${BASE}/api/local/dirs?path=${encodeURIComponent(dir)}${hidden ? '&hidden=1' : ''}`)
      const data = await response.json().catch(() => null) as DirListing | { error?: string } | null
      if (asked !== askedRef.current) return null
      if (!response.ok || !data || !('entries' in data)) {
        setError((data && 'error' in data && data.error) || `Could not list folders (HTTP ${response.status}).`)
        return null
      }
      setListing(data)
      // Words typed while it was on its way stay.
      if (typedRef.current === before) setTyped(data.path)
      if (data.error && !data.missing) setError(data.error)
      return data
    } catch {
      if (asked === askedRef.current) setError('Could not reach the Oasis server.')
      return null
    } finally {
      if (asked === askedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => { void open(initialPath, false) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const here = listing?.path || ''
  const crumbs = pathCrumbs(here)
  const atTop = !here
  const missing = Boolean(listing?.missing)
  const go = (dir: string) => void open(dir, showHidden)
  /** The field says another folder than the one shown: it has not been opened yet. */
  const wanted = pastedPath(typed)
  const ahead = wanted !== here
  const whole = (dir: string) => {
    if (!dir || isWholePath(dir)) return true
    setError('Give the whole path, from the drive (C:\\…) or from /.')
    return false
  }
  const openTyped = () => { if (whole(wanted)) go(wanted) }
  /** "Use this folder" means what the field says, also when it was pasted and not opened first. */
  const use = async () => {
    if (!ahead) { if (here) onPick(here, missing); return }
    if (!whole(wanted)) return
    const data = await open(wanted, showHidden)
    // Not there yet: the window says so, and the button now offers to make it. One more press, never a typo's folder.
    if (data?.path && !data.error) onPick(data.path)
  }
  const makeNew = () => {
    const problem = folderNameProblem(newName || '')
    if (problem) setError(problem)
    else onPick(folderInside(here, newName || ''), true)
  }

  return (
    <KitDialog
      open
      wide
      title="Working folder"
      onClose={onClose}
      actions={
        <>
          <KitToggle checked={showHidden} onChange={next => { setShowHidden(next); void open(here, next) }} label={<span className="text-[12px] opacity-80">Hidden folders{listing?.hidden ? ` (${listing.hidden})` : ''}</span>} data-folder-hidden="" />
          <span className="ml-auto" />
          <KitButton onClick={onClose}>Cancel</KitButton>
          <KitButton variant="primary" data-folder-use disabled={loading || !wanted || (!ahead && Boolean(listing?.error) && !missing)} onClick={() => void use()} title={wanted}>
            {missing && !ahead ? 'Make and use' : 'Use this folder'}
          </KitButton>
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-2" data-folder-browser onWheel={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}>
        <form className="flex shrink-0 items-end gap-2" onSubmit={event => { event.preventDefault(); openTyped() }}>
          <div className="min-w-0 flex-1">
            <KitTextField label="Folder on this machine" {...(byTouch ? {} : { 'data-kit-autofocus': '' })} data-folder-path="" value={typed} onChange={event => { setTyped(event.target.value); setError('') }} onFocus={event => event.target.select()} placeholder="Paste or type a path" spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" />
          </div>
          <KitButton type="submit" disabled={!ahead || loading}>Open</KitButton>
        </form>

        {/* where you are: tap a piece to go back up */}
        <div className="flex shrink-0 flex-wrap items-center gap-1 text-[12px]" data-folder-crumbs>
          <KitChip pressed={atTop} onClick={() => go('')}>Drives</KitChip>
          {crumbs.map((crumb, index) => (
            <span key={crumb.path} className="flex min-w-0 items-center gap-1">
              <span className="opacity-40" aria-hidden>›</span>
              <KitChip pressed={index === crumbs.length - 1} onClick={() => go(crumb.path)} className="max-w-[180px]"><span className="truncate">{crumb.label}</span></KitChip>
            </span>
          ))}
          <span className="ml-auto" />
          {!atTop && !listing?.error && <KitChip pressed={newName !== null} onClick={() => { setError(''); setNewName(newName === null ? '' : null) }} data-folder-new>＋ New folder</KitChip>}
        </div>

        {newName !== null && (
          <form className="flex shrink-0 items-end gap-2" onSubmit={event => { event.preventDefault(); makeNew() }}>
            <div className="min-w-0 flex-1">
              <KitTextField label="Name of the new folder" data-folder-new-name="" autoFocus value={newName} onChange={event => { setNewName(event.target.value); setError('') }} spellCheck={false} autoComplete="off" hint="It is made when you summon the agent." />
            </div>
            <KitButton type="submit" disabled={!newName.trim()} className="mb-[17px]">Use it</KitButton>
          </form>
        )}

        {error && <div role="alert" className="shrink-0 rounded px-2.5 py-2 text-[12.5px]" style={{ border: `1px solid ${ink(35)}`, background: ink(8) }}>{error}</div>}

        <div className={LIST} style={{ border: `1px solid ${ink(14)}` }} aria-busy={loading}>
          {atTop && recent.length > 0 && (
            <>
              <div className={HEAD}>Recent</div>
              {recent.slice(0, 6).map(dir => <FolderRow key={`r-${dir}`} label={dir} git={false} onOpen={() => go(dir)} onPick={() => onPick(dir)} />)}
              <div className={HEAD}>Drives</div>
            </>
          )}
          {listing?.parent !== null && listing?.parent !== undefined && !atTop && (
            <button type="button" onClick={() => go(listing.parent || '')} className={`${ROW} w-full`} aria-label="Up one folder">
              <span className="w-5 text-center opacity-60" aria-hidden>↰</span> ..
            </button>
          )}
          {listing?.entries.map(entry => (
            <FolderRow key={entry.path} label={entry.name} git={entry.git} onOpen={() => go(entry.path)} onPick={atTop ? undefined : () => onPick(entry.path)} />
          ))}
          {missing && <div className="px-3 py-6 text-center text-[12.5px] opacity-75" data-folder-missing>This folder does not exist yet. Use it, and it is made when you summon the agent.</div>}
          {listing && !listing.entries.length && !listing.error && <div className="px-3 py-6 text-center text-[12.5px] opacity-60">No folders in here.</div>}
          {listing?.truncated && <div className="px-3 py-2 text-[11.5px] opacity-60">Showing the first 1500 folders.</div>}
        </div>
      </div>
    </KitDialog>
  )
}

function FolderRow({ label, git, onOpen, onPick }: { label: string; git: boolean; onOpen: () => void; onPick?: () => void }) {
  return (
    <div className="flex items-center gap-1 pr-1.5" data-folder-row>
      <button type="button" onClick={onOpen} className={`${ROW} flex-1`}>
        <span className="w-5 shrink-0 text-center opacity-60" aria-hidden>▸</span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {git && <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold opacity-75" style={{ border: `1px solid ${ink(30)}` }} title="A git project">git</span>}
      </button>
      {onPick && <KitChip onClick={onPick} title={`Use ${label}`}>use</KitChip>}
    </div>
  )
}
