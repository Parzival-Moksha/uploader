'use client'

// ░▒▓ A VIDEO TO WATCH — the page's half (watch-video.ts) ▓▒░
// The owner, 6 Dec: "I want that yellow/brown bar to be gone forever, from everything, because it was always useless ...
// a third way for videos to play that's broken ... I can perfectly come to this thread and click on the videos to play.
// The agent is done with the video, walks to me, I click on the video to watch." So nothing here draws: no bar in the
// panel, no card by a follower, no small player. A video plays in its agent's thread; this only counts the watching
// (30 seconds with sound, or to the end when shorter, wherever it plays) and tells the engine once. When the agent
// leaves is the 'come to me when done' switch's business (village-come.ts: he unchecks it and closes the panel).

import { useEffect } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import { sameVideo, stepWatchMeter, type WatchMeter } from '../../lib/village/watch-video'

const meters = new WeakMap<HTMLVideoElement, { id: string; meter: WatchMeter }>()
const told = new Set<string>()

/** The agent whose video this is (still open), and its record id. */
function watchOf(src: string): { agentId: string; id: string } | null {
  const agents = useOasisStore.getState().agentEngine.agents
  for (const agent of Object.values(agents)) {
    const watch = agent?.watch
    if (watch && !watch.watched && watch.state !== 'watched' && watch.state !== 'dismissed' && sameVideo(src, watch.file)) return { agentId: agent.id, id: watch.id }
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

/**
 * He let it go (unchecked 'come to me when done' and closed its panel): its open video is closed for good, so it never
 * comes back with it (watchDismiss, Citizens' 4cb93649; an engine from before it knows only watchSeen, which closes it too).
 */
export function closeWatchFor(agentId: string, videoId: string): void {
  if (told.has(videoId)) return
  told.add(videoId)
  const client = getAgentEngineClient()
  client.cmd('watchDismiss', { agentId, videoId })
    .catch(error => { if (/unknown command/i.test(error instanceof Error ? error.message : String(error))) return client.cmd('watchSeen', { agentId, videoId }); throw error })
    .catch(() => { told.delete(videoId) })
}

/** The listener for the watched mark. Mounted once; draws nothing. */
export function VillageWatch() {
  useEffect(() => {
    for (const type of ['timeupdate', 'ended', 'seeking', 'seeked']) document.addEventListener(type, onVideoEvent, true)
    return () => { for (const type of ['timeupdate', 'ended', 'seeking', 'seeked']) document.removeEventListener(type, onVideoEvent, true) }
  }, [])
  return null
}
