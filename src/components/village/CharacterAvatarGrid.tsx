'use client'

// The bodies to wear, right inside the Character menu (the owner, 15 Dec, on the demo: the right side was empty, and
// "the avatar thumbnail grid" is what he wants to see there). One click wears a body; the full Avatar Picker (its big
// preview, animations, voices) is one button away, and stays the only way on a phone. Fluid width: as many columns as
// fit, so a wide window shows many bodies and a narrow one a few. Owned by Hipster.

import { KitButton, KitCard } from '../ui-kit'
import { avatarUrlOf, isSameAvatarUrl, useAvatarList, type AvatarEntry, type AvatarListStatus } from '../forge/AvatarGallery'

const TILE_MIN_PX = 104
const COMPACT_LIMIT = 6

/**
 * Curated quick-pick bodies for phones (Anorakdev, 28 Dec): six distinct, short-named characters
 * that make a family laugh instead of look-alike VIPE heroes. Falls back cleanly to catalog order
 * if any file is absent.
 */
export const PHONE_QUICK_AVATAR_FILES = [
  'Mushy.vrm',
  'CoolAlien.vrm',
  'Witch.vrm',
  'LilShark.vrm',
  'CoolCow.vrm',
  'Froggy.vrm',
  'Cookieman.vrm',
  'CoolCyclops.vrm',
  'UnicornPerson.vrm',
  'Dracula.vrm',
] as const

export interface AvatarGridList { avatars: AvatarEntry[]; thumbUrl: (avatar: AvatarEntry) => string | null; status: AvatarListStatus; retry: () => void }

interface GridProps {
  currentAvatarUrl: string | null
  /** The same function the Avatar Picker calls with the body's address. */
  onSelect: (avatarUrl: string) => void
  onOpenPicker: () => void
  /** Phone layout: compact 3-column grid (6 quick picks, no nested vertical scroll trap) + button to open all bodies. */
  compact?: boolean
}

export function CharacterAvatarGrid(props: GridProps) {
  return <AvatarGridView {...props} list={useAvatarList()} />
}

/** Pick up to COMPACT_LIMIT fun, distinct avatars for the phone quick-pick grid, keeping the currently worn body in view. */
export function compactAvatarSlice(avatars: readonly AvatarEntry[], currentAvatarUrl: string | null): AvatarEntry[] {
  if (avatars.length <= COMPACT_LIMIT) return [...avatars]
  const byFile = new Map(avatars.map(avatar => [avatar.file.toLowerCase(), avatar]))
  const picked: AvatarEntry[] = []
  const seen = new Set<AvatarEntry>()
  for (const file of PHONE_QUICK_AVATAR_FILES) {
    const match = byFile.get(file.toLowerCase())
    if (match && !seen.has(match)) {
      picked.push(match)
      seen.add(match)
      if (picked.length >= COMPACT_LIMIT) break
    }
  }
  for (const avatar of avatars) {
    if (picked.length >= COMPACT_LIMIT) break
    if (!seen.has(avatar)) {
      picked.push(avatar)
      seen.add(avatar)
    }
  }
  const worn = avatars.find(avatar => isSameAvatarUrl(currentAvatarUrl, avatar))
  if (!worn || seen.has(worn)) return picked
  return [worn, ...picked.slice(0, COMPACT_LIMIT - 1)]
}

/** The grid itself, given its list (so every state can be shown and tested). */
export function AvatarGridView({ currentAvatarUrl, onSelect, onOpenPicker, compact = false, list }: GridProps & { list: AvatarGridList }) {
  const { avatars, thumbUrl, status, retry } = list
  const shown = compact ? compactAvatarSlice(avatars, currentAvatarUrl) : avatars
  return (
    <KitCard className={`flex flex-col ${compact ? '!p-2.5' : 'h-full min-h-[320px] !p-3'}`} data-character-avatar-grid={compact ? 'compact' : ''}>
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
        <div className="text-[12px] font-bold uppercase tracking-[0.12em] opacity-80">Choose your body</div>
        <KitButton onClick={onOpenPicker} title="The big preview, with animations and voices">
          {compact && avatars.length > COMPACT_LIMIT ? `All ${avatars.length} bodies` : 'Open the picker'}
        </KitButton>
      </div>
      <div
        className={`grid content-start gap-2 ${compact ? 'grid-cols-3' : 'min-h-0 flex-1 overflow-y-auto pr-1'}`}
        style={compact ? undefined : { gridTemplateColumns: `repeat(auto-fill, minmax(${TILE_MIN_PX}px, 1fr))` }}
      >
        {status === 'loading' && <div className="col-span-full p-4 text-center text-[13px] opacity-70" data-avatar-grid-state="loading">Looking for bodies…</div>}
        {status === 'failed' && (
          <div className="col-span-full flex flex-col items-center gap-2 p-4 text-center text-[13px]" role="alert" data-avatar-grid-state="failed">
            <span className="opacity-80">The list of bodies could not be read.</span>
            <KitButton onClick={retry}>Try again</KitButton>
          </div>
        )}
        {shown.map(avatar => {
          const worn = isSameAvatarUrl(currentAvatarUrl, avatar)
          const thumb = thumbUrl(avatar)
          return (
            <button
              key={avatar.id}
              type="button"
              title={worn ? `${avatar.name} (you wear this)` : `Wear ${avatar.name}`}
              aria-pressed={worn}
              data-avatar-grid-tile={avatar.id}
              onClick={() => { if (!worn) onSelect(avatarUrlOf(avatar)) }}
              className="flex min-w-0 flex-col gap-1 rounded-lg p-1.5 text-left transition-transform hover:scale-[1.04]"
              style={{
                background: worn ? 'rgba(34,197,94,0.16)' : 'rgba(255,255,255,0.04)',
                border: `1px solid ${worn ? 'rgba(34,197,94,0.6)' : 'rgba(255,255,255,0.1)'}`,
                cursor: worn ? 'default' : 'pointer',
              }}
            >
              <span className="relative block aspect-square w-full overflow-hidden rounded-md" style={{ background: '#1d1b27' }}>
                {thumb
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={thumb} alt="" loading="lazy" className="h-full w-full object-cover" />
                  : <span className="flex h-full w-full items-center justify-center text-[22px] opacity-50">{'\u{1F9D1}'}</span>}
              </span>
              <span className="truncate text-[11px] font-bold" style={{ color: worn ? '#86efac' : '#cbd5e1' }}>{avatar.name}</span>
            </button>
          )
        })}
      </div>
    </KitCard>
  )
}
