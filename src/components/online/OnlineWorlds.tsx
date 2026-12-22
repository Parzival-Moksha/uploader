'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { KitButton, KitCard, KitChip, KitTextField } from '@/components/ui-kit'
import { Roll } from '@/components/ui-kit/Roll'
import { WorldPicture } from '@/components/forge/WorldCard'
import { CardVisibility, GoOnlinePanel } from '@/components/forge/GoOnlinePanel'
import { useOasisStore } from '@/store/oasisStore'
import { isGoogleFormWorldObjects } from '@/lib/spatial-web'
import { COLLAB_PUBLIC_ORIGIN, useCollabSession } from '@/lib/collab/collab-session'
import { ImportLocalWorldMenu, type LocalChoice } from './ImportLocalWorldMenu'
import { OnlineWorldSettings } from './OnlineWorldSettings'
import { cleanText, normalInvite, onlineWorldsFor, roomPassword } from './online-forms'
import { ONLINE_CSS, OfflineNotice, OnlineNotice, ScopeSwitch } from './OnlineScope'
import { useOnlineAction, type OnlineControls, type OnlineUI, type OnlineWorld } from './online-ui'

function Join({ controls, world, close }: { controls: OnlineControls; world?: OnlineWorld; close: () => void }) {
  const [invalid, setInvalid] = useState(false)
  const [badPassword, markPassword] = useState(false)
  return (
    <KitCard>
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
            aria-invalid={badPassword} hint="8 to 128 characters" />
        </div>
        {invalid && <div role="alert">Use the six characters from the host or paste their full Oasis invite link.</div>}
        {badPassword && <div role="alert">Use 8 to 128 characters for the password.</div>}
        <div className="online-actions">
          <KitButton variant="primary" type="submit" disabled={controls.busy}>Join world</KitButton>
          <KitButton onClick={close} disabled={controls.busy}>Cancel</KitButton>
        </div>
      </form>
    </KitCard>
  )
}

type Drawer = 'join' | 'create' | 'import' | null

