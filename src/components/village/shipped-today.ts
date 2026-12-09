'use client'

// What each agent did today in a player's words (the owner, 6 Dec 2026: "not as a coder"), read once a minute.

import { useEffect, useState } from 'react'

export interface ShippedEntry { at: number; agentId: string; name: string; line: string; area?: string }

/** Lines by agent, newest first, at most `max` each: under `id:<agentId>` (renames cannot strand a line) and under its lower-case name. */
export function shippedByAgent(entries: ShippedEntry[], max = 5): Map<string, ShippedEntry[]> {
  const by = new Map<string, ShippedEntry[]>()
  for (const entry of [...entries].sort((a, b) => b.at - a.at)) {
    if (!entry || typeof entry.line !== 'string' || !entry.line.trim() || typeof entry.name !== 'string') continue
    for (const key of [entry.agentId ? `id:${entry.agentId}` : '', entry.name.toLowerCase()]) {
      if (!key) continue
      const list = by.get(key) || []
      if (list.length < max && !list.includes(entry)) list.push(entry)
      by.set(key, list)
    }
  }
  return by
}

export function useShippedToday(): Map<string, ShippedEntry[]> {
  const [entries, setEntries] = useState<ShippedEntry[]>([])
  useEffect(() => {
    let alive = true
    const load = () => fetch('/api/village/shipped', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (alive && j && Array.isArray(j.entries)) setEntries(j.entries as ShippedEntry[]) })
      .catch(() => { /* keep what is shown */ })
    void load()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 60_000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [])
  return shippedByAgent(entries)
}
