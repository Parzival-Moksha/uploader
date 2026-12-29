'use client'

// The bar over the writing box of an agent he stopped while its app was opening: the messages that were kept, and the
// button that drops them. From the UI kit, so it wears the theme in use (Merge Kid, 25 Dec).

import { KitCard, KitChip } from '@/components/ui-kit'

export function HeldWaitingBar({ count, dropping, onDrop }: { count: number; dropping: boolean; onDrop: () => void }) {
  return (
    <KitCard data-held-waiting className="text-[11px] leading-snug">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 flex-1 basis-40">{count === 1 ? '1 message kept after Stop: sends with your next word or move.' : `${count} messages kept after Stop: send with your next word or move.`}</span>
        <KitChip tone="danger" data-drop-waiting disabled={dropping} onClick={onDrop}>
          {dropping ? 'Dropping…' : count === 1 ? 'Drop message' : 'Drop all'}
        </KitChip>
      </div>
    </KitCard>
  )
}
