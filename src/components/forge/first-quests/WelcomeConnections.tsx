'use client'

// The connection welcome on a fresh local install, while the first world loads. Skip, or finishing
// the keys step, hands off to the existing build / shoot / random welcome. Discovery does not send a prompt.

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSyncExternalStore } from 'react'
import { KitButton, KitPanel } from '@/components/ui-kit'
import { openKeychain } from '@/components/village/keychain-store'
import { kindStates, useEngineRuntimes } from '@/components/village/summon-runtimes'
import type { RuntimeReport } from '@/lib/village/runtime-check'
import { getFirstQuests, subscribeFirstQuests, welcomeConnectionsApply } from '@/lib/first-quests/state'
import { useOasisStore } from '@/store/oasisStore'
import {
  CONNECTION_XP,
  connectionTiles,
  keysStepNote,
  LEAD_KEYS,
  MORE_KEYS,
  nextAction,
  type HarnessId,
  type VerifyOutcome,
} from '@/lib/welcome/connections'
import { canSendReply } from '@/lib/welcome/reply-plan'
import { connectionsHandedOff, handOffConnections, subscribeConnections } from '@/lib/welcome/connections-store'

function Quiet({ onClick, children, ...data }: { onClick: () => void; children: ReactNode; [attr: `data-${string}`]: string | undefined }) {
  return (
    <KitButton
      type="button"
      tabIndex={-1}
      onMouseDown={event => event.preventDefault()}
      onClick={event => { event.stopPropagation(); onClick(); (event.currentTarget as HTMLButtonElement).blur() }}
      {...data}
    >
      {children}
    </KitButton>
  )
}

export function WelcomeConnections() {
  const quests = useSyncExternalStore(subscribeFirstQuests, getFirstQuests, getFirstQuests)
  const handed = useSyncExternalStore(subscribeConnections, connectionsHandedOff, () => true)
  const show = quests.welcoming && welcomeConnectionsApply() && !handed
  const connected = useOasisStore(s => s.agentEngine.connection.status === 'open')
  const engine = useEngineRuntimes(show, connected)
  const [page, setPage] = useState<RuntimeReport | null>(null)
  const [picked, setPicked] = useState<HarnessId | null>(null)
  const [step, setStep] = useState<'harness' | 'keys'>('harness')
  const [more, setMore] = useState(false)
  const [checking, setChecking] = useState(false)
  const [action, setAction] = useState('')
  const canUse = picked !== null && canSendReply(picked) && !checking

  async function onUse() {
    if (!picked || !canSendReply(picked) || checking) return
    setChecking(true)
    setAction('')
    try {
      const response = await fetch('/api/local/welcome-reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: picked }),
      })
      const data = await response.json().catch(() => null) as { sent?: boolean; action?: string; outcome?: VerifyOutcome } | null
      if (!response.ok || !data?.sent || !data.outcome) {
        setAction('That check did not send.')
        return
      }
      setAction(typeof data.action === 'string' ? data.action : nextAction(data.outcome))
    } catch {
      setAction('That check did not send.')
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    if (!show) return
    let live = true
    fetch('/api/local/summon-defaults', { cache: 'no-store' })
      .then(response => (response.ok ? response.json() : null))
      .then((data: { runtimes?: RuntimeReport } | null) => { if (live && data?.runtimes) setPage(data.runtimes) })
      .catch(() => { /* the tiles stay on Checking */ })
    return () => { live = false }
  }, [show])

  const tiles = useMemo(
    () => connectionTiles(kindStates(engine.report, page, engine.refused)),
    [engine.report, engine.refused, page],
  )

  if (!show) return null

  const leave = () => handOffConnections()

  return (
    <div className="pointer-events-none fixed inset-0 z-[calc(var(--z-hud)_+_40)] flex items-center justify-center bg-black/45 p-6" data-welcome-connections={step}>
      <div className="pointer-events-auto w-full max-w-[680px]">
        <KitPanel
          title={step === 'harness' ? 'What AI do you already use?' : 'Which API keys do you have?'}
          headerExtra={<Quiet onClick={leave} data-welcome-connections-skip="">Skip</Quiet>}
        >
          {step === 'harness' ? (
            <div className="flex flex-col gap-3">
              <p className="text-[15px] leading-snug">Subscription choices use the native CLI. You can explore without an agent. Connect one to build with it.</p>
              <div className="grid grid-cols-2 gap-2 max-[700px]:grid-cols-1">
                {tiles.map(tile => (
                  <Quiet
                    key={tile.id}
                    onClick={() => setPicked(tile.id)}
                    data-connection-harness={tile.id}
                    data-connection-presence={tile.presence}
                    data-connection-picked={picked === tile.id ? '1' : '0'}
                  >
                    <span className="block text-left" style={{ opacity: tile.opacity }}>
                      <span className="block text-[14px] font-bold">{tile.label}</span>
                      <span className="block text-[12px] opacity-80">
                        {tile.presence === 'checking' ? 'Checking' : tile.presence === 'installed' ? 'Installed' : tile.step || tile.note}
                      </span>
                    </span>
                  </Quiet>
                ))}
              </div>
              <p className="text-[13px] leading-snug">Claude Code is a useful place to start if you already have a plan. A present CLI and a working connection are separate. This test uses the selected provider. A first verified connection earns {CONNECTION_XP} XP. Checking the same one again earns nothing.</p>
              <div className="flex flex-wrap gap-2">
                <KitButton
                  type="button"
                  variant="primary"
                  disabled={!canUse}
                  data-connection-use=""
                  title={canUse ? 'This test uses the selected provider.' : 'The reply check is the next step. Nothing is sent yet.'}
                  onClick={() => { void onUse() }}
                >
                  {checking ? 'Checking' : 'Use this'}
                </KitButton>
                <Quiet onClick={() => setStep('keys')} data-connection-keys="">API keys</Quiet>
              </div>
              {action ? <p className="text-[13px] leading-snug" data-connection-outcome="">{action}</p> : null}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-[15px] leading-snug">{keysStepNote()}</p>
              <div className="flex flex-wrap gap-2">
                {LEAD_KEYS.map(key => (
                  <Quiet key={key.id} onClick={() => openKeychain(key.id)} data-connection-key={key.id}>{key.label}</Quiet>
                ))}
                <Quiet onClick={() => setMore(value => !value)} data-connection-more="">{more ? 'Less' : 'More'}</Quiet>
              </div>
              {more && (
                <div className="flex flex-wrap gap-2">
                  {MORE_KEYS.map(key => (
                    <Quiet key={key.id} onClick={() => openKeychain(key.id)} data-connection-key={key.id}>{key.label}</Quiet>
                  ))}
                </div>
              )}
              <Quiet onClick={leave} data-connection-continue="">Continue</Quiet>
            </div>
          )}
        </KitPanel>
      </div>
    </div>
  )
}
