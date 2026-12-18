'use client'

// The bodies to wear, right inside the Character menu (the owner, 15 Dec, on the demo: the right side was empty, and
// "the avatar thumbnail grid" is what he wants to see there). One click wears a body; the full Avatar Picker (its big
// preview, animations, voices) is one button away, and stays the only way on a phone. Fluid width: as many columns as
// fit, so a wide window shows many bodies and a narrow one a few. Owned by Hipster.

import { KitButton, KitCard } from '../ui-kit'
import { avatarUrlOf, isSameAvatarUrl, useAvatarList, type AvatarEntry, type AvatarListStatus } from '../forge/AvatarGallery'

const TILE_MIN_PX = 104

export interface AvatarGridList { avatars: AvatarEntry[]; thumbUrl: (avatar: AvatarEntry) => string | null; status: AvatarListStatus; retry: () => void }

interface GridProps {
  currentAvatarUrl: string | null
  /** The same function the Avatar Picker calls with the body's address. */
  onSelect: (avatarUrl: string) => void
  onOpenPicker: () => void
}

export function CharacterAvatarGrid(props: GridProps) {
  return <AvatarGridView {...props} list={useAvatarList()} />
}

/** The grid itself, given its list (so every state can be shown and tested). */
export function AvatarGridView({ currentAvatarUrl, onSelect, onOpenPicker, list }: GridProps & { list: AvatarGridList }) {
  const { avatars, thumbUrl, status, retry } = list
  return (
    <KitCard className="flex h-full min-h-[320px] flex-col !p-3" data-character-avatar-grid>
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
        <div className="text-[12px] font-bold uppercase tracking-[0.12em] opacity-80">Choose your body</div>
        <KitButton onClick={onOpenPicker} title="The big preview, with animations and voices">Open the picker</KitButton>
      </div>
      <div
        className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto pr-1"
        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${TILE_MIN_PX}px, 1fr))` }}
      >
        {status === 'loading' && <div className="col-span-full p-4 text-center text-[13px] opacity-70" data-avatar-grid-state="loading">Looking for bodies…</div>}
        {status === 'failed' && (
          <div className="col-span-full flex flex-col items-center gap-2 p-4 text-center text-[13px]" role="alert" data-avatar-grid-state="failed">
            <span className="opacity-80">The list of bodies could not be read.</span>
            <KitButton onClick={retry}>Try again</KitButton>
          </div>
        )}
        {avatars.map(avatar => {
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
