'use client'

import { KitButton, KitDialog } from '@/components/ui-kit'

interface DeleteConfirmModalProps {
  isOpen: boolean
  itemName: string
  placedCount?: number
  /** Number of worlds the asset is placed in (cross-world count) */
  worldCount?: number
  /** Loading state while fetching cross-world usage */
  loadingUsage?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function DeleteConfirmModal({ isOpen, itemName, placedCount, worldCount, loadingUsage, onConfirm, onCancel }: DeleteConfirmModalProps) {
  // Build the placement message
  const total = placedCount ?? 0
  const worlds = worldCount ?? 0
  let placementMsg: string | null = null
  if (loadingUsage) {
    placementMsg = 'Checking usage across worlds...'
  } else if (total > 0) {
    if (worlds > 1) {
      placementMsg = `This asset is placed ${total} time${total > 1 ? 's' : ''} across ${worlds} worlds.`
    } else if (worlds === 1) {
      placementMsg = `This asset is placed ${total} time${total > 1 ? 's' : ''} in this world.`
    } else {
      // Fallback: placedCount without worldCount (legacy)
      placementMsg = `This asset is placed ${total} time${total > 1 ? 's' : ''} in your oasis.`
    }
  }

  // The kit's dialog: Esc, a click outside and the close button all cancel; the red edge marks a destructive choice.
  return (
    <KitDialog
      open={isOpen}
      danger
      title={<>Delete &ldquo;{itemName}&rdquo;?</>}
      onClose={onCancel}
      actions={
        <>
          <KitButton data-kit-autofocus onClick={onCancel}>Cancel</KitButton>
          <KitButton variant="danger" onClick={onConfirm} disabled={loadingUsage}>Delete</KitButton>
        </>
      }
    >
      {placementMsg ? (
        <p data-delete-usage={loadingUsage ? 'loading' : 'placed'}>
          {placementMsg}
          {!loadingUsage && ' Deleting will remove the file permanently.'}
        </p>
      ) : (
        <p>This removes the file permanently.</p>
      )}
    </KitDialog>
  )
}
