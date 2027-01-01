import type { SpatialWebObject } from '../spatial-web'
import { stationById } from './studio-ids'
import { SHOW_SWITCH_ID } from './shows'

type BoardObject = Pick<SpatialWebObject, 'id' | 'type' | 'action' | 'formId'>

export function isFixedStudioBoard(object: BoardObject) {
  return object.type === 'select' && (object.id === SHOW_SWITCH_ID || !!stationById(object.id))
    || object.type === 'button' && (object.action?.type === 'pick_clip' || object.action?.type === 'studio_make_video')
    || object.type === 'output' && object.formId === 'studio'
}

export function fixedBoardId(objects: readonly BoardObject[], id: string) {
  return objects.some(o => o.id === id && isFixedStudioBoard(o))
}
