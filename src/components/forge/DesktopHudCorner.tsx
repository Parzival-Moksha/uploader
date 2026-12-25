import type { ReactNode } from 'react'

/** Keep the VR entry and key hints in separate rows, including at narrow window sizes; under the Sign in button where one shows. */
export function DesktopHudCorner({ children }: { children: ReactNode }) {
  return (
    <div data-oasis-hud-corner
      className="pointer-events-none fixed right-2 top-[calc(0.5rem_+_var(--oasis-profile-pill,0px))] z-[calc(var(--z-hud)_+_1)] flex max-w-[calc(100vw-1rem)] flex-col items-end gap-2">
      {children}
    </div>
  )
}
