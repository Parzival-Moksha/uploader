import type { ReactNode } from 'react'

/** Keep the VR entry and key hints in separate rows, including at narrow window sizes. */
export function DesktopHudCorner({ children }: { children: ReactNode }) {
  return (
    <div data-oasis-hud-corner
      className="pointer-events-none fixed right-2 top-2 z-[calc(var(--z-hud)_+_1)] flex max-w-[calc(100vw-1rem)] flex-col items-end gap-2">
      {children}
    </div>
  )
}
