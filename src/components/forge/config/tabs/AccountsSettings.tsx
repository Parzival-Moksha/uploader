'use client'

// Settings > Agents > Plans & Failover > Claude accounts: the accounts the village's agents run on (engine accounts.js),
// how full each is, which is out until when, and the village's default. Tokens are added in a terminal
// (scripts/add-account.mjs), never here: a token typed into a page could end up in its state or a log.

import { KitCard, KitSelectField, useKitStyle } from '@/components/ui-kit'
import { showNotice } from '@/components/forge/GlobalNotice'
import { changeFailedLine } from '@/lib/change-words'
import { useOasisStore } from '@/store/oasisStore'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import { accountChoices, shownAccounts, windowText } from '@/lib/village/village-accounts'

export function AccountsSettings({ embedded = false }: { embedded?: boolean }) {
  const kit = useKitStyle()
  const view = useOasisStore(s => s.agentEngine.connection.server?.accounts || null)
  const now = Date.now()
  // The engine names its own script: wherever this Oasis is installed.
  const add = view?.addCommand || 'node "packages/oasis-agent-engine/scripts/add-account.mjs"'
  const warnClass = kit === 'parchment' ? 'text-[#8b2500] font-semibold' : 'text-amber-300'
  const okClass = kit === 'parchment' ? 'text-[#1f5c2e] font-semibold' : 'text-emerald-200/90'
  const codeClass = kit === 'parchment'
    ? 'rounded px-1 py-0.5 bg-[#5d3a10]/10 text-[#34230f] font-mono text-[10px]'
    : 'rounded px-1 py-0.5 bg-white/10 text-white/90 font-mono text-[10px]'

  const content = (
    <div data-accounts-settings className="space-y-2">
      {!embedded && <div className="kit-label">Claude accounts</div>}
      {!view && <div className={`text-[11px] ${warnClass}`}>The agent engine is older than accounts: restart it to see them.</div>}
      {view && (
        <>
          <div className="kit-hint">
            When one account runs out of usage, agents continue on the next automatically, also at night. In auto they use
            the account whose week resets first.
          </div>
          {view.strategy && <div className={`text-[11px] ${okClass}`} data-accounts-strategy>{view.strategy}</div>}
          {shownAccounts(view).length > 0 && (
            <KitCard className="space-y-2">
              {shownAccounts(view).map(account => {
                const out = Boolean(account.exhaustedUntil && account.exhaustedUntil > now)
                return (
                  <div key={account.id} className="space-y-0.5" data-account-row={account.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate font-medium" title={account.email || undefined}>
                        {account.cli ? 'CLI login' : account.label}
                        {account.plan ? <span className="opacity-70">{` · ${account.plan}`}</span> : null}
                      </span>
                      <span className={out ? `shrink-0 ${warnClass}` : 'shrink-0 tabular-nums opacity-80'}>
                        {out
                          ? `out until ${new Date(account.exhaustedUntil!).toString().slice(4, 21)}`
                          : `${windowText(account, 'five_hour')} · ${windowText(account, 'seven_day')}`}
                      </span>
                    </div>
                    {account.permissions && <div className="kit-hint" data-account-permissions>{account.permissions}</div>}
                    {account.browserLine && (
                      <div className={account.browser?.count === 0 ? `text-[10.5px] ${warnClass}` : 'kit-hint'} data-account-browser>
                        {account.browserLine}
                      </div>
                    )}
                  </div>
                )
              })}
            </KitCard>
          )}
          <KitSelectField
            label="Village default account"
            value={view.villageDefault}
            onChange={event => { void getAgentEngineClient().setDefaultAccount(event.target.value).catch((error: unknown) => showNotice(changeFailedLine('The village default account', error))) }}
            options={accountChoices(view)}
            data-accounts-default
          />
          <div className="kit-hint leading-relaxed">
            Add an account: sign in to claude.ai, run <code className={codeClass}>claude setup-token</code> in PowerShell,
            then <code className={codeClass}>{add}</code>. Individual agents can be pinned in their session panel.
          </div>
        </>
      )}
    </div>
  )

  if (embedded) return content
  return <section>{content}</section>
}
