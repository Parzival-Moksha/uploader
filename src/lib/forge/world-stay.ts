import { useOasisStore } from '../../store/oasisStore'
import { useCollabSession } from '../collab/collab-session'

/** Which world he stands in, and which visit to it: changes on every way out, also into the loading of another world,
 *  and from one Online World to the next, which can show themselves under the same local id. */
function visitNow() {
  const s = useOasisStore.getState()
  const online = useCollabSession.getState()
  return [s._worldReady, s.isViewMode, s.viewingWorldId, s.activeWorldId, online.role, online.epoch].join('|')
}

/** Watches from now on whether he stays in this visit, and `also` holds: once it broke it stays broken, back again or not. */
export function watchStay(also: () => boolean = () => true) {
  const visit = visitNow()
  const now = () => visitNow() === visit && also()
  let whole = now()
  const look = () => { if (whole) whole = now(); return whole }
  const off = [useOasisStore.subscribe(look), useCollabSession.subscribe(look)]
  return { still: look, stop: () => off.forEach(stop => stop()) }
}
