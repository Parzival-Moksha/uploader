'use client'

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { KitButton, KitCard, KitChip, KitTextField } from '@/components/ui-kit'
import { Roll } from '@/components/ui-kit/Roll'
import { WorldPicture } from '@/components/forge/WorldCard'
import { CardVisibility, GoOnlinePanel } from '@/components/forge/GoOnlinePanel'
import { onlineWorldPreviewKey, worldPreviews } from '@/lib/forge/world-preview'
import { getViewerUserIdClient } from '@/lib/viewer-identity-client'
import { VIEWER_IDENTITY_EVENT } from '@/lib/viewer-identity-bootstrap'
import { useOasisStore } from '@/store/oasisStore'
import { isGoogleFormWorldObjects } from '@/lib/spatial-web'
import { COLLAB_PUBLIC_ORIGIN, useCollabSession } from '@/lib/collab/collab-session'
import { ImportLocalWorldMenu, type LocalChoice } from './ImportLocalWorldMenu'
import { OnlineWorldProgress } from './OnlineWorldProgress'
import { OnlineWorldSettings } from './OnlineWorldSettings'
import { cleanText, normalInvite, onlineWorldsFor, roomPassword } from './online-forms'
import { ONLINE_CSS, OfflineNotice, OnlineNotice, ScopeSwitch } from './OnlineScope'
import { useOnlineAction, type OnlineControls, type OnlineUI, type OnlineWorld } from './online-ui'

function OnlineWorldThumbnail({ id, icon, thumbnailUrl }: { id: string; icon: string; thumbnailUrl?: string | null }) {
  const [viewer, setViewer] = useState(getViewerUserIdClient)
  useEffect(() => {
    const sync = () => setViewer(getViewerUserIdClient())
    window.addEventListener(VIEWER_IDENTITY_EVENT, sync)
    sync()
    return () => window.removeEventListener(VIEWER_IDENTITY_EVENT, sync)
  }, [])
  const key = onlineWorldPreviewKey(viewer, id)
  const capture = useSyncExternalStore(worldPreviews.subscribe, () => worldPreviews.get(key), () => undefined)
  return <WorldPicture id={id} icon={icon} thumbnailUrl={thumbnailUrl} capture={capture} />
}

function Join({ controls, world, close }: { controls: OnlineControls; world?: OnlineWorld; close: () => void }) {
  const [invalid, setInvalid] = useState(false)
  const [badPassword, markPassword] = useState(false)
  return (
    <section className="online-section">
      <form className="space-y-3" autoComplete="off" onSubmit={async event => {
        event.preventDefault()
        if (controls.busy) return
        const input = event.currentTarget.querySelector<HTMLInputElement>('[data-online-invite]')
        const invite = normalInvite(input?.value ?? '', COLLAB_PUBLIC_ORIGIN)
        if (!world && !invite) { setInvalid(true); input?.focus(); return }
        const field = event.currentTarget.querySelector<HTMLInputElement>('input[type=password]')!
        const password = roomPassword(field.value)
        if (password === null) { markPassword(true); field.focus(); return }
        const secret = password ? { password } : {}
        const ok = world ? await controls.send({ type: 'enter', id: world.id, ...secret })
          : await controls.send({ type: 'join', invite: invite!, ...secret })
        if (ok) { field.value = ''; close() }
      }}>
        <div className="online-pair">
          {world ? <strong className="online-heading self-center">{world.name}</strong> :
            <KitTextField label="Join code or invite link" placeholder="6 characters or a link" required
              data-online-invite="" autoComplete="off" spellCheck={false} autoCapitalize="off"
              aria-invalid={invalid} onChange={() => setInvalid(false)} disabled={controls.busy} />}
          <KitTextField label={world ? 'Room password' : 'Room password (optional)'} type="password"
            required={!!world} autoComplete="off" disabled={controls.busy} onChange={() => markPassword(false)}
            aria-invalid={badPassword} />
        </div>
        {invalid && <div role="alert">Use the six characters from the host or paste their full Oasis invite link.</div>}
        {badPassword && <div role="alert">Use at most 128 characters for the password.</div>}
        <div className="online-actions">
          <KitButton variant="primary" type="submit" disabled={controls.busy}>Join world</KitButton>
          <KitButton onClick={close} disabled={controls.busy}>Cancel</KitButton>
        </div>
      </form>
    </section>
  )
}

type Drawer = 'join' | 'create' | 'import' | null