function Directory({ ui, choices, controls, goLocal }: { ui: OnlineUI; choices: readonly LocalChoice[]; controls: OnlineControls; goLocal: () => void }) {
  // MultiplayerPresenceLayer cannot connect from a form or before a world is open.
  const canJoin = useOasisStore(s => !!(s.viewingWorldId || s.activeWorldId) && !isGoogleFormWorldObjects(s.spatialWebObjects))
  const [tab, select] = useState<'mine' | 'public'>('mine')
  const [drawer, show] = useState<Drawer>(null)
  const [row, expand] = useState<{ id: string; settings: boolean } | null>(null)
  const worlds = onlineWorldsFor(ui.worlds, tab)
  const close = () => { show(null); expand(null) }
  const created = () => { close(); select('mine') }
  function toggle(next: Drawer) { expand(null); show(drawer === next ? null : next) }
  function open(w: OnlineWorld, settings: boolean) {
    show(null)
    if (!settings && (!w.hasPassword || w.owned)) {
      expand(null)
      void controls.send({ type: 'enter', id: w.id })
      return
    }
    expand(row?.id === w.id && row.settings === settings ? null : { id: w.id, settings })
  }

  return (
    <div className="space-y-3" data-online-directory="">
      {canJoin ? <CardVisibility /> : <KitCard role="status">Open a local world other than a form to join a room.</KitCard>}
      <div className="online-actions">
        <KitButton variant="primary" aria-expanded={canJoin && drawer === 'join'} onClick={() => toggle('join')} disabled={!canJoin || controls.busy}>Join by code or link</KitButton>
        {ui.creator && <>
          <KitButton aria-expanded={drawer === 'create'} onClick={() => toggle('create')} disabled={controls.busy}>+ New Online World</KitButton>
          <KitChip pressed={drawer === 'import'} onClick={() => toggle('import')} disabled={controls.busy}>Import local world</KitChip>
        </>}
      </div>
      <Roll open={drawer !== null && (canJoin || drawer !== 'join')}>
        {canJoin && drawer === 'join' && <Join controls={controls} close={close} />}
        {ui.creator && drawer === 'create' && <OnlineWorldSettings controls={controls} close={created} />}
        {ui.creator && drawer === 'import' && <ImportLocalWorldMenu choices={choices} controls={controls} close={created} />}
      </Roll>
      <div className="online-row">
        <div className="online-actions" role="group" aria-label="Online worlds">
          {(['mine', 'public'] as const).map(t => (
            <KitChip key={t} pressed={tab === t} disabled={controls.busy}
              onClick={() => { close(); select(t) }}>{t === 'mine' ? 'Mine' : 'Public'}</KitChip>
          ))}
          <span className="kit-hint">{worlds.length} {worlds.length === 1 ? 'world' : 'worlds'}</span>
        </div>
        <KitChip disabled={controls.busy} onClick={goLocal}>Go Local</KitChip>
      </div>
      {!worlds.length && <KitCard>{tab === 'public' ? 'No public worlds yet.' : ui.creator
        ? 'Create a world or import a private copy from this PC.' : 'Join by code or link, or browse Public worlds.'}</KitCard>}
      <div className="world-grid items-start">
        {worlds.map(w => {
          const editing = row?.id === w.id && row.settings && w.owned
          const joining = canJoin && row?.id === w.id && !row.settings && w.hasPassword && !w.owned
          return (
            <div className="min-w-0 space-y-1" key={w.id} data-online-world={w.id}>
              <KitCard>
                <div className="flex items-center gap-3">
                  <WorldPicture id={w.id} icon={cleanText(w.icon || '🌍', 8)} thumbnailUrl={w.thumbnailUrl} />
                  <div className="min-w-0">
                    <div className="online-heading">{cleanText(w.name, 64)}</div>
                    <div className="kit-hint capitalize">{[w.visibility, w.hasPassword && 'Password', w.pvpEnabled && 'PvP', w.anyoneCanEdit && 'Open build'].filter(Boolean).join(' · ')}</div>
                  </div>
                </div>
                {w.owned && w.guessingLocked && <div role="alert" className="kit-hint">Someone is guessing your password. Password entry is temporarily locked.</div>}
                <div className="online-actions mt-2">
                  <KitChip disabled={!canJoin || controls.busy} onClick={() => open(w, false)} aria-label={'Enter ' + w.name}>Enter</KitChip>
                  {w.owned && <KitChip disabled={controls.busy} pressed={editing} onClick={() => open(w, true)}
                    aria-label={'Settings for ' + w.name}>Settings</KitChip>}
                </div>
              </KitCard>
              {(editing || joining) && (editing ? <OnlineWorldSettings world={w} controls={controls} close={close} />
                : <Join world={w} controls={controls} close={close} />)}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ActiveRoom({ ui, controls, goLocal }: { ui: OnlineUI; controls: OnlineControls; goLocal: () => void }) {
  const [settings, toggle] = useState(false)
  const owned = ui.worlds.find(w => w.id === ui.room?.worldId && w.owned)
  // The host can replace or revoke a code from another window while this directory is open.
  const code = owned && owned.visibility !== 'private' ? ui.room?.code : undefined
  return (
    <div className="space-y-2">
      <div className="online-row">
        <div className="min-w-0">
          <div className="kit-label">Online world</div>
          <div className="kit-panel-title">{cleanText(ui.room?.name || 'Online room', 64)}</div>
          {owned?.guessingLocked && <div role="alert" className="kit-hint">Someone is guessing your password. Password entry is temporarily locked.</div>}
        </div>
        <div className="online-actions">
          {owned && <KitChip pressed={settings} disabled={controls.busy} onClick={() => toggle(!settings)}>Settings</KitChip>}
          <KitButton variant="primary" disabled={controls.busy} onClick={goLocal}>Go Local</KitButton>
        </div>
      </div>
      {owned && settings && <OnlineWorldSettings key={owned.id} world={{ ...owned, code }} controls={controls} close={() => toggle(false)} />}
      <GoOnlinePanel onlineRoom={ui.room && { ...ui.room, code }} />
    </div>
  )
}

interface ScopeProps {
  choices: readonly LocalChoice[]
  online: boolean
  choose: (online: boolean) => void
  children: ReactNode
}

export function WorldMenuContents({ ui, ...props }: ScopeProps & { ui: OnlineUI | null }) {
  const role: string | null = useCollabSession(s => s.role)
  const restoring = useCollabSession(s => 'restoringLocal' in s && s.restoringLocal === true)
  // The client may unmount its provider before the local viewport is restored.
  if (!ui) {
    if (restoring) return <KitCard role="status">Returning to your local world…</KitCard>
    return role === 'online' ? <GoOnlinePanel /> : <>{props.children}</>
  }
  if (role && role !== 'online' && !ui.room && !restoring) return <>{props.children}</>
  return <WorldScopes ui={ui} active={!!(ui.room || role || restoring)} restoring={restoring} {...props} />
}

/** Local controls unmount during the entire online visit, including the return transition. */
function WorldScopes({ ui, choices, online, choose, children, active, restoring }: ScopeProps & {
  ui: OnlineUI
  active: boolean
  restoring: boolean
}) {
  const controls = useOnlineAction(ui)
  const top = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const scroll = top.current?.closest('[data-world-scroll]')
    if (scroll) scroll.scrollTop = 0
  }, [online, active])
  const goLocal = async () => {
    if (await controls.send({ type: 'go-local' }) && top.current) choose(false)
  }
  return (
    <div ref={top}>
      <style>{ONLINE_CSS}</style>
      {!active && <ScopeSwitch worlds ui={ui} online={online} choose={next => { if (!controls.busy) choose(next) }} controls={controls} />}
      {active || online ? <div className="online-area" key={ui.generation + '/' + (ui.room?.worldId || 'lobby')}>
        <OnlineNotice controls={controls} />
        {restoring ? <KitCard role="status">Returning to your local world…</KitCard>
          : active ? <ActiveRoom ui={ui} controls={controls} goLocal={goLocal} /> : ui.connected
          ? <Directory ui={ui} choices={choices} controls={controls} goLocal={goLocal} /> : <OfflineNotice />}
      </div> : children}
    </div>
  )
}
