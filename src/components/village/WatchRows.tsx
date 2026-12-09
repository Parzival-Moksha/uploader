'use client'

// ░▒▓ WATCH — the videos he has not watched yet, in his Carbon tab (mission watch-in-the-thread) ▓▒░
// The owner, 5 Dec: no separate player; a finished video is in its agent's thread and is a mission in his Mindcraft.
// One row per maker (the engine puts each maker's first unwatched video on its snapshot): "Watch: <title>", the maker,
// its last day. Opening a row opens the maker's thread, where the video plays. The row leaves when the engine says he
// has watched it, sent the agent home, or the day has passed. Nothing shows when there is nothing to watch.

import { useMemo } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { videosToWatch, type WatchRecord } from '../../lib/village/watch-video'
import { focusVillageAgent } from './village-actions'

/** Rows the card shows before its own list scrolls (and the header counts them all). */
export const WATCH_SHOWN = 3

const SEP = '\u0001'

export function WatchRows() {
  // A string key, so the list redraws only when a maker, a title or a state changes (not on every agent event).
  const key = useOasisStore(s => s.agentEngine.order.map(id => s.agentEngine.agents[id]).filter(Boolean)
    .filter(a => a.watch).map(a => JSON.stringify([a.id, a.name || '', a.watch])).join(SEP))
  const videos = useMemo(() => videosToWatch(key ? key.split(SEP).map(line => {
    const [id, name, watch] = JSON.parse(line) as [string, string, WatchRecord | null]
    return { id, name, watch }
  }) : []), [key])
  if (videos.length === 0) return null
  return (
    <div data-mindcraft="watch" className="mc-card shrink-0 px-3 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="mc-strong text-[15px]">Watch{videos.length > WATCH_SHOWN ? ` · ${videos.length}` : ''}</span>
        <span className="text-[12px] text-white/45">it plays in its agent&apos;s thread</span>
      </div>
      {/* Bounded (Merge Kid on 964f10c6): the card does not shrink, so with many makers it would push his missions out
          of reach; past about three rows it scrolls on its own and the missions below stay where they are. */}
      <div data-mindcraft="watch-list" className="flex max-h-[130px] flex-col overflow-y-auto overscroll-contain">
        {videos.map(v => (
          <button
            key={v.agentId}
            type="button"
            data-mindcraft="watch-row"
            onClick={() => { focusVillageAgent(v.agentId) }}
            className="flex shrink-0 items-baseline gap-2 border-l-2 border-sky-400/70 px-2 py-1 text-left text-[20px] hover:bg-white/5"
            title={`Open ${v.name}'s thread`}
          >
            <span className="min-w-0 flex-1 truncate text-white">Watch: {v.title}</span>
            <span className="shrink-0 text-white/60">{v.name}{v.queued ? ` · ${v.queued} more` : ''}</span>
            {v.day && <span className="shrink-0 text-[17px] text-amber-200/80">until {v.day}</span>}
          </button>
        ))}
      </div>
    </div>
  )
}
