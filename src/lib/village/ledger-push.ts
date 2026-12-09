'use client'

// ░▒▓ LEDGER PUSH — Mindcraft's stats re-read when the engine books a line (the ledger design, part 6: delta push) ▓▒░
// The engine tells every open page each line it books in the mission ledger (a turn, a piece of a split turn, a
// helper). A stats view that listens re-reads once the burst has settled, instead of waiting for its next poll; the
// poll stays as the fallback for a page whose engine is away. Only a visible tab re-reads.

import { useEffect } from 'react'
import { ENGINE_LEDGER_EVENT } from '../agent-engine-client'

/** How long after the first pushed line a view re-reads: a split turn's pieces and a helper with its parent arrive together. */
export const LEDGER_PUSH_SETTLE_MS = 1500

/**
 * Calls `reload` once per burst of pushed lines, `settleMs` after its first, while the tab is visible. A view fed by
 * the work book (the engine's 3 s flush, not the ledger) settles longer.
 * Returns the unsubscribe, for use outside React.
 */
export function onLedgerPush(reload: () => void, settleMs = LEDGER_PUSH_SETTLE_MS, target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window, visible: () => boolean = () => document.visibilityState === 'visible'): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const on = () => {
    if (timer) return
    timer = setTimeout(() => {
      timer = null
      if (visible()) reload()
    }, settleMs)
  }
  target.addEventListener(ENGINE_LEDGER_EVENT, on)
  return () => {
    target.removeEventListener(ENGINE_LEDGER_EVENT, on)
    if (timer) clearTimeout(timer)
    timer = null
  }
}

/** The same in a component: `reload` should be stable (a useCallback). Off when `enabled` is false. */
export function useLedgerPush(reload: () => void, enabled = true, settleMs = LEDGER_PUSH_SETTLE_MS): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return
    return onLedgerPush(reload, settleMs)
  }, [reload, enabled, settleMs])
}
