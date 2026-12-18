'use client'

/**
 * The collab site without an invite (collab.04515.xyz, any path): one plain card and nothing else. No world, no spells,
 * no first quests, no New world, no share link, no chat, no room count or list, and no request that depends on a room
 * (Hacker's unlisted-room boundary, 18 Dec: a stranger is never dropped into anybody's room).
 */
export function CollabInviteCard() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#05060a] p-6 text-white" data-collab-invite-card>
      <div className="max-w-md rounded-xl border border-white/10 bg-white/[0.04] px-6 py-7 text-center shadow-2xl">
        <div className="text-[11px] font-black uppercase tracking-[0.24em] text-emerald-200/80">Oasis Collab Room</div>
        <div className="mt-3 text-[20px] font-bold leading-snug">Ask your host for an invite link or scan the QR</div>
        <div className="mt-3 text-[13px] leading-relaxed text-white/55">
          A room opens only from its invite. The host finds it in their Oasis: World menu, Go Online.
        </div>
      </div>
    </div>
  )
}
