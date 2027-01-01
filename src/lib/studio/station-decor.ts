import { STATION_CONTROLS } from './station-skills'

interface Piece { type: string; position: readonly number[]; scale: readonly number[]; text?: string }

// Saved Studios have a separate lamp (including its two pools of light) beside each board.
// Recognize the original assembly, not every light, sphere or box somebody has added since.
const lamp = [
  ['cylinder', 0.046, 1.9], ['cylinder', 0.05, 1], ['cylinder', 0.05, 0.42],
  ['cylinder', 0.68, 0.07], ['cylinder', 1.3, 0.24], ['cylinder', 1.39, 0.1],
  ['sphere', 1.58, 0.4], ['cone', 1.83, 0.32], ['sphere', 1.93, 0.06],
] as const

/** The legacy built-in speaker station. Other Studio objects keep their saved positions. */
export function isRetiredSpeakerStation(object: { id?: string; name?: string; catalogId?: string }): boolean {
  return object.id === 'studio-diarization' || object.id === 'studio-scene-diarization'
    || object.id === 'studio-art-diarization' || object.name === 'Studio · Diarization'
    || object.catalogId === 'studio_diarization_machine'
}

/** Use the very same pieces for drawing, walking and the room camera. Never mutate the save. */
export function visibleStationPieces<T extends Piece>(scene: { name?: string; objects: T[] }): T[] {
  if (isRetiredSpeakerStation(scene)) return []
  const pieces = scene.objects || []
  const station = scene.name && STATION_CONTROLS[scene.name]
  if (!station || !pieces.length) return pieces
  const x = pieces[0]?.position?.[0]
  const hasLamp = (x === 2.75 || x === 1.85) && lamp.every(([type, y, width], i) => {
    const p = pieces[i]
    return p?.type === type && p.position?.[0] === x && p.position[1] === y && p.position[2] === 0.9 && p.scale?.[0] === width
  })
  const rest = hasLamp ? pieces.slice(lamp.length) : pieces
  // The obsolete mute movie had a dedicated stage, frame and caption behind it.
  if (station === 'studio-pacing' && rest[8]?.text === 'Same clip, gaps cut tighter' &&
      rest[0]?.scale?.[0] === 3.8 && rest[1]?.scale?.[1] === 2.8 &&
      rest.slice(0, 8).every(p => p?.type === 'box' && Array.isArray(p.position) && p.position[2] >= -0.78 && p.position[2] <= -0.7)) {
    return rest.slice(9)
  }
  return rest
}

export function isOldPacingPreview(p: { id: string; videoUrl?: string | null }): boolean {
  return /^studio-preview-pacing(?:-\d+)?$/.test(p.id) && p.videoUrl === '/studio-pack/pacing-demo/pacing.mp4'
}
