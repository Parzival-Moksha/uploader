'use client'

// X leaves only the view. A started clock and the draft both outlive it.
export function MissionClose({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" data-mindcraft="mission-close" data-tone="stop" className="mc-btn shrink-0" style={{ width: 'auto', padding: '10px 15px' }} onClick={onClose} aria-label="Leave mission" title="Leave mission and keep your draft">✕</button>
  )
}
