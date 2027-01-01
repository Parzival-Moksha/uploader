'use client'

import { useState, useSyncExternalStore } from 'react'
import { safeWorldThumbnail } from '@/lib/forge/world-thumbnail'
import { localWorldThumbUrl } from '@/lib/forge/world-thumbnail-file'
import { worldPreviewKey, worldPreviews } from '@/lib/forge/world-preview'
import type { WorldMeta } from '@/lib/forge/world-persistence'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'

const base = process.env.NEXT_PUBLIC_BASE_PATH || ''
const skies = [
  'linear-gradient(165deg, #10293f, #387e87 63%, #e0b985)',
  'linear-gradient(165deg, #322442, #955679 63%, #f6b46e)',
  'linear-gradient(165deg, #161d38, #505699 63%, #d2a7b3)',
  'linear-gradient(165deg, #173031, #3c7263 63%, #e1cc90)',
]

function landscape(id: string) {
  let index = 0
  for (let i = 0; i < id.length; i++) index = (index * 31 + id.charCodeAt(i)) | 0
  return skies[Math.abs(index) % skies.length]
}

interface PictureProps {
  id: string
  icon: string
  thumbnailUrl?: string | null
  hosted: boolean
  viewer: string
}

export function WorldThumbnail({ id, icon, thumbnailUrl, hosted, viewer }: PictureProps) {
  const key = worldPreviewKey(hosted, viewer, id)
  const capture = useSyncExternalStore(worldPreviews.subscribe, () => worldPreviews.get(key), () => undefined)
  const version = useSyncExternalStore(worldPreviews.subscribe, () => worldPreviews.fileVersion(id), () => 0)
  const file = !hosted ? localWorldThumbUrl(id, base, version) : null
  return <WorldPicture id={id} icon={icon} thumbnailUrl={thumbnailUrl} capture={capture} file={file} />
}

/** Online cards can use the same artwork without ever looking up a local visit by world id. */
export function WorldPicture({ id, icon, thumbnailUrl, capture, file }: Omit<PictureProps, 'viewer' | 'hosted'> & { capture?: string; file?: string | null }) {
  const cover = safeWorldThumbnail(thumbnailUrl)
  const [failed, setFailed] = useState<string[]>([])
  // The same order as the large view: the file on this PC, the world's own cover, this browser's snapshot.
  const candidates = [file || null, cover ? base + cover : null, capture].filter((u): u is string => Boolean(u))
  const src = candidates.find(u => !failed.includes(u))
  const show = Boolean(src)
  const kind = !show ? 'placeholder' : src === capture ? 'visit' : 'saved'
  return (
    <span aria-hidden="true" className="world-picture" data-world-preview={kind}
      style={{ background: landscape(id) }}>
      {show ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={src} src={src} loading="lazy" decoding="async" alt="" referrerPolicy="no-referrer"
          onError={() => setFailed(prev => (src && !prev.includes(src) ? [...prev, src] : prev))} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <>
          <svg className="absolute inset-0 h-full w-full" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" fill="currentColor">
            <g fill="#fff3cd"><circle cx="131" cy="21" r="7" opacity=".8" />
              <path d="M22 18l1 3 3 1-3 1-1 3-1-3-3-1 3-1zM101 8l.6 2 2 .6-2 .6-.6 2-.6-2-2-.6 2-.6z" />
            </g>
            <path d="M0 64L28 36 52 59 64 54 84 70 122 42 160 66V90H0Z" fill="#141a33" opacity=".52" />
            <path d="M0 56L17 68 35 62 68 77 98 72 135 54 160 45V90H0Z" fill="#0c1426" opacity=".78" />
          </svg>
          <span className="relative text-2xl drop-shadow-md">{icon || '🌍'}</span>
        </>
      )}
    </span>
  )
}

interface WorldGridProps {
  worlds: WorldMeta[]
  current: string
  viewer: string
  hosted: boolean
  look: MenuStyleId
  details: (world: WorldMeta) => string
  onVisit: (id: string) => void
}

