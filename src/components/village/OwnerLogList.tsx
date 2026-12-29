'use client'

// ░▒▓ HIS LOG — the list in the Agents menu (owner-log.ts; Anorak 5 Dec 21:10, mission agents-log) ▓▒░
// Newest first, one or two plain sentences each, 'needs you' / 'done' / 'broke' told apart by colour and word. A line
// with an agent opens that agent's thread. Read-only: the engine writes it (Citizens' owner-log.js).

import { useEffect, useSyncExternalStore } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { ENGINE_OWNERLOG_EVENT, getAgentEngineClient } from '../../lib/agent-engine-client'
import { OWNER_LOG_LOOK, isOwnerLogMissing, mergeOwnerLog, ownerLogTime, type OwnerLogEntry } from '../../lib/village/owner-log'
import { focusVillageAgent } from './village-actions'

// One copy for the page: read once per engine connection, then kept up to date by the engine's live lines.
let entries: OwnerLogEntry[] = []
let missing = false
let loadedFor: number | null = null
const listeners = new Set<() => void>()
let snapshot = { entries, missing }
function publish(): void { snapshot = { entries, missing }; listeners.forEach(listener => listener()) }
function subscribe(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener) } }
const getSnapshot = () => snapshot

function onLive(event: Event): void {
  const entry = (event as CustomEvent<{ entry?: unknown }>).detail?.entry
  if (!entry) return
  entries = mergeOwnerLog(entries, [entry])
  missing = false
  publish()
}
if (typeof window !== 'undefined') window.addEventListener(ENGINE_OWNERLOG_EVENT, onLive)

function load(connectedAt: number): void {
  if (loadedFor === connectedAt) return
  loadedFor = connectedAt
  getAgentEngineClient().cmd('ownerLog', { limit: 100 })
    .then(list => { entries = mergeOwnerLog(entries, Array.isArray(list) ? list : []); missing = false; publish() })
    .catch(error => { if (isOwnerLogMissing(error)) { missing = true; publish() } else loadedFor = null })
}

export function OwnerLogList({ onOpened }: { onOpened?: () => void }) {
  const connectedAt = useOasisStore(s => (s.agentEngine.connection.status === 'open' ? s.agentEngine.connection.connectedAt : null))
  useEffect(() => { if (connectedAt) load(connectedAt) }, [connectedAt])
  const { entries: list, missing: notYet } = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  if (notYet) return <div className="kit-hint py-1">Your log starts after the agent engine&apos;s next restart.</div>
  if (!list.length) return <div className="kit-hint py-1">Nothing yet that concerns you.</div>
  const now = Date.now()
  return (
    <div className="flex flex-col" data-owner-log>
      {list.map(entry => {
        const look = OWNER_LOG_LOOK[entry.kind]
        const canOpen = Boolean(entry.agentId)
        return (
          <button
            key={entry.id}
            type="button"
            disabled={!canOpen}
            onClick={() => { if (entry.agentId && focusVillageAgent(entry.agentId)) onOpened?.() }}
            title={canOpen ? `Open ${entry.agentName || 'its'} thread` : undefined}
            className="border-t border-white/10 py-1.5 text-left first:border-t-0 enabled:hover:bg-white/[0.06] disabled:cursor-default"
            data-owner-log-entry={entry.kind}
          >
            <div className="flex items-baseline justify-between gap-2 text-[11px]">
              <span className="font-bold uppercase tracking-[0.12em]" style={{ color: look.color }}>{look.word}</span>
              <span className="font-mono text-white/45">{ownerLogTime(entry.at, now)}</span>
            </div>
            <div className="break-words text-[13px] leading-snug text-white/85">{entry.text}</div>
          </button>
        )
      })}
    </div>
  )
}