/** The worlds, with the ways to more of them. Alone, or under the panel of the room the player stands in. */
function Directory({ ui, choices, controls, inRoom = false, putOnlineTick = 0, onConsumedPutOnline, onImportOpenChange }: {
  ui: OnlineUI
  choices: readonly LocalChoice[]
  controls: OnlineControls
  inRoom?: boolean
  putOnlineTick?: number
  onConsumedPutOnline?: () => void
  onImportOpenChange?: (open: boolean) => void
}) {
  // MultiplayerPresenceLayer cannot connect from a form or before a world is open.
  const canJoin = useOasisStore(s => !!(s.viewingWorldId || s.activeWorldId) && !isGoogleFormWorldObjects(s.spatialWebObjects))
  const here = useOasisStore(s => s.activeWorldId)
  const isViewMode = useOasisStore(s => s.isViewMode)
  const viewingWorldId = useOasisStore(s => s.viewingWorldId)
  const viewingOtherWorld = Boolean(isViewMode && viewingWorldId && viewingWorldId !== here)
  const [tab, select] = useState<'mine' | 'public'>('mine')
  const [first, choose] = useState('')
  const [drawer, show] = useState<Drawer>(null)
  const [row, expand] = useState<{ id: string; settings: boolean; focusDelete?: number } | null>(null)
  const deleteJump = useRef(0)
  const worlds = onlineWorldsFor(ui.worlds, tab)
  // Inside a room or while viewing another world, "this world" is not the underlying local home (still reachable via explicit Import local world).
  const putHere = !inRoom && !viewingOtherWorld && ui.creator && choices.some(w => w.id === here)
  // Just imported or made: where it is, and that nothing keeps others out yet.
  const fresh = ui.worlds.find(w => w.id === ui.fresh && w.owned && !w.hasPassword)
  const close = () => { show(null); expand(null) }
  const created = () => { close(); select('mine') }
  const importOpen = Boolean(ui.creator && drawer === 'import')
  useEffect(() => {
    onImportOpenChange?.(importOpen)
    return () => { onImportOpenChange?.(false) }
  }, [importOpen, onImportOpenChange])
  // Go Online had one thing to ask first: it is open already, with no second press.
  const { asks } = ui
  useEffect(() => {
    if (!asks) return
    if ('password' in asks) { select('public'); show(null); expand({ id: asks.password, settings: false }) }
    else if (putHere) { expand(null); choose(here!); show('import') }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each press
  }, [asks])
  // "Put this world online" from the local world bar opens this sheet directly with this world preselected.
  useEffect(() => {
    if (!putOnlineTick) return
    if (putHere && here) {
      expand(null)
      choose(here)
      show('import')
    }
    onConsumedPutOnline?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per press
  }, [putOnlineTick, putHere, here])
  function toggle(next: Drawer, localId = '') { choose(localId); expand(null); show(drawer === next ? null : next) }
  function open(w: OnlineWorld, settings: boolean, jumpDelete = false) {
    show(null)
    if (!settings && (!w.hasPassword || w.owned)) {
      expand(null)
      void controls.send({ type: 'enter', id: w.id })
      return
    }
    if (jumpDelete && w.owned) {
      deleteJump.current += 1
      expand({ id: w.id, settings: true, focusDelete: deleteJump.current })
      return
    }
    expand(row?.id === w.id && row.settings === settings ? null : { id: w.id, settings })
  }

  return (
    <div className={inRoom ? 'online-section space-y-3' : 'space-y-3'} data-online-directory={inRoom ? 'room' : ''}>
      <h2 className="online-heading">{inRoom ? 'Your worlds, and others' : 'Where do you want to go?'}</h2>
      <div className="online-actions online-entry">
        <KitButton variant={inRoom || drawer || row || !canJoin ? 'plain' : 'primary'} aria-expanded={canJoin && drawer === 'join'} onClick={() => toggle('join')} disabled={!canJoin || controls.busy}>Join by code or link</KitButton>
        {ui.creator && <>
          <KitButton aria-expanded={drawer === 'create'} onClick={() => toggle('create')} disabled={controls.busy}>+ New Online World</KitButton>
          <KitChip className="online-link" pressed={drawer === 'import'} onClick={() => toggle('import', viewingOtherWorld ? '' : (here ?? ''))} disabled={controls.busy}>Import local world</KitChip>
        </>}
      </div>
      {canJoin ? !inRoom && <CardVisibility /> : <p className="online-description" role="status">Open a local world other than a form to join a room.</p>}
      <Roll open={drawer !== null && drawer !== 'import' && (canJoin || drawer !== 'join')}>
        {canJoin && drawer === 'join' && <Join controls={controls} close={close} />}
        {ui.creator && drawer === 'create' && <OnlineWorldSettings controls={controls} close={created} />}
      </Roll>
      {/* Keep the Put Online sheet outside Roll's overflow-hidden so its action footer sticks cleanly to the bottom. */}
      {importOpen && (
        <ImportLocalWorldMenu
          key={first}
          first={first}
          choices={choices}
          worlds={ui.worlds}
          activeRoomWorldId={ui.room?.worldId}
          voiceRule={ui.voiceRule === true}
          controls={controls}
          close={created}
        />
      )}
      {fresh && !drawer && row?.id !== fresh.id && <div className="online-row" role="status" data-online-fresh="">
        <span className="online-description">“{cleanText(fresh.name, 64)}” is online, in the list under Mine. It has no password yet.</span>
        <KitButton disabled={controls.busy} onClick={() => { select('mine'); open(fresh, true) }}>Set a password</KitButton>
      </div>}
      <div className="online-row online-section">
        <div className="online-actions" role="group" aria-label="Online worlds">
          {(['mine', 'public'] as const).map(t => (
            <KitChip key={t} pressed={tab === t} disabled={controls.busy}
              onClick={() => { close(); select(t) }}>{t === 'mine' ? 'Mine' : 'Public'}</KitChip>
          ))}
          <span className="kit-hint">{worlds.length} {worlds.length === 1 ? 'world' : 'worlds'}</span>
        </div>
      </div>
      {!worlds.length && <p className="online-description">{tab === 'public' ? 'No public worlds yet.' : ui.creator
        ? 'None of your worlds is online yet.' : 'Join by code or link, or look at the public worlds.'}</p>}
      {tab === 'mine' && !worlds.length && <div className="online-actions" data-online-first="">
        <KitButton disabled={controls.busy} onClick={() => { close(); select('public') }}>See public worlds</KitButton>
      </div>}
      <div className="world-grid items-start">
        {worlds.map(w => {
          const here = w.id === ui.room?.worldId
          const editing = row?.id === w.id && row.settings && w.owned
          const joining = canJoin && row?.id === w.id && !row.settings && w.hasPassword && !w.owned
          return (
            <div className="online-listing" key={w.id} data-online-world={w.id}>
              <div className="online-summary">
                {/* The picture is a shortcut for the mouse; "Enter" is the button for everybody. */}
                <div className="contents" onClick={() => { if (canJoin && !controls.busy && !here) open(w, false) }}>
                  <OnlineWorldThumbnail id={w.id} icon={cleanText(w.icon || '🌍', 8)} thumbnailUrl={w.thumbnailUrl} />
                </div>
                <div className="min-w-0">
                  <button type="button" className="online-heading block text-left" disabled={!canJoin || controls.busy || here}
                    onClick={() => open(w, false)}>{cleanText(w.name, 64)}</button>
                  <div className="kit-hint capitalize">{[w.visibility, w.hasPassword && 'Password', w.pvpEnabled && 'PvP', w.anyoneCanEdit && 'Open build'].filter(Boolean).join(' · ')}</div>
                  <div className="online-actions mt-1">
                    {here ? <span className="kit-hint">You are here</span>
                      : <KitChip disabled={!canJoin || controls.busy} onClick={() => open(w, false)} aria-label={'Enter ' + w.name}>Enter</KitChip>}
                    {w.owned && !here && <KitChip className="online-link" disabled={controls.busy} pressed={editing} onClick={() => open(w, true)}
                      aria-label={'Settings for ' + w.name}>Settings</KitChip>}
                    {w.owned && !here && <KitChip className="online-link" disabled={controls.busy} onClick={() => open(w, true, true)}
                      aria-label={'Delete ' + w.name} data-online-card-delete={w.id}>Delete…</KitChip>}
                  </div>
                </div>
              </div>
              {w.owned && w.guessingLocked && <div role="alert" className="online-warning">Someone is guessing your password. Password entry is temporarily locked.</div>}
              {(editing || joining) && (editing ? <OnlineWorldSettings world={w} worlds={ui.worlds} controls={controls} close={close} focusDelete={row?.focusDelete} />
                : <Join world={w} controls={controls} close={close} />)}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function SettingsIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <circle cx="10" cy="10" r="3" />
      <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4" />
    </svg>
  )
}

function GoLocalIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d="M3 9.5L10 3l7 6.5" />
      <path d="M5.5 8.5V17h9V8.5" />
    </svg>
  )
}

/** On the way, before the first snapshot has been applied. */
function GoingThere({ ui, controls, goLocal }: { ui: OnlineUI; controls: OnlineControls; goLocal: () => void }) {
  const dest = cleanText(ui.going || 'the online world', 64)
  const status = /^(going to|opening)\b/i.test(controls.message) ? controls.message : `Opening ${dest}…`
  return (
    <div className="online-header" data-online-going="">
      <OnlineWorldProgress
        title={`Going to ${dest}…`}
        message={status}
        kind="enter"
        action={
          <KitButton data-online-action="go-local" className="online-action-lg online-action-local" disabled={controls.busy} onClick={goLocal}>
            <GoLocalIcon />
            <span>Go Local</span>
          </KitButton>
        }
      />
    </div>
  )
}

function ActiveRoom({ ui, choices, controls, goLocal }: { ui: OnlineUI; choices: readonly LocalChoice[]; controls: OnlineControls; goLocal: () => void }) {
  const [open, show] = useState(false)
  const owned = ui.worlds.find(w => w.id === ui.room?.worldId && w.owned)
  // The host can replace or revoke a code from another window while this directory is open.
  const code = owned && owned.visibility !== 'private' ? ui.room?.code : undefined
  const settings = open && !!owned
  return (
    <div className="space-y-2">
      <div className="online-row online-header">
        <div className="min-w-0">
          <h2 className="kit-panel-title">{cleanText(ui.room?.name || 'Online room', 64)}</h2>
          {owned?.guessingLocked && <div role="alert" className="online-warning">Someone is guessing your password. Password entry is temporarily locked.</div>}
        </div>
        <div className="online-header-actions" data-online-header-actions="">
          {owned && (
            <KitButton
              data-online-action="settings"
              data-pressed={settings ? '' : undefined}
              aria-pressed={settings}
              className="online-action-lg online-action-settings"
              disabled={controls.busy}
              onClick={() => show(!settings)}
            >
              <SettingsIcon />
              <span>Settings</span>
            </KitButton>
          )}
          <KitButton
            data-online-action="go-local"
            className="online-action-lg online-action-local"
            disabled={controls.busy}
            onClick={goLocal}
          >
            <GoLocalIcon />
            <span>Go Local</span>
          </KitButton>
        </div>
      </div>
      <GoOnlinePanel onlineRoom={ui.room && { ...ui.room, code }} settingsOpen={settings} />
      {owned && settings && <OnlineWorldSettings key={owned.id} world={{ ...owned, code }} worlds={ui.worlds} controls={controls} close={() => show(false)} />}
      {ui.connected && <Directory ui={ui} choices={choices} controls={controls} inRoom />}
    </div>
  )
}

export interface PutOnlineAction {
  canPutOnline: boolean
  busy: boolean
  onPutOnline: () => void
}

const PutOnlineContext = createContext<PutOnlineAction | null>(null)

export function usePutThisWorldOnline(): PutOnlineAction | null {
  return useContext(PutOnlineContext)
}

export const powerPointPreview = process.env.NEXT_PUBLIC_OASIS_POWERPOINT_PREVIEW === '1'

export function PreviewOnlineNotice() {
  return <p className="kit-hint !text-sm !opacity-80" data-preview-online-off="">Put online is switched off on this test link.</p>
}

interface ScopeProps {
  choices: readonly LocalChoice[]
  online: boolean
  choose: (online: boolean) => void
  /** When true, Option B's Current-World header renders the single Put this world online button via usePutThisWorldOnline(). */
  putOnlineInHeader?: boolean
  children: ReactNode
}

export function WorldMenuContents({ ui, ...props }: ScopeProps & { ui: OnlineUI | null }) {
  const role: string | null = useCollabSession(s => s.role)
  const onlineWorldIn = useCollabSession(s => s.onlineWorldIn)
  const restoring = useCollabSession(s => 'restoringLocal' in s && s.restoringLocal === true)
  if (powerPointPreview) return <>{!props.putOnlineInHeader && <PreviewOnlineNotice />}{props.children}</>
  // The client may unmount its provider before the local viewport is restored.
  if (!ui) {
    if (restoring) return <KitCard role="status">Returning to your local world…</KitCard>
    return role === 'online' ? <GoOnlinePanel /> : <>{props.children}</>
  }
  if (role && role !== 'online' && !ui.room && !restoring) return <>{props.children}</>
  return <WorldScopes ui={ui} active={!!(ui.room || role || restoring)} onlineWorldIn={onlineWorldIn} restoring={restoring} {...props} />
}

/** Local controls unmount during the entire online visit, including the return transition. */
function WorldScopes({ ui, choices, online, choose, putOnlineInHeader = false, children, active, onlineWorldIn, restoring }: ScopeProps & {
  ui: OnlineUI
  active: boolean
  onlineWorldIn: boolean
  restoring: boolean
}) {
  const controls = useOnlineAction(ui)
  const here = useOasisStore(s => s.activeWorldId)
  const isViewMode = useOasisStore(s => s.isViewMode)
  const viewingWorldId = useOasisStore(s => s.viewingWorldId)
  const viewingOtherWorld = Boolean(isViewMode && viewingWorldId && viewingWorldId !== here)
  const [putOnlineTick, setPutOnlineTick] = useState(0)
  const [importSheetOpen, setImportSheetOpen] = useState(false)
  const top = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const scroll = top.current?.closest('[data-world-scroll]')
    if (scroll) scroll.scrollTop = 0
  }, [online, active])
  // The list loads by itself, once each time it comes on screen, also after it failed while the sign-in stood.
  // Signed in is not "online"; the button above goes there.
  // It is read again each time it is opened: another browser may have saved since.
  const asked = useRef(false)
  const looked = useRef(false)
  const opening = active && (!ui.room || (Boolean(ui.going) && !onlineWorldIn))
  const showsList = active ? !opening && !restoring : online
  useEffect(() => {
    if (!showsList) asked.current = looked.current = false
    else if (!asked.current && (!ui.connected || ui.listed === false) && !controls.busy) {
      asked.current = looked.current = true
      void controls.send({ type: 'go-online' })
    } else if (!looked.current && ui.connected && ui.listed !== false) {
      looked.current = true
      void ui.lookAgain?.()
    }
  })
  const canPutOnline = !active && !viewingOtherWorld && (!ui.connected || ui.creator) && choices.some(w => w.id === here)
  const hidePutOnline = online && (importSheetOpen || putOnlineTick > 0)
  const onPutOnline = () => {
    if (controls.busy || !canPutOnline) return
    setPutOnlineTick(n => n + 1)
    choose(true)
  }
  const goLocal = async () => {
    if (await controls.send({ type: 'go-local' }) && top.current) choose(false)
  }
  const headerPutAction: PutOnlineAction = {
    canPutOnline: canPutOnline && !hidePutOnline,
    busy: controls.busy,
    onPutOnline,
  }
  return (
    <div ref={top}>
      <style>{ONLINE_CSS}</style>
      {!active && (
        <ScopeSwitch
          worlds
          ui={ui}
          online={online}
          choose={next => {
            if (controls.busy) return
            if (!next) {
              setPutOnlineTick(0)
              setImportSheetOpen(false)
            }
            choose(next)
          }}
          controls={controls}
          canPutOnline={putOnlineInHeader ? false : canPutOnline}
          hideActions={hidePutOnline}
          onPutOnline={onPutOnline}
        />
      )}
      {active || online ? <div className="online-area" key={ui.generation + '/' + (ui.room && !opening ? ui.room.worldId : 'lobby')}>
        <OnlineNotice controls={controls} />
        {restoring ? <KitCard role="status">Returning to your local world…</KitCard>
          : opening ? <GoingThere ui={ui} controls={controls} goLocal={goLocal} />
          : active ? <ActiveRoom ui={ui} choices={choices} controls={controls} goLocal={goLocal} /> : ui.connected
          ? (
            <Directory
              ui={ui}
              choices={choices}
              controls={controls}
              putOnlineTick={putOnlineTick}
              onConsumedPutOnline={() => setPutOnlineTick(0)}
              onImportOpenChange={setImportSheetOpen}
            />
          ) : <OfflineNotice />}
      </div> : (
        <PutOnlineContext.Provider value={headerPutAction}>
          {children}
        </PutOnlineContext.Provider>
      )}
    </div>
  )
}
