import { useOasisStore } from '../../store/oasisStore'
import { objectRecord, storedPlace } from './object-record'
import { watchStay } from './world-stay'

/**
 * One drag of a thing by the gizmo, and its one undo step. It belongs to the thing and the visit it began with: once he
 * has left that world, or the thing was gone for a moment, its end writes nothing, also when the next world holds a
 * thing with the same id. An agent may change the world meanwhile (the page then reads it again in place): what it did
 * elsewhere stays and does not end the drag; if it moved this very thing, its place wins. (Found by Merge Kid.)
 */
export function beginTransformDrag(id: string) {
  const place = storedPlace(useOasisStore.getState(), id)
  const stay = watchStay(() => Boolean(objectRecord(useOasisStore.getState(), id)))
  let ended = false
  // Open during the drag, so that nothing else takes hold of a thing meanwhile.
  useOasisStore.getState().beginUndoBatch('Transform', 'T')
  const batch = useOasisStore.getState()._undoBatch
  return {
    /** `write` puts the new place in the world, once, if the drag still belongs there. Otherwise nothing is written:
     *  'gone' with the visit or the thing, or 'theirs' when somebody else moved the thing meanwhile. */
    end(write: () => void): 'written' | 'theirs' | 'gone' {
      if (ended) return 'gone'
      ended = true
      stay.stop()
      const s = useOasisStore.getState()
      const theirs = storedPlace(s, id) !== place
      const own = !s._undoBatch || s._undoBatch === batch
      if (!stay.still() || theirs) {
        if (own) useOasisStore.setState({ _undoBatch: null })
        return stay.still() ? 'theirs' : 'gone'
      }
      // The step is taken now and closed at once: it holds this move and nothing that changed during the drag.
      if (own) s.beginUndoBatch('Transform', 'T')
      write()
      if (own) s.commitUndoBatch()
      return 'written'
    },
  }
}
