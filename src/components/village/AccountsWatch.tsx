'use client'

// A notice when a Claude account runs out of usage or comes back, and when every account is out (engine accounts.js),
// the way the engine's restart line shows once (ConnectionWarning). The agents go on by themselves either way; this
// only says so. The Agents list shows each account's usage all the time.

import { useEffect, useRef } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { shownAccounts } from '../../lib/village/village-accounts'
import { showNotice } from '../forge/GlobalNotice'

const clock = (ms: number) => new Date(ms).toTimeString().slice(0, 5)

export function AccountsWatch() {
  const view = useOasisStore(s => s.agentEngine.connection.server?.accounts || null)
  const seen = useRef<Map<string, number | null> | null>(null)
  useEffect(() => {
    if (!view) return
    const now = Date.now()
    const outNow = new Map(shownAccounts(view).map(a => [a.id, a.exhaustedUntil && a.exhaustedUntil > now ? a.exhaustedUntil : null]))
    const before = seen.current
    seen.current = outNow
    for (const account of shownAccounts(view)) {
      const name = account.cli ? 'The CLI login' : account.label
      // The fuel alarm (the owner 3 Dec: at 99% he presses 'Reset for free'; the engine's fuel-alarm.mjs also tells him on
      // Telegram and wakes Anorak): a red card that stays until OK, once at 99% and once at 100% per week, also on the
      // first reading after a load (he must see it whenever the page comes up), never again for the same week.
      const week = account.windows?.seven_day
      // A reading from before a reset that has passed is unknown (as Debugger's windowText reads it).
      const used = typeof week?.utilization === 'number' && !(typeof week?.resetsAt === 'number' && week.resetsAt < now) ? week.utilization : null
      // The token accounts only (Yahoo now): the CLI login (Gmail) is out until Friday and is not his to reset today.
      const level = used === null || account.cli ? 0 : used >= 1 ? 100 : used >= 0.99 ? 99 : 0
      if (level) {
        const key = `oasis.fuelAlarm.${account.id}.${week?.resetsAt ?? 'week'}`
        let shown = 0
        try { shown = Number(window.localStorage.getItem(key)) || 0 } catch { /* storage blocked: this page only */ }
        if (level > shown) {
          try { window.localStorage.setItem(key, String(level)) } catch { /* this page only */ }
          showNotice(`${name} is at ${Math.floor((used as number) * 100)}%: press Reset for free (Claude Code settings, the ${name} account).`, 'error', { from: 'Claude accounts', sticky: true })
        }
      }
    }
    if (!before) return // the first view after a (re)load: nothing changed under the owner's eyes
    for (const account of shownAccounts(view)) {
      const was = before.get(account.id) ?? null
      const is = outNow.get(account.id) ?? null
      const name = account.cli ? 'The CLI login' : account.label
      if (!was && is) showNotice(view.allExhausted ? `Every Claude account is out of usage. The agents wait and go on by themselves at ${clock(view.firstReset || is)} at the latest; the engine checks every 10 minutes, and when you write to one, in case an account comes back sooner.` : `${name} is out of usage until ${clock(is)}: the agents go on on another account.`, 'warn', { from: 'Claude accounts', sticky: view.allExhausted })
      else if (was && !is) showNotice(`${name} is back: the agents use it again.`, 'info', { from: 'Claude accounts' })
    }
  }, [view])
  return null
}
