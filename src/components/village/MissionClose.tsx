'use client'

// The way out of an open mission (the owner, 10 Dec: the small "all missions" button was easy to miss). Closing the
// detail unmounts its timer bar, which stops the look timer; a timer he pressed Start on keeps running.
export function MissionClose({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" data-mindcraft="mission-close" data-tone="stop" className="mc-btn shrink-0 self-start" style={{ width: 'auto', padding: '13px 30px', fontSize: 20 }} onClick={onClose} title="Close this mission">✕ Close</button>
  )
}
