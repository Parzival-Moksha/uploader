'use client'

// The connection welcome on a fresh local install, while the first world loads. Skip, or finishing
// the keys step, hands off to the existing build / shoot / random welcome. Discovery does not send a prompt.

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSyncExternalStore } from 'react'
import { KitButton, KitCard, KitChip, KitCopyLine, KitPanel } from '@/components/ui-kit'
import { openKeychain } from '@/components/village/keychain-store'
import { kindStates, useEngineRuntimes } from '@/components/village/summon-runtimes'
import type { DesktopAppReport } from '@/lib/village/cli-install-spec'
import type { RuntimeReport } from '@/lib/village/runtime-check'
import { askSummonDefaults } from '@/lib/village/ask-summon-defaults'
import { isHandheld, signInGuide, type KnownSystem } from '@/lib/village/install-guides'
import { getFirstQuests, subscribeFirstQuests, welcomeConnectionsApply } from '@/lib/first-quests/state'
import { useOasisStore } from '@/store/oasisStore'
import {
  anyConnected,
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
  const show = (quests.welcoming || (quests.active && quests.choice === 'steps')) && welcomeConnectionsApply() && !handed
  const connected = useOasisStore(s => s.agentEngine.connection.status === 'open')
  const engine = useEngineRuntimes(show, connected)
  const [page, setPage] = useState<{ runtimes?: RuntimeReport; desktopApps?: DesktopAppReport; system: KnownSystem } | null>(null)
  const [step, setStep] = useState<'harness' | 'keys'>('harness')
  const [more, setMore] = useState(false)
  const [checking, setChecking] = useState(false)
  const [action, setAction] = useState('')
  const [needsSignIn, setNeedsSignIn] = useState(false)

  /** One word from the program, on the person's own plan. Only this press sends anything. */
  async function onTest(id: HarnessId) {
    if (!canSendReply(id) || checking) return
    setChecking(true)
    setAction('')
    setNeedsSignIn(false)
    try {
      const response = await fetch('/api/local/welcome-reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      const data = await response.json().catch(() => null) as { sent?: boolean; action?: string; outcome?: VerifyOutcome } | null
      if (!response.ok || !data?.sent || !data.outcome) {
        setAction('The test did not start. Try it again.')
        return
      }
      setAction(typeof data.action === 'string' ? data.action : nextAction(data.outcome))
      setNeedsSignIn(data.outcome === 'needs-sign-in')
    } catch {
      setAction('The test did not start. Try it again.')
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    if (!show) return
    return askSummonDefaults<{ runtimes: RuntimeReport; desktopApps?: DesktopAppReport; platform?: string }>((data, system) => setPage({ runtimes: data?.runtimes, desktopApps: data?.desktopApps, system }))
  }, [show])

  const system = page?.system ?? null
  const nobodyAnswers = Boolean(page && !page.runtimes && !connected && !engine.report)
  const tiles = useMemo(
    () => connectionTiles(kindStates(engine.report, page?.runtimes, engine.refused, system, isHandheld(), page?.desktopApps), nobodyAnswers),
    [engine.report, engine.refused, page, system, nobodyAnswers],
  )

  if (!show) return null

  const leave = () => handOffConnections()
  const ready = anyConnected(tiles)

  return (
    <div className="pointer-events-none fixed inset-0 z-[var(--z-panel)] flex items-center justify-center bg-black/45 p-3 max-[700px]:p-1.5" data-welcome-connections={step}>
      <div className={`pointer-events-auto flex max-h-full w-full ${step === 'harness' ? 'max-w-[860px]' : 'max-w-[620px]'}`}>
        <KitPanel
          className="w-full"
          title={step === 'harness' ? 'What AI do you already use?' : 'Which API keys do you have?'}
          headerExtra={<Quiet onClick={leave} data-welcome-connections-skip="">{ready ? 'Continue' : 'Skip'}</Quiet>}
        >
          {step === 'harness' ? (
            <div className="flex flex-col gap-2">
              <p className="text-[16px] leading-snug">{ready
                ? 'You have one ready: press Continue. You can add another here, or later under Agents.'
                : 'Agents in the Oasis run on an AI plan you already have. Set up the one you use, or press Skip and look around first: you can do this later under Agents.'}</p>
              <div className="grid grid-cols-2 gap-2.5 max-[700px]:grid-cols-1">
                {tiles.map(tile => (
                  <KitCard key={tile.id} className="!flex min-w-0 flex-col gap-1.5" data-connection-harness={tile.id} data-connection-presence={tile.presence} data-desktop-app={tile.desktopApp ? 'found' : undefined}>
                    <div className="flex min-w-0 items-baseline justify-between gap-3">
                      <span className="kit-card-title !mb-0">{tile.label}</span>
                      <span className="min-w-0 text-right text-[13px] leading-tight opacity-75">{tile.desktopApp ? `${tile.desktopApp} detected` : tile.note}</span>
                    </div>
                    <p className="text-[15px] leading-snug" data-connection-step="">{action && tile.presence === 'installed' && canSendReply(tile.id) ? action : tile.step}</p>
                    {tile.line ? <KitCopyLine line={tile.line} data-connection-line="" /> : null}
                    {system && system !== 'unknown' && needsSignIn && tile.id === 'claude' && tile.presence === 'installed' ? <KitCopyLine line={signInGuide('claude', system).line} data-connection-line="" /> : null}
                    {tile.presence === 'installed' && canSendReply(tile.id) ? (
                      <div>
                        <KitChip disabled={checking} data-connection-use="" title={`It answers on your own plan. The first answer earns ${CONNECTION_XP} XP.`} onClick={() => { void onTest(tile.id) }}>
                          {checking ? 'Testing…' : 'Test it'}
                        </KitChip>
                      </div>
                    ) : null}
                  </KitCard>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {nobodyAnswers ? null : <p className="min-w-[220px] flex-1 text-[15px] leading-snug">When you are done there, the card here says Installed by itself, within a minute.</p>}
                <Quiet onClick={() => setStep('keys')} data-connection-keys="">I have API keys</Quiet>
              </div>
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
