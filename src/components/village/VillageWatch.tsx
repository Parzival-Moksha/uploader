'use client'

// ░▒▓ A VIDEO TO WATCH — the watched mark and the 'later' card (Anorak, 2 Dec 08:44; lib/village/watch-video.ts) ▓▒░
// - Watched: any video on this page whose file is an agent's video to watch (the thread, the Build tab, a framed screen
//   in the world: all are <video> elements here), played with sound for 30 seconds or to its end when shorter. Then the
//   engine is told once (watchSeen) and the agent walks home without a word.
// - Later: the small card when he faces a follower near him, and a bar at the top of its panel. 'Later' sends it home
//   for three hours (the engine; quiet hours wait their end). No prompt, no window that takes his view.

import { useEffect, useState } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import type { EngineAgentState } from '../../store/slices/agentEngineSlice'
import { agentEngineFileUrl, getAgentEngineClient } from '../../lib/agent-engine-client'
import { isWatchFollowing, sameVideo, stepWatchMeter, watchSign, type WatchMeter } from '../../lib/village/watch-video'
import { showNotice } from '../forge/GlobalNotice'
import { KitChip } from '@/components/ui-kit'

const meters = new WeakMap<HTMLVideoElement, { id: string; meter: WatchMeter }>()
const told = new Set<string>()

/** The agent whose video this is (not yet watched), and its record id. */
function watchOf(src: string): { agentId: string; id: string } | null {
  const agents = useOasisStore.getState().agentEngine.agents
  for (const agent of Object.values(agents)) {
    const watch = agent?.watch
    if (watch && watch.state !== 'watched' && sameVideo(src, watch.file)) return { agentId: agent.id, id: watch.id }
  }
  return null
}

function onVideoEvent(event: Event): void {
  const video = event.target
  if (!(video instanceof HTMLVideoElement)) return
  const found = watchOf(video.currentSrc || video.src)
  if (!found || told.has(found.id)) return
  let entry = meters.get(video)
  if (!entry || entry.id !== found.id) {
    entry = { id: found.id, meter: { last: video.currentTime, played: 0 } }
    meters.set(video, entry)
  }
  // A jump adds nothing: start counting again from where it landed.
  if (event.type === 'seeking' || event.type === 'seeked') { entry.meter.last = video.currentTime; return }
  if (document.visibilityState !== 'visible') { entry.meter.last = video.currentTime; return }
  if (!stepWatchMeter(entry.meter, video, event.type === 'ended')) return
  told.add(found.id)
  getAgentEngineClient().cmd('watchSeen', { agentId: found.agentId, videoId: found.id })
    .catch(() => { told.delete(found.id) })
}

/** A short 'later' (the owner, 3 Dec: it came back after three hours; now 20 minutes, Citizens' 0fa9b390). */
const LATER_MINUTES = 20

function later(agent: EngineAgentState): void {
  if (!agent.watch) return
  getAgentEngineClient().cmd('watchLater', { agentId: agent.id, videoId: agent.watch.id, minutes: LATER_MINUTES })
    .then(() => showNotice(`${agent.name} goes home and comes back with it in ${LATER_MINUTES} minutes.`, 'info', { hint: true }))
    .catch(error => showNotice(`Later did not reach the engine: ${error instanceof Error ? error.message : String(error)}`, 'error'))
}

