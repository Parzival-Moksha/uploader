import { afterWorldWalkable } from '../world-walkable'

/** Keep crafted material pictures off the first-load connection; the existing coloured geometry is already walkable. */
export function loadCraftAfterWalkable<T>(load: () => Promise<T>, apply: (value: T) => void): () => void {
  let active = true
  afterWorldWalkable(() => {
    if (!active) return
    void load().then(value => { if (active) apply(value) })
  })
  return () => { active = false }
}
