'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { KitButton, KitCard, KitChip } from '@/components/ui-kit'
import { openVillageImages } from '@/components/village/village-actions'
import { askForWorldPicture, NEW_WORLD_PICTURE_WAIT_MS, worldPreviews } from '@/lib/forge/world-preview'
import { WorldThumbnail } from './WorldCard'
import type { WorldMeta } from '@/lib/forge/world-persistence'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'

export type OasisPlaceId = 'studio' | 'powerpoint' | 'forms' | 'photos3d' | 'collab'

export interface OasisPlace {
  id: OasisPlaceId
  name: string
  description: string
  thumbnailUrl: string
  onlineBadge?: boolean
  soon?: boolean
}

export const STUDIO_WORLD_ID = 'world-studio-system'

/** The Studio of this install: the seeded one, else a world named Studio (same rule as village/build-agent-homes.ts). */
export function findStudioWorldId(worlds: readonly Pick<WorldMeta, 'id' | 'name'>[]): string | null {
  const studio = worlds.find(w => w.id === STUDIO_WORLD_ID) || worlds.find(w => /^\s*studio\s*$/i.test(w.name || ''))
  return studio?.id ?? null
}

/** Built-in Oasis places surfaced directly in World Menu Option B so first-time installers see them at once. */
export const OASIS_PLACES: readonly OasisPlace[] = [
  {
    id: 'studio',
    name: 'Studio',
    description: 'Film 3D scenes, lights & video.',
    thumbnailUrl: '/ui/spellbook/tiles/text-to-video.gpt2.webp',
  },
  {
    id: 'powerpoint',
    name: 'PowerPoint',
    description: 'Walk through your slides in 3D',
    thumbnailUrl: '/ui/spellbook/tiles/browser-media.gpt2.webp',
  },
  {
    id: 'forms',
    name: 'Forms',
    description: 'Answer a form by walking through it',
    thumbnailUrl: '/ui/world-menu/forms.webp',
  },
  {
    id: 'photos3d',
    name: '3D Photos',
    description: 'Step into your 3D photos',
    thumbnailUrl: '/ui/world-menu/photos3d.webp',
    soon: true,
  },
  {
    id: 'collab',
    name: 'Collab',
    description: 'Live rooms with friends.',
    thumbnailUrl: '/ui/menu/tiles/invite.webp',
    onlineBadge: true,
  },
]

/** Oasis places whose name holds the search words. None or no search: [] (the column then stays whole, so nothing jumps). */
export function matchOasisPlaces(query: string): OasisPlace[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  return OASIS_PLACES.filter(p => p.name.toLowerCase().includes(needle))
}

export type WorldSortMode = 'visited' | 'newest' | 'name' | 'objects'

/** A world he has not been in yet counts from the day it was made, so one an agent made for him today is not last. */
const visitedOrMade = (world: WorldMeta) => Date.parse(world.lastVisitedAt || world.createdAt) || 0

export function filterAndSortWorlds(
  worlds: readonly WorldMeta[],
  query: string,
  sort: WorldSortMode,
): WorldMeta[] {
  const needle = query.trim().toLowerCase()
  const filtered = needle
    ? worlds.filter(w =>
      (w.name || '').toLowerCase().includes(needle)
      || (w.id || '').toLowerCase().includes(needle))
    : [...worlds]
  if (sort === 'name') {
    return filtered.sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }))
  }
  if (sort === 'objects') {
    return filtered.sort((a, b) => (b.objectCount ?? 0) - (a.objectCount ?? 0) || (a.name || '').localeCompare(b.name || ''))
  }
  // Worlds with the same time keep the order they came in: newest first (newestWorldsFirst), which is also the 'newest' sort.
  return sort === 'visited' ? filtered.sort((a, b) => visitedOrMade(b) - visitedOrMade(a)) : filtered
}

