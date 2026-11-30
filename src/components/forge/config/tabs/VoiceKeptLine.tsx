'use client'

// ░▒▓ VOICE KEPT — where his voice is kept, how much of it, and the folder one click away ▓▒░
// Settings > Sound, under the two voice switches (Anorak, 29 Nov, for his mind upload and the Ship Show: "Your voice is
// kept in <folder>: N recordings, X hours, Y MB", with a button that opens the folder). The engine counts the folder
// (scribe.js voiceKeptStats: voice typing and voice messages) and opens it on this computer. Nothing is uploaded.

import { useEffect, useState } from 'react'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import type { VoiceKeptStats } from '@/lib/agent-engine-types'

function hours(ms: number): string {
  const h = ms / 3_600_000
  return h >= 10 ? `${Math.round(h)} hours` : h >= 1 ? `${h.toFixed(1)} hours` : `${Math.round(ms / 60_000)} minutes`
}

function megabytes(bytes: number): string {
  const mb = bytes / 1_000_000
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`
}

export function VoiceKeptLine() {
  const [stats, setStats] = useState<VoiceKeptStats | null>(null)
  const [note, setNote] = useState('')

  useEffect(() => {
    const client = getAgentEngineClient()
    if (!client.isOpen) return
    // An engine from before this command answers "unknown command": the line simply does not show.
    client.voiceKeptStats().then(setStats).catch(() => setStats(null))
  }, [])

  if (!stats) return null
  const { total, typing, messages } = stats
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] leading-snug text-white/55" data-voice-kept={total.count}
      title={`Voice typing: ${typing.count} (${hours(typing.ms)}, ${megabytes(typing.bytes)}). Voice messages: ${messages.count} (${hours(messages.ms)}, ${megabytes(messages.bytes)}).`}>
      <span className="min-w-0">
        Your voice is kept in <span className="font-mono text-white/70">{stats.dir}</span>: {total.count} recording{total.count === 1 ? '' : 's'}, {hours(total.ms)}, {megabytes(total.bytes)}.
      </span>
      <button
        type="button"
        onClick={() => {
          setNote('')
          getAgentEngineClient().openVoiceFolder()
            .then(r => { if (!r.ok) setNote(r.error || 'The folder could not be opened.') })
            .catch(() => setNote('The agent engine could not open the folder.'))
        }}
        className="rounded border border-white/20 bg-white/5 px-2 py-0.5 text-[10px] font-bold text-white/80 hover:bg-white/10"
      >
        Open folder
      </button>
      {note && <span className="text-amber-200">{note}</span>}
    </div>
  )
}
