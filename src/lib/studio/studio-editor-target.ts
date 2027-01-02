import { Euler, Matrix3, Matrix4, Quaternion, Vector3 } from 'three'

export const STUDIO_RULES_EDITOR_ID = 'studio-rules-editor'
export const STUDIO_RECORDING_TOP = .88
export const STUDIO_RULES_OFFSET = [-2.1, .90, -.37] as const

type Scale = number | readonly number[]
interface Shrine { id: string; type: string; action?: { type: string }; position: readonly number[]; rotation?: readonly number[]; scale?: Scale }
interface Transform { position?: readonly number[]; rotation?: readonly number[]; scale?: Scale }
/** Use the rendered shrine-local Rules placement for the ordinary station crosshair keys. */
export function studioRulesTarget(objects: readonly Shrine[], transforms: Record<string, Transform | undefined>) {
  const shrine = objects.find(object => object.id === 'studio-shrine' && object.type === 'button' && object.action?.type === 'pick_clip')
  if (!shrine) return null
  const position = transforms[shrine.id]?.position ?? shrine.position
  const rotation = transforms[shrine.id]?.rotation ?? shrine.rotation ?? [0, 0, 0]
  const scale = transforms[shrine.id]?.scale ?? shrine.scale ?? 1
  const rawScale = typeof shrine.scale === 'number' ? shrine.scale : shrine.scale?.[0] ?? 1
  const inverse = rawScale > 0 ? 1 / rawScale : 1
  // Match SelectableWrapper's transform and SpatialStudioButton3D's raw-scale cancellation.
  const matrix = new Matrix4().compose(new Vector3(position[0], position[1], position[2]), new Quaternion().setFromEuler(new Euler(rotation[0], rotation[1], rotation[2])), typeof scale === 'number' ? new Vector3(scale, scale, scale) : new Vector3(scale[0], scale[1], scale[2]))
  const centre = new Vector3(STUDIO_RULES_OFFSET[0], STUDIO_RECORDING_TOP - shrine.position[1] + STUDIO_RULES_OFFSET[1], STUDIO_RULES_OFFSET[2]).multiplyScalar(inverse).applyMatrix4(matrix)
  const normal = new Vector3(0, 0, 1).applyNormalMatrix(new Matrix3().getNormalMatrix(matrix))
  const groundLength = Math.hypot(normal.x, normal.z) || 1
  const spot = { id: STUDIO_RULES_EDITOR_ID, x: centre.x, z: centre.z, nx: normal.x / groundLength, nz: normal.z / groundLength }
  const point: [number, number, number] = [centre.x, centre.y, centre.z]
  return { id: STUDIO_RULES_EDITOR_ID, point, spot }
}
