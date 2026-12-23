'use client'

// Settings > Agents > Claude accounts: the accounts the village's agents run on (engine accounts.js), how full each
// is, which is out until when, and the village's default. Tokens are added in a terminal (scripts/add-account.mjs),
// never here: a token typed into a page could end up in its state or a log.

import { useOasisStore } from '@/store/oasisStore'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import { accountChoices, shownAccounts, windowText } from '@/lib/village/village-accounts'

export function AccountsSettings() {
  const view = useOasisStore(s => s.agentEngine.connection.server?.accounts || null)
  const now = Date.now()
  // The engine names its own script: wherever this Oasis is installed.
  const add = view?.addCommand || 'node "packages/oasis-agent-engine/scripts/add-account.mjs"'
  return (
    <section data-accounts-settings>
      <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Claude accounts</div>
      {!view && <div className="text-[11px] text-amber-300 mb-2">The agent engine is older than accounts: restart it to see them.</div>}
      {view && (
        <>
          <div className="text-[10px] text-gray-500 mb-2">
            When one account runs out of usage, agents go on on the next by themselves, also at night. In auto they use
            the account whose week ends first, so neither account&apos;s tokens are left at a reset.
          </div>
          {view.strategy && <div className="mb-1.5 text-[11px] text-emerald-200/90" data-accounts-strategy>{view.strategy}</div>}
          {shownAccounts(view).map(account => {
            const out = Boolean(account.exhaustedUntil && account.exhaustedUntil > now)
            return (
              <div key={account.id} className="py-1" data-account-row={account.id}>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate text-gray-300" title={account.email || undefined}>
                  {account.cli ? 'CLI login' : account.label}
                  <span className="text-gray-500">{account.plan ? ` · ${account.plan}` : ''}</span>
                </span>
                <span className={out ? 'shrink-0 text-amber-300' : 'shrink-0 text-gray-400'}>
                  {out
                    ? `out until ${new Date(account.exhaustedUntil!).toString().slice(4, 21)}`
                    : `${windowText(account, 'five_hour')} · ${windowText(account, 'seven_day')}`}
                </span>
              </div>
              {account.permissions && <div className="text-[10px] text-gray-500" data-account-permissions>{account.permissions}</div>}
              {account.browserLine && <div className={`text-[10px] ${account.browser?.count === 0 ? 'text-amber-300' : 'text-gray-500'}`} data-account-browser>{account.browserLine}</div>}
              </div>
            )
          })}
          <label className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-sm text-gray-300">Village default</span>
            <select
              value={view.villageDefault}
              onChange={event => { void getAgentEngineClient().setDefaultAccount(event.target.value).catch(() => {}) }}
              className="max-w-[180px] rounded border border-white/15 bg-black/40 px-1 py-0.5 text-xs text-white"
              data-accounts-default
            >
              {accountChoices(view).map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            </select>
          </label>
          <div className="text-[10px] text-gray-500">
            To add an account: sign in to claude.ai with it, run <code className="text-gray-400">claude setup-token</code> in
            PowerShell, then <code className="text-gray-400">{add}</code> and paste the token there. Each agent can be pinned to
            one in its session panel (account).
          </div>
        </>
      )}
    </section>
  )
}
