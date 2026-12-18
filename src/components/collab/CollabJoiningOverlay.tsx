'use client'

/**
 * A Collab Room guest sees "Joining" until the host's world is in (never the default world that loads under it),
 * then the host's world. If the room refuses or ends before that, the overlay says why and offers nothing else.
 */
import { useCollabSession } from '@/lib/collab/collab-session'

export function CollabJoiningOverlay() {
  const worldIn = useCollabSession(s => s.guestWorldIn)
  const role = useCollabSession(s => s.role)
  const status = useCollabSession(s => s.status)
  const message = useCollabSession(s => s.message)
  if (worldIn) return null
  const failed = role !== 'guest'
  return (
    <div className="fixed inset-0 z-[9000] flex items-center justify-center bg-[#05060a] p-6 text-white" data-collab-joining={failed ? 'failed' : status}>
      <div className="max-w-md text-center">
        <div className="text-[11px] font-black uppercase tracking-[0.24em] text-emerald-200/80">Oasis Collab Room</div>
        <div className="mt-3 text-[20px] font-bold leading-snug">
          {failed ? (message || 'This invite link no longer works. Ask your host for a new one.') : 'Joining the host\u2019s world…'}
        </div>
        {!failed && message && <div className="mt-2 text-[13px] text-white/55">{message}</div>}
      </div>
    </div>
  )
}
