// What a click on a thing brings (the owner, 1 Jan 2027, after watching two newcomers: "first of all getting rid of the
// fucking arrows"). By default a quiet outline and how to grab it. The old way (ring, arrows, and its fields on a double
// click) is one switch in Settings > Controls; a phone keeps it, its bar of tools belongs to it.
import { useOasisStore } from '../../store/oasisStore'
import { isProbablyMobileDevice } from '../mobile-controls'

export const oldHandles = (): boolean => useOasisStore.getState().oldHandles || isProbablyMobileDevice()
export const useOldHandles = (): boolean => useOasisStore(s => s.oldHandles) || isProbablyMobileDevice()
