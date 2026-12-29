// Tell the player where the finished craft stands without taking control of the view.
import { getCameraSnapshot } from '../camera-bridge'

type Vec3 = readonly [number, number, number]

/** Where `target` lies for someone who looks along `forward` from `from`: plain words, on the ground plane. */
export function whereInView(target: Vec3, from: Vec3, forward: Vec3): 'in front of you' | 'to your left' | 'to your right' | 'behind you' {
  const dx = target[0] - from[0], dz = target[2] - from[2]
  const ahead = dx * forward[0] + dz * forward[2]
  const right = dz * forward[0] - dx * forward[2]
  const angle = Math.atan2(right, ahead)
  if (Math.abs(angle) < Math.PI / 7) return 'in front of you'
  if (Math.abs(angle) > (Math.PI * 3) / 4) return 'behind you'
  return angle > 0 ? 'to your right' : 'to your left'
}

export function craftDoneLine(name: string, where: string): string {
  const said = name.trim() && name !== 'Unnamed Scene' ? name.trim() : 'What you asked for'
  return `${said} is ready, ${where}.`
}

/** The craft ended with something standing at `at` (its foot). Returns the line to show. */
export function showCraftDone(name: string, at: Vec3): string {
  const camera = getCameraSnapshot()
  if (!camera) return craftDoneLine(name, 'close to you')
  return craftDoneLine(name, whereInView(at, camera.position, camera.forward))
}
