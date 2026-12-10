import { carbonWallMissions, type CarbonMission } from './carbon-missions'
import { missionStatus } from './mission-status'
import { MISSION_FACE, MISSION_PANEL, missionPanelScale, type Mission, type MissionPanelLayout } from './village-missions'
import type { Vec3 } from './village-layout'

export const GALLERY_PAGE_SIZE = 12
export const GALLERY_FRAME_WIDTH = MISSION_FACE.width + MISSION_PANEL.border * 2
export const GALLERY_FRAME_HEIGHT = MISSION_FACE.height + MISSION_PANEL.border * 2
const GALLERY_REACH = 3.5

export interface GalleryFrame {
  file: string
  center: Vec3
  rotationY: number
  scale: number
}

/** Use the centre of the view to pick the front of a frame, within walking reach. */
export function galleryFrameUnderLook(frames: GalleryFrame[], eye: Vec3, look: Vec3, actor: Vec3): GalleryFrame | null {
  let nearest: GalleryFrame | null = null
  let nearestT = Infinity
  for (const frame of frames) {
    const [x, y, z] = frame.center
    if (Math.hypot(x - actor[0], z - actor[2]) > GALLERY_REACH) continue
    const nx = Math.sin(frame.rotationY)
    const nz = Math.cos(frame.rotationY)
    const facing = look[0] * nx + look[2] * nz
    if (facing >= -0.0001) continue
    const t = ((x - eye[0]) * nx + (z - eye[2]) * nz) / facing
    if (t <= 0 || t >= nearestT) continue
    const localX = (eye[0] + look[0] * t - x) * nz - (eye[2] + look[2] * t - z) * nx
    const localY = eye[1] + look[1] * t - y
    if (Math.abs(localX) > GALLERY_FRAME_WIDTH * frame.scale / 2 || Math.abs(localY) > GALLERY_FRAME_HEIGHT * frame.scale / 2) continue
    nearest = frame
    nearestT = t
  }
  return nearest
}

export interface GalleryPanel extends MissionPanelLayout {
  lane: 'carbon' | 'silicon'
  mission: Mission
  scale: number
}

export type GalleryCarbonMission = CarbonMission & { pictureUrl?: string | null }

function byPriority(a: Mission, b: Mission): number {
  return (b.priority ?? 0) - (a.priority ?? 0) || a.file.localeCompare(b.file, 'en')
}

export function layoutMindcraftGallery(questions: GalleryCarbonMission[], missions: Mission[], requestedPage = 0) {
  const openQuestions = questions.filter(mission => mission.state === 'open')
  const carbonCovers = new Map(openQuestions.map(mission => [mission.file, mission.pictureUrl]))
  const carbon = carbonWallMissions(openQuestions, openQuestions.length)
    .map(mission => ({ ...mission, pictureUrl: carbonCovers.get(mission.file) ?? null })).sort(byPriority)
  let completed = questions.filter(mission => mission.state === 'answered').length
  const silicon = missions.filter(mission => {
    if (mission.relation?.kind === 'duplicate of' || mission.relation?.kind === 'merged into') return false
    const status = missionStatus({ state: mission.state })
    if (status.kind === 'done') {
      completed++
      return false
    }
    return status.kind === 'active' || status.kind === 'waits' || /^waiting\b/i.test(mission.state)
  }).sort(byPriority)
  const pages = Math.max(1, Math.ceil(Math.max(carbon.length, silicon.length) / GALLERY_PAGE_SIZE))
  const page = Math.max(0, Math.min(Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 0, pages - 1))
  const first = page * GALLERY_PAGE_SIZE
  const panels: GalleryPanel[] = []
  const lanes = [['carbon', carbon], ['silicon', silicon]] as const
  for (const [lane, items] of lanes) {
    const side = lane === 'carbon' ? -1 : 1
    const top = items[0]?.priority ?? 0
    items.slice(first, first + GALLERY_PAGE_SIZE).forEach((mission, index) => {
      panels.push({
        // Carbon and Silicon can have the same file name without sharing an object identity.
        file: `${lane}:${mission.file}`,
        position: [side * 5, 0, 12 - index * 3.85],
        rotationY: -side * Math.PI / 3,
        lift: 0,
        row: index,
        dimmed: false,
        lane,
        mission,
        scale: missionPanelScale(mission.priority, top),
      })
    })
  }
  return { panels, completed, page, pages, carbonCount: carbon.length, siliconCount: silicon.length }
}