export function formatSavedAgo(iso: string | undefined, nowMs = Date.now()): string {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const diffMin = Math.max(0, Math.round((nowMs - ts) / 60_000))
  if (diffMin < 60) return diffMin <= 1 ? 'Just now' : `${diffMin}m ago`
  const diffHours = Math.round(diffMin / 60)
  if (diffHours < 24) return diffHours <= 1 ? 'Today' : `${diffHours}h ago`
  const diffDays = Math.round(diffHours / 24)
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays}d ago`
  const diffWeeks = Math.round(diffDays / 7)
  if (diffWeeks < 5) return `${diffWeeks}w ago`
  const diffMonths = Math.max(1, Math.round(diffDays / 30))
  return `${diffMonths}mo ago`
}

export function OasisPlacesColumn({
  look,
  onGo,
  query = '',
}: {
  look: MenuStyleId
  onGo: (place: OasisPlace) => void
  query?: string
}) {
  const matches = matchOasisPlaces(query)
  const shown = matches.length > 0 ? matches : OASIS_PLACES
  const base = process.env.NEXT_PUBLIC_BASE_PATH || ''
  return (
    <section className="world-b-oasis" data-world-oasis-places="">
      <div className="world-b-sec-head">
        <div className="kit-label !mb-0">Oasis Worlds</div>
        <span className="world-b-sec-meta max-[700px]:hidden">{shown.length} {shown.length === 1 ? 'place' : 'places'}</span>
        {shown.length > 1 && <span className="world-b-sec-meta hidden max-[700px]:inline">Swipe →</span>}
      </div>
      <div className="world-oasis-list">
        {shown.map(place => (
          <div
            key={place.id}
            className="kit-card world-oasis-card"
            data-kit-style={look}
            data-oasis-place={place.id}
          >
            <span className="world-oasis-thumb" data-world-preview="saved">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={base + place.thumbnailUrl}
                alt={place.name}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
              {place.onlineBadge && (
                <span className="world-oasis-badge" aria-label="Online">● Online</span>
              )}
            </span>
            <div className="world-oasis-copy">
              <div className="world-oasis-name">{place.name}</div>
              <div className="world-oasis-desc">{place.description}</div>
              <div className="world-oasis-cta">
                {place.soon ? (
                  <KitChip disabled className="world-oasis-soon opacity-70">Soon</KitChip>
                ) : (
                  <KitButton
                    variant="plain"
                    className="world-oasis-go"
                    onClick={() => onGo(place)}
                    aria-label={`Go to ${place.name}`}
                  >
                    Go
                  </KitButton>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

export function MyWorldCardGrid({
  worlds,
  current,
  viewer,
  hosted,
  look,
  onVisit,
  onOpenDetails,
  sort = 'visited',
}: {
  worlds: readonly WorldMeta[]
  current: string
  viewer: string
  hosted: boolean
  look: MenuStyleId
  onVisit: (id: string) => void
  onOpenDetails?: (world: WorldMeta) => void
  /** The line under the name tells the time the list is sorted by: the last visit, else the last save. */
  sort?: WorldSortMode
}) {
  return (
    <div className="world-b-grid" data-world-list="option-b">
      {worlds.map(world => {
        const here = world.id === current
        const objects = world.objectCount == null
          ? ''
          : `${world.objectCount} ${world.objectCount === 1 ? 'object' : 'objects'}`
        const visited = formatSavedAgo(world.lastVisitedAt)
        const when = sort !== 'visited' ? formatSavedAgo(world.lastSavedAt) : here ? '' : visited ? `Visited ${visited.toLowerCase()}` : 'Not visited yet'
        const metaLine = [objects, when].filter(Boolean).join(' · ')
        return (
          <article
            key={world.id}
            className="kit-card world-b-card"
            data-kit-style={look}
            data-world-card={world.id}
            aria-current={here ? 'location' : undefined}
          >
            <div className="world-b-media">
              {/* The picture is a shortcut for the mouse; the name under it is the button for everybody. */}
              <button
                type="button"
                className="world-b-media-btn"
                tabIndex={-1}
                aria-hidden="true"
                disabled={here}
                onClick={() => onVisit(world.id)}
                title={here ? `${world.name} (you are here)` : `Go to ${world.name}`}
              >
                <WorldThumbnail
                  id={world.id}
                  icon={world.icon}
                  thumbnailUrl={world.thumbnailUrl}
                  viewer={viewer}
                  hosted={hosted}
                />
              </button>
              {here && <span className="world-b-here-pill">Here</span>}
              <ViewLargerButton name={world.name} />
            </div>
            <div className="world-b-foot">
              <button
                type="button"
                className="world-b-visit"
                disabled={here}
                onClick={() => onVisit(world.id)}
                title={here ? `${world.name} (you are here)` : `Go to ${world.name}`}
              >
                <span className="world-b-title">{world.name}</span>
                {metaLine ? <span className="world-b-meta">{metaLine}</span> : null}
              </button>
              {onOpenDetails && here && (
                <KitChip
                  onClick={() => onOpenDetails(world)}
                  aria-label={`More options for ${world.name}`}
                  title="Export, snapshots, arrival spot & delete"
                  className="!min-h-[32px] !min-w-[32px] justify-center !px-2"
                >
                  ···
                </KitChip>
              )}
            </div>
          </article>
        )
      })}
    </div>
  )
}

/** The one picture viewer of the Oasis (Mindcraft and the agent panel use it too), with the picture that is on show in `frame`. */
function viewLarger(frame: Element | null, name: string) {
  const shown = frame?.querySelector('img')
  if (shown?.naturalWidth) openVillageImages([{ url: shown.currentSrc || shown.src, name }])
}

/** The small button on a world's picture. A world without a picture has none (WORLD_MENU_B_CSS). */
export function ViewLargerButton({ name }: { name: string }) {
  return (
    <button
      type="button"
      className="world-b-expand-btn"
      data-world-view-larger=""
      onClick={event => viewLarger(event.currentTarget.parentElement, name)}
      aria-label={`View larger picture of ${name}`}
      title="View larger"
    >
      ⤢
    </button>
  )
}

/** A new picture of the world the player stands in, taken as they see it now. */
export function RetakeWorldPicture({ worldId }: { worldId: string }) {
  const savedAsk = useSyncExternalStore(worldPreviews.subscribe, () => worldPreviews.savedAsk(worldId), () => 0)
  const [ask, setAsk] = useState<{ id: number; late: boolean } | null>(null)
  const state = !ask ? 'no' : savedAsk === ask.id ? 'done' : ask.late ? 'failed' : 'taking'
  useEffect(() => {
    if (!ask || ask.late) return
    const timer = window.setTimeout(() => setAsk({ ...ask, late: true }), NEW_WORLD_PICTURE_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [ask])
  return (
    <>
      <KitChip data-world-retake="" disabled={state === 'taking'} title="Shows the world as you see it now"
        onClick={() => setAsk({ id: askForWorldPicture(worldId), late: false })}>
        {state === 'taking' ? 'Taking it…' : 'Take a new picture'}
      </KitChip>
      <span className="kit-hint !mt-0" role="status">{state === 'done' ? 'This is the new picture.' : state === 'failed' ? 'No new picture came. Try it again.' : ''}</span>
    </>
  )
}

export const WORLD_MENU_B_CSS = `
/* Option B two-column World Menu (sticky Oasis Worlds left + scrolling My Worlds right on desktop; swipe strip + cards on phone). */
.world-menu[data-kit-style="terminal"] { --world-mark: #4ade80; --world-wash: rgba(34,197,94,0.14); }
.world-menu.world-menu-b.kit-panel {
  width: calc(100vw - 182px); /* the whole screen beside the rail (the owner, 1 Jan 2027): more worlds at once */
}
/* Consistent single-row Local | Online + Go Online scope switch across all 4 skins (desktop + phone). */
.world-menu-b .online-scope[data-online-scope="worlds"] {
  display: flex; flex-wrap: nowrap; align-items: center; gap: 8px; padding: 4px 0 8px;
}
.world-menu-b .online-scope[data-online-scope="worlds"] .kit-tabs {
  flex: 1 1 0; min-width: 0; max-width: 360px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0;
}
.world-menu-b .online-scope[data-online-scope="worlds"] .kit-tab {
  height: 36px; min-height: 36px; padding: 0 6px !important; font-size: 12px !important;
  white-space: nowrap; display: flex; align-items: center; justify-content: center;
}
/* Parchment: the accent is too light for text on the stained top edge of the paper. The line under the tab keeps it. */
.world-menu-b[data-kit-style="parchment"] .online-scope[data-online-scope="worlds"] .kit-tab[aria-selected="true"] {
  color: #2c1503; text-shadow: none; background: rgba(255,246,222,0.55);
}
/* Parchment: hairline letters with a pale shadow under them get lost on the stained paper, whatever their colour. Here every
   small line is full dark ink, bold and without that shadow. */
.world-menu.world-menu-b[data-kit-style="parchment"] .online-scope[data-online-scope="worlds"] .kit-tab:not([aria-selected="true"]) {
  color: #2c1503; text-shadow: none; background: rgba(255,246,222,0.3);
}
.kit-panel.world-menu-b[data-kit-style="parchment"] :is(.kit-label, .kit-hint, .world-b-sec-meta, .world-b-meta, .world-b-current-kicker, .world-b-objects, .world-oasis-desc, .kit-toggle-text, .online-description, .online-notice) {
  color: #2c1503; opacity: 1; font-weight: 700; text-shadow: none;
}
/* The Online side writes its hints in a sturdier face: bold would shout there. */
.kit-panel.world-menu-b[data-kit-style="parchment"] .online-area :is(.kit-hint, .online-description) { font-weight: 500; }
.world-menu.world-menu-b[data-kit-style="parchment"] .kit-field input::placeholder { color: #3d2208; opacity: 1; }
.world-menu-b .online-scope[data-online-scope="worlds"] .online-scope-actions {
  flex: none; flex-wrap: nowrap; gap: 6px;
}
.world-menu-b .online-scope[data-online-scope="worlds"] .online-scope-actions .kit-btn {
  height: 36px; min-height: 36px; padding: 0 14px !important; font-size: 11.5px !important;
  line-height: 1; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center;
}

.world-b-current {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 8px 10px; margin-bottom: 10px;
}
.world-b-current-thumb { position: relative; width: 104px; flex: none; border-radius: 5px; overflow: hidden; }
.world-b-current-thumb .world-picture { width: 100%; aspect-ratio: 16 / 10; }
.world-b-current-info { min-width: 0; flex: 1 1 180px; }
.world-b-current-kicker { font-size: 12px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.78; }
.world-b-name-btn {
  display: inline-flex; align-items: center; gap: 6px; max-width: 100%;
  padding: 2px 4px; margin: 1px -4px 0; border: 1px solid transparent; border-radius: 4px;
  background: transparent; color: inherit; font-weight: 800; font-size: 16px; line-height: 1.2;
  text-align: left; cursor: pointer;
}
.world-b-name-btn:hover:not(:disabled), .world-b-name-btn:focus-visible {
  border-color: var(--world-mark); background: var(--world-wash); outline: none;
}
.world-b-name-btn:disabled { cursor: default; }
.world-b-current-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-left: auto; }
.world-b-details { margin-bottom: 10px; padding: 10px !important; }

.world-b-columns {
  display: grid;
  grid-template-columns: 312px minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
.world-b-oasis { min-width: 0; }
@media (min-width: 861px) {
  /* Keep the 5 Oasis destinations fixed in view while My Worlds scrolls past them inside the single scroll surface. */
  .world-b-oasis { position: sticky; top: 0; align-self: start; }
}
.world-b-sec-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  margin-bottom: 8px;
}
.world-b-sec-meta { font-size: 12.5px; opacity: 0.78; }
.world-oasis-list { display: flex; flex-direction: column; gap: 8px; }
/* Tightened gap (8px) between thumbnail and text per owner's 17:36 review of Option B. */
.world-menu .world-oasis-card.kit-card {
  display: flex; align-items: stretch; gap: 8px; padding: 6px; min-width: 0;
}
.world-oasis-thumb {
  position: relative; width: 108px; flex: none; aspect-ratio: 16 / 10;
  border-radius: 5px; overflow: hidden; box-shadow: 0 0 0 1px rgba(0,0,0,0.35);
}
.world-oasis-badge {
  position: absolute; top: 4px; right: 4px; padding: 1px 6px; border-radius: 99px;
  background: rgba(8, 20, 32, 0.88); color: #7dd3fc; font-size: 10px; font-weight: 800;
  letter-spacing: 0.05em; text-transform: uppercase; border: 1px solid rgba(125,211,252,0.48);
}
.world-oasis-copy {
  min-width: 0; flex: 1; display: flex; flex-direction: column; justify-content: space-between; gap: 4px;
}
.world-oasis-name { font-size: 15px; font-weight: 800; line-height: 1.18; }
.world-oasis-desc { font-size: 13px; line-height: 1.32; opacity: 0.9; }
.world-oasis-cta { margin-top: 2px; display: flex; align-items: center; }
/* Stable tap-target heights across all 4 skins (Forged, Parchment 2, Glass, Terminal). */
.world-menu-b .world-oasis-go.kit-btn,
.world-menu-b .world-oasis-soon.kit-chip {
  height: 34px; min-height: 34px; min-width: 68px; padding: 0 14px !important;
  font-size: 12px !important; line-height: 1; display: inline-flex; align-items: center; justify-content: center;
}
.world-menu-b .world-b-put-online.kit-btn {
  height: 36px; min-height: 36px; padding: 0 14px !important; font-size: 12px !important;
  line-height: 1; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center;
}

.world-b-toolbar {
  display: flex; flex-wrap: nowrap; align-items: center; gap: 6px; margin-bottom: 10px;
}
.world-b-search { flex: 1 1 140px; min-width: 110px; }
.world-b-search input { height: 36px; padding: 0 9px !important; font-size: 13px !important; }
.world-b-sort { width: auto; flex: none; }
.world-b-sort select { height: 36px; padding: 0 8px !important; font-size: 13px !important; }
.world-menu-b .world-b-toolbar > [data-world-import],
.world-menu-b .world-b-toolbar > [data-world-new] {
  height: 36px; min-height: 36px; padding: 0 12px !important; font-size: 12px !important;
  line-height: 1; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center;
}

.world-b-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(212px, 100%), 1fr));
  gap: 10px;
}
.world-menu .world-b-card.kit-card {
  display: flex; flex-direction: column; padding: 0; overflow: hidden; min-width: 0;
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.world-menu .world-b-card.kit-card:hover,
.world-menu .world-b-card.kit-card[aria-current] {
  border-color: var(--world-mark);
  box-shadow: inset 0 0 0 1px var(--world-mark);
}
.world-b-media { position: relative; width: 100%; aspect-ratio: 16 / 10; overflow: hidden; background: #0c1220; }
.world-b-media-btn {
  display: block; width: 100%; height: 100%; padding: 0; border: 0; background: transparent; cursor: pointer;
}
.world-b-media-btn:disabled { cursor: default; }
.world-b-media-btn .world-picture { width: 100%; height: 100%; border-radius: 0; aspect-ratio: auto; box-shadow: none; }
.world-b-here-pill {
  position: absolute; top: 7px; left: 7px; padding: 2px 7px; border-radius: 4px;
  background: rgba(6, 22, 16, 0.88); color: #6ee7b7; border: 1px solid rgba(52,211,153,0.65);
  font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase;
  pointer-events: none;
}
.world-b-expand-btn {
  position: absolute; top: 6px; right: 6px; width: 28px; height: 28px;
  display: grid; place-items: center; border-radius: 5px;
  border: 1px solid rgba(255,255,255,0.34); background: rgba(8, 12, 22, 0.8);
  color: #f8fafc; font-size: 13px; cursor: pointer; opacity: 0.88;
}
/* A drawn stand-in is no picture: nothing to view larger. */
:has(> .world-b-expand-btn):has([data-world-preview="placeholder"]) > .world-b-expand-btn { display: none; }
@media (pointer: coarse) { .world-b-expand-btn { width: 40px; height: 40px; } }
.world-b-expand-btn:hover, .world-b-expand-btn:focus-visible { opacity: 1; border-color: var(--world-mark); outline: none; }
.world-b-foot {
  display: flex; align-items: center; gap: 6px; padding: 8px 10px;
}
.world-b-visit {
  min-width: 0; flex: 1; padding: 0; border: 0; background: transparent; color: inherit;
  text-align: left; cursor: pointer; display: flex; flex-direction: column; gap: 2px;
}
.world-b-visit:disabled { cursor: default; }
.world-b-title {
  display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;
  font-size: 15px; font-weight: 800; line-height: 1.22;
}
.world-b-meta { font-size: 13px; opacity: 0.84; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* Laptop 1280x720: tighten Oasis vertical rhythm slightly so all 5 destinations stay visible above the fold. */
@media (min-width: 861px) and (max-height: 780px) {
  .world-oasis-list { gap: 6px; }
  .world-menu .world-oasis-card.kit-card { padding: 5px; gap: 8px; }
  .world-oasis-thumb { width: 96px; }
  .world-oasis-desc { font-size: 12.5px; line-height: 1.25; }
  .world-menu-b .world-oasis-go.kit-btn,
  .world-menu-b .world-oasis-soon.kit-chip { height: 30px; min-height: 30px; }
}
@media (max-width: 860px) {
  .world-b-columns { grid-template-columns: minmax(0, 1fr); gap: 12px; }
}
@media (max-width: 700px) {
  .world-menu.world-menu-b.kit-panel { width: auto; }
  /* Equalize outer frame trim on phone so Forged, Parchment 2, Glass, and Terminal align vertically to the pixel. */
  .world-menu.world-menu-b.kit-panel[data-kit-style="forged"] { border-width: 14px 10px 14px 10px; }
  .world-menu.world-menu-b.kit-panel[data-kit-style="parchment"] { padding: 4px 2px; }
  .world-menu-b [data-world-mobile-header] .kit-btn { height: 40px; min-height: 40px !important; padding: 0 14px !important; }
  .world-menu-b .online-scope[data-online-scope="worlds"] { padding: 2px 0 6px; gap: 6px; }
  .world-menu-b .online-scope[data-online-scope="worlds"] .kit-tab { font-size: 11.5px !important; padding: 0 4px !important; }
  .world-menu-b .online-scope[data-online-scope="worlds"] .online-scope-actions .kit-btn { padding: 0 10px !important; font-size: 11px !important; }
  .world-b-current { padding: 7px 8px; gap: 8px; margin-bottom: 8px; }
  .world-b-current-actions { width: 100%; margin-left: 0; }
  .world-menu-b .world-b-put-online.kit-btn { flex: 1; height: 40px; min-height: 40px; }
  .world-oasis-list {
    flex-direction: row; overflow-x: auto; scroll-snap-type: x mandatory;
    padding-bottom: 4px; gap: 8px; scrollbar-width: thin; max-width: 100%;
  }
  .world-menu .world-oasis-card.kit-card {
    flex: 0 0 218px; flex-direction: column; scroll-snap-align: start; gap: 6px; padding: 6px;
  }
  .world-oasis-thumb { width: 100%; aspect-ratio: 16 / 9; }
  .world-oasis-desc { font-size: 12.5px; line-height: 1.26; }
  .world-menu-b .world-oasis-go.kit-btn,
  .world-menu-b .world-oasis-soon.kit-chip { height: 40px; min-height: 40px; min-width: 76px; }
  .world-b-toolbar { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; }
  .world-b-search { min-width: 0; }
  .world-b-search input, .world-b-sort select { height: 40px; }
  .world-menu-b .world-b-toolbar > [data-world-import],
  .world-menu-b .world-b-toolbar > [data-world-new] { height: 40px; min-height: 40px; justify-content: center; }
  .world-b-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 380px) {
  .world-menu-b .online-scope[data-online-scope="worlds"] .kit-tab { font-size: 10.5px !important; }
  .world-menu-b .online-scope[data-online-scope="worlds"] .online-scope-actions .kit-btn { padding: 0 8px !important; font-size: 10.5px !important; }
}
`
