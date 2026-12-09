import { upgradeReady, type OasisUpdateStatus } from './oasis-update-client'

/** Read the desktop's cached status only. XR never builds, switches or reloads a copy. */
export function vrUpgradeView(status: OasisUpdateStatus | null): { ready: boolean; label: string } {
  if (!status) return { ready: false, label: 'Status unavailable; check the desktop' }
  const ready = upgradeReady(status)
  if (ready) return { ready: true, label: 'New version ready' }
  switch (status.phase) {
    case 'building': return { ready: false, label: 'New copy is building' }
    case 'proving': return { ready: false, label: 'New copy is being checked' }
    case 'swapping': return { ready: false, label: 'The desktop is switching copies' }
    case 'failed': return { ready: false, label: 'Build stopped; check the desktop' }
    default: return { ready: false, label: 'No new version waiting' }
  }
}
