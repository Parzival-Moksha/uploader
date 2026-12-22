'use client'

import { useCallback, type ReactNode } from 'react'
import { OnlineUIProvider, type OnlineUI } from './online-ui'
import { useOnlineUIAdapter } from '@/lib/collab/online-ui-adapter'
import { getOrCreatePresencePlayerId, readStoredPresenceName, visitorDisplayNameForSeed } from '@/lib/multiplayer-identity'

function LocalOnlineUIMount({ children }: { children: ReactNode }) {
  const displayName = useCallback(
    () => readStoredPresenceName() || visitorDisplayNameForSeed(getOrCreatePresencePlayerId()),
    [],
  )
  const ui: OnlineUI = useOnlineUIAdapter(displayName)
  return <OnlineUIProvider value={ui}>{children}</OnlineUIProvider>
}

/**
 * Mounts one persistent OnlineUIProvider above WorldMenu, GameMenu, and MindcraftView on local Oasis pages only.
 * On hosted (demo.04515.xyz) or guest (collab.04515.xyz) pages, leaves the context null so v1 local entry stays hidden.
 */
export function LocalOnlineUIProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  if (!enabled) return <>{children}</>
  return <LocalOnlineUIMount>{children}</LocalOnlineUIMount>
}
