// ░▒▓ ownLoad: a load that belongs to one owner (one mounted preview), never to a shared cache ▓▒░
// Change Body's live preview (the owner's phone playtest, 14 Dec) loads one whole body per tap. Through useLoader's cache
// a body abandoned mid-load stayed parsed for good, and two previews of the same address shared one scene, so closing one
// freed the other's (Merge Kid, 14 Dec). Each owner loads its own copy here and frees it on release, and a load that
// settles after its owner let go is freed the moment it arrives.

export interface OwnedLoad {
  /** The owner is gone: free what arrived, or free it when it does. Safe to call twice. */
  release(): void
}

export function ownLoad<T>(
  load: () => Promise<T>,
  dispose: (value: T) => void,
  onReady: (value: T) => void,
  onError: (error: unknown) => void,
): OwnedLoad {
  let released = false
  let held: { value: T } | null = null
  let started: Promise<T>
  try {
    started = load()
  } catch (error) {
    started = Promise.reject(error)
  }
  started.then(
    (value) => {
      if (released) { dispose(value); return }
      held = { value }
      onReady(value)
    },
    (error) => { if (!released) onError(error) },
  )
  return {
    release() {
      if (released) return
      released = true
      const was = held
      held = null
      if (was) dispose(was.value)
    },
  }
}
