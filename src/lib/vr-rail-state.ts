import { upgradeReady, type OasisUpdateStatus } from './oasis-update-client'

export interface VrUpgradeView {
  ready: boolean
  label: string
  buttonLabel: string
  sublabel: string
}

/** Read the desktop's cached status only. XR never builds, switches or reloads a copy. */
export function vrUpgradeView(status: OasisUpdateStatus | null): VrUpgradeView {
  if (!status) return { ready: false, label: 'Status unavailable; check the desktop', buttonLabel: 'Update', sublabel: 'check desktop' }
  const ready = upgradeReady(status)
  if (ready) return { ready: true, label: 'Update · ready', buttonLabel: 'Update', sublabel: 'ready' }
  if (status.phase === 'ready' && status.ready) {
    return { ready: false, label: 'Restart · same version', buttonLabel: 'Restart', sublabel: 'same version' }
  }
  switch (status.phase) {
    case 'building': return { ready: false, label: 'Building a new copy', buttonLabel: 'Building', sublabel: 'building' }
    case 'proving': return { ready: false, label: 'New copy is being checked', buttonLabel: 'Building', sublabel: 'checking' }
    case 'swapping': return { ready: false, label: 'Updating on the desktop', buttonLabel: 'Updating', sublabel: 'back in seconds' }
    case 'failed': return { ready: false, label: 'Build failed; check the desktop', buttonLabel: 'Build failed', sublabel: 'check desktop' }
    default: {
      const count = status.newer?.count ?? 0
      if (count > 0 && !status.busy) {
        return { ready: false, label: `Build · ${count} newer`, buttonLabel: 'Build', sublabel: `${count} newer` }
      }
      return { ready: false, label: 'No update waiting', buttonLabel: 'Update', sublabel: 'up to date' }
    }
  }
}