export function WorldGrid({ worlds, current, viewer, hosted, look, details, onVisit }: WorldGridProps) {
  return (
    <div className="world-grid" data-world-list="">
      {worlds.map(world => {
        const here = world.id === current
        const detail = details(world)
        return (
          <button type="button" className="kit-card world-card" data-kit-style={look} data-world-card={world.id}
            aria-current={here ? 'location' : undefined} disabled={here} key={world.id} onClick={() => onVisit(world.id)}>
            <WorldThumbnail id={world.id} icon={world.icon} thumbnailUrl={world.thumbnailUrl} viewer={viewer} hosted={hosted} />
            <span className="min-w-0 flex-1">
              <span className="world-card-title" title={world.name}>{world.name}</span>
              {detail ? <span className="mt-1 block truncate text-[12px] leading-4 opacity-80">{detail}</span> : null}
            </span>
            {here ? <span className="world-here">Here</span> : (
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" className="shrink-0 opacity-60">
                <path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round" />
              </svg>
            )}
          </button>
        )
      })}
    </div>
  )
}

export const WORLD_MENU_CSS = `
.world-menu.kit-panel {
  position: fixed; left: 166px; top: 16px; width: min(820px, calc(100vw - 182px));
  max-height: calc(100vh - 32px); max-height: calc(100dvh - 32px); margin: 0;
  display: flex; flex-direction: column; overflow: hidden;
  --world-mark: #f0c879; --world-wash: rgba(209,160,79,.14);
}
.world-menu[data-kit-style="parchment"] { --world-mark: #804118; --world-wash: rgba(166,99,36,.12); }
.world-menu[data-kit-style="glass"] { --world-mark: var(--kit-accent,#9ce2ff); --world-wash: rgba(103,206,255,.13); }
.world-menu[data-kit-style="terminal"] { --world-mark: #4ade80; --world-wash: rgba(34,197,94,.16); }
.world-menu .world-scroll {
  min-height: 0; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain;
  padding: 6px 12px 12px; scrollbar-width: thin; scrollbar-color: var(--world-mark) transparent;
}
.world-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(306px,100%),1fr)); gap: 10px; }
.world-menu .world-card.kit-card {
  position: relative; display: flex; align-items: center; gap: 12px;
  min-width: 0; color: inherit; text-align: left; padding: 7px 10px 7px 7px; cursor: pointer;
}
.world-menu .world-card.kit-card:is(:hover,:focus-visible,[aria-current]) {
  border-color: var(--world-mark); box-shadow: inset 0 0 0 1px var(--world-mark), inset 0 0 0 100vh var(--world-wash);
}
.world-menu .world-card.kit-card[aria-current] { cursor: default; }
.world-menu .world-card { font-family: var(--font-space-grotesk), 'Segoe UI', sans-serif; }
.world-menu .world-card .world-card-title { font-family: inherit; }
.world-card-title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  overflow-wrap: anywhere; font-weight: 700; font-size: 16px; line-height: 1.18; }
.world-picture {
  position: relative; display: grid; place-items: center; width: clamp(76px,35%,150px); flex-shrink: 0;
  aspect-ratio: 16/10; overflow: hidden; border-radius: 4px; box-shadow: 0 0 0 1px rgba(0,0,0,.3);
}
.world-here { font-size: 12px; font-weight: 700; color: var(--world-mark); }
@media (max-width: 700px) {
  /* Portrait phone (Anorakdev, 28 Dec): start at the very top over the full width (World has its own Close ✕ header). */
  .world-menu.kit-panel { left: 8px; right: 8px; top: 8px; top: max(8px, env(safe-area-inset-top, 0px)); width: auto; max-height: calc(100vh - 16px); max-height: calc(100dvh - 16px); }
  .world-menu .world-scroll { padding: 4px 8px 8px; }
}
@media (max-height: 500px) and (orientation: landscape) {
  /* Landscape phone: sit cleanly between the left rail (<=118px) and right FULLSCREEN/FPS/controls (<=124px). */
  .world-menu.kit-panel { left: 128px; right: 132px; top: 8px; width: auto; max-height: calc(100vh - 16px); max-height: calc(100dvh - 16px); }
  .world-menu .world-scroll { padding: 4px 10px 8px; }
}
@media (max-width: 420px) {
  .world-menu .world-card.kit-card { gap: 8px; padding: 6px; }
  .world-menu .world-card-title { font-size: 15px; }
  .world-menu .world-here { position: absolute; top: 7px; left: 7px; padding: 1px 5px; background: #10131d; color: #fff6cf; border-radius: 3px; font-size: 10px; }
}
`
