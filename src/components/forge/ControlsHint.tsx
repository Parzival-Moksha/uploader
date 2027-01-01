'use client'

// Left-drag on empty ground now turns the camera directly (free-mouse-turn.ts), so trackpad and mouse players
// no longer need a warning toast when dragging on empty ground. Kept mounted as a clean no-op for compatibility.
export function ControlsHint({ hosted: _hosted }: { hosted: boolean }) {
  return null
}
