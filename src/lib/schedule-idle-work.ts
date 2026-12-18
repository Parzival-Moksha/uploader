export function scheduleIdleWork(work: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const idleWindow = window as Window & {
    requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number
    cancelIdleCallback?: (handle: number) => void
  }
  if (idleWindow.requestIdleCallback) {
    const handle = idleWindow.requestIdleCallback(work, { timeout: 1200 })
    return () => idleWindow.cancelIdleCallback?.(handle)
  }
  const timeout = window.setTimeout(work, 350)
  return () => window.clearTimeout(timeout)
}
