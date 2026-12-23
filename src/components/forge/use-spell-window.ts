// A spell's window and the Escape key, the same for every spell (the owner, 22 Dec: the Lights window could not be closed).
//
// Each window used to listen for Escape by itself. Its close was a new function on every render, so the listener was taken off and put
// back whenever Scene rendered; when an earlier listener of the SAME key changed the store (a selected light let go, a camera state left),
// React rendered between the two and the window's listener was gone for that press. Now the one Escape order (lib/ui-kit/layers.ts) closes
// it: heard first, read through a ref, topmost first.
import { useEffect, useRef } from 'react'
import { useLayer, isWritingTarget, type UiLayer } from '@/lib/ui-kit/layers'
import { useOasisStore } from '@/store/oasisStore'

/** Registers the window (id = its data-menu-portal) while it is open; returns its z-index in its layer. */
export function useSpellWindow(id: string, layer: UiLayer, isOpen: boolean, onClose: () => void): number {
  // A ghost waiting for its click is in front of its window: that Escape cancels the ghost, the next one closes the window.
  const ghost = useOasisStore(s => Boolean(s.placementPending))
  const z = useLayer(id, layer, isOpen, ghost ? undefined : onClose)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!isOpen) return
    return watchWritingEscape(window, useOasisStore, id, () => closeRef.current())
  }, [id, isOpen])
  return z
}

interface GhostStore {
  getState: () => { placementPending: unknown }
  subscribe: (listener: (state: { placementPending: unknown }, prev: { placementPending: unknown }) => void) => () => void
}

/**
 * Escape while writing in this window's own field (a prompt) closes it too, unless the field used the key. The ghost still goes first, for
 * the whole key press: when another listener of this same key has just cancelled it, the press is spent (Merge Kid, 22 Dec), so the store
 * tells when the ghost went and that is compared with when the key was pressed. Returns the function that stops it.
 */
export function watchWritingEscape(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>, store: GhostStore, id: string, close: () => void): () => void {
  let ghostGoneAt = -Infinity
  const unsubscribe = store.subscribe((state, prev) => { if (prev.placementPending && !state.placementPending) ghostGoneAt = performance.now() })
  const onKeyDown = (e: Event) => {
    const event = e as KeyboardEvent
    if (event.key !== 'Escape' || event.repeat || event.defaultPrevented || !isWritingTarget(event.target)) return
    if (store.getState().placementPending || ghostGoneAt >= event.timeStamp) return
    if (!(event.target as Element).closest?.(`[data-menu-portal="${id}"]`)) return
    event.stopPropagation()
    close()
  }
  target.addEventListener('keydown', onKeyDown)
  return () => { unsubscribe(); target.removeEventListener('keydown', onKeyDown) }
}