/** What a page can play: the engine's /file/<id> on the engine (with this page's token), an http(s) URL as it is. */
export function watchPlayUrl(file: string): string {
  const own = /^\/file\/([^/?#]+)/.exec(file)
  return own ? agentEngineFileUrl(decodeURIComponent(own[1])) : file
}

// 'Play here': the video in a small player right there, open until he closes it or it counts as watched (the tracker
// above sees it like any other video on the page). One at a time.
let playing: { agentId: string; videoId: string; name: string; title: string; url: string } | null = null
const playListeners = new Set<() => void>()
function setPlaying(next: typeof playing): void { playing = next; playListeners.forEach(listener => listener()) }
function playHere(agent: EngineAgentState): void {
  if (!agent.watch) return
  setPlaying({ agentId: agent.id, videoId: agent.watch.id, name: agent.name, title: agent.watch.title, url: watchPlayUrl(agent.watch.file) })
}
function usePlaying() {
  const [, setTick] = useState(0)
  useEffect(() => { const listener = () => setTick(n => n + 1); playListeners.add(listener); return () => { playListeners.delete(listener) } }, [])
  return playing
}

/** Its video waiting for him, at the top of its panel: what, until when, and Later. */
export function WatchBar({ agent }: { agent: EngineAgentState }) {
  const sign = watchSign(agent.watch)
  if (!sign || !agent.owned) return null
  return (
    <div data-agent-watch-bar className="flex shrink-0 items-center gap-2 rounded-md border border-yellow-300/40 bg-yellow-950/40 px-2 py-1 text-[11.5px] text-yellow-50">
      <span className="min-w-0 flex-1 truncate" title={sign}>{sign}</span>
      <KitChip type="button" className="shrink-0 text-[11px]" onClick={() => playHere(agent)} title="Play it right here; it counts as watched after 30 seconds with sound">Play here</KitChip>
      {agent.watch?.state !== 'later' && <KitChip type="button" className="shrink-0 text-[11px]" onClick={() => later(agent)} title={`It goes home and comes back with it in ${LATER_MINUTES} minutes`}>Later</KitChip>}
    </div>
  )
}

/** The listener for the watched mark, and the small card when he faces a follower near him. Mounted once. */
export function VillageWatch() {
  useEffect(() => {
    for (const type of ['timeupdate', 'ended', 'seeking', 'seeked']) document.addEventListener(type, onVideoEvent, true)
    return () => { for (const type of ['timeupdate', 'ended', 'seeking', 'seeked']) document.removeEventListener(type, onVideoEvent, true) }
  }, [])
  const agent = useOasisStore(s => {
    const id = s.agentEngine.nearbyAgentId
    const a = id ? s.agentEngine.agents[id] : null
    // Nearby means he faces it (village-actions.ts keeps an unfaced follower out of reach); none while a panel is open.
    return a && !s.agentEngine.focusedAgentId && isWatchFollowing(a) ? a : null
  })
  const [, setTick] = useState(0)
  useEffect(() => { const t = window.setInterval(() => setTick(n => n + 1), 60_000); return () => window.clearInterval(t) }, [])
  const now = usePlaying()
  // The player closes by itself once its video counts as watched (the agent's record leaves 'following').
  const stillWaiting = useOasisStore(s => (now ? s.agentEngine.agents[now.agentId]?.watch?.id === now.videoId : false))
  useEffect(() => { if (now && !stillWaiting) { const t = window.setTimeout(() => setPlaying(null), 4000); return () => window.clearTimeout(t) } }, [now, stillWaiting])
  const sign = agent ? watchSign(agent.watch) : null
  return (
    <>
      {now && (
        <div data-village-watch-player className="pointer-events-auto fixed bottom-36 left-1/2 z-[calc(var(--z-hud)_+_12)] w-[min(480px,92vw)] -translate-x-1/2 rounded-lg border border-yellow-300/50 bg-slate-950/90 p-2 text-[12px] text-yellow-50 shadow-xl backdrop-blur">
          <div className="mb-1 flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">{now.name}: {now.title}</span>
            <KitChip type="button" className="shrink-0 text-[11px]" onClick={() => setPlaying(null)} title="Close the player">Close</KitChip>
          </div>
          {/* His press on Play here started it, so it plays with sound; 30 s of it count as watched. */}
          <video key={now.url} src={now.url} controls autoPlay playsInline className="block max-h-[52vh] w-full rounded" />
        </div>
      )}
      {agent && sign && !(now && now.agentId === agent.id) && (
        <div data-village-watch-card className="pointer-events-auto fixed bottom-24 left-1/2 z-[calc(var(--z-hud)_+_11)] flex max-w-[400px] -translate-x-1/2 items-center gap-2 rounded-lg border border-yellow-300/50 bg-slate-950/85 px-3 py-1.5 text-[12px] text-yellow-50 shadow-lg backdrop-blur max-[700px]:bottom-40">
          <span className="min-w-0 flex-1 truncate" title={sign}>{agent.name}: {sign}</span>
          <KitChip type="button" className="shrink-0 text-[11px]" onClick={() => playHere(agent)} title="Play it right here; it counts as watched after 30 seconds with sound">Play here</KitChip>
          <KitChip type="button" className="shrink-0 text-[11px]" onClick={() => later(agent)} title={`It goes home and comes back with it in ${LATER_MINUTES} minutes`}>Later</KitChip>
        </div>
      )}
    </>
  )
}
