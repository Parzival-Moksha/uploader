import { headerValue } from '../../../packages/oasis-agent-engine/src/mission-thread.js'
import { carbonWallMissions, type CarbonMission } from './carbon-missions'
import { missionStatus } from './mission-status'
import { MISSION_FACE, MISSION_PANEL, missionPanelScale, type Mission, type MissionPanelLayout } from './village-missions'
import type { Vec3 } from './village-layout'

export const MINDCRAFT_GALLERY_WORLD_ID = 'world-1796911550839-8drf'
export const GALLERY_PAGE_SIZE = 12
export const GALLERY_FRAME_WIDTH = MISSION_FACE.width + MISSION_PANEL.border * 2
export const GALLERY_FRAME_HEIGHT = MISSION_FACE.height + MISSION_PANEL.border * 2
const GALLERY_REACH = 3.5
const GALLERY_DEPARTURE_SECONDS = 2

export function galleryDeparturePose(elapsedSeconds: number) {
  const t = Math.max(0, Math.min(elapsedSeconds, GALLERY_DEPARTURE_SECONDS))
  return { lift: 0.5 * t * t, opacity: 1 - t / GALLERY_DEPARTURE_SECONDS }
}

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
  asker: string
  mission: Mission
  scale: number
}

export type GalleryCarbonMission = CarbonMission & { pictureUrl?: string | null; picturePreviewUrl?: string | null }

/** Only visible missions whose persisted state has completed or moved to the agents take flight. */
export function galleryDepartingFrames(
  visible: Pick<GalleryPanel, 'file'>[],
  carbon: GalleryCarbonMission[],
  silicon: Mission[],
): Set<string> {
  const departing = new Set([
    ...carbon.filter(mission => mission.state === 'answered' || (mission.state === 'open' && mission.holder === 'silicon'))
      .map(mission => `carbon:${mission.file}`),
    ...silicon.filter(mission => missionStatus({ state: mission.state }).kind === 'done')
      .map(mission => `silicon:${mission.file}`),
  ])
  return new Set(visible.filter(panel => departing.has(panel.file)).map(panel => panel.file))
}

/** The gallery keeps every word. An unusually wide word gets its own fitted line. */
export function galleryTitleLines(title: string, width: number, measure: (line: string) => number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of title.trim().split(/\s+/).filter(Boolean)) {
    const next = line ? line + ' ' + word : word
    if (line && measure(next) > width) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }
  if (line) lines.push(line)
  return lines
}

function byPriority(a: Mission, b: Mission): number {
  return (b.priority ?? 0) - (a.priority ?? 0) || a.file.localeCompare(b.file, 'en')
}

export function layoutMindcraftGallery(questions: GalleryCarbonMission[], missions: Mission[], requestedPage = 0) {
  const openQuestions = questions.filter(mission => mission.state === 'open' && mission.holder !== 'silicon')
  const questionsByFile = new Map(openQuestions.map(mission => [mission.file, mission]))
  const carbon = carbonWallMissions(openQuestions, openQuestions.length)
    .map(mission => {
      const question = questionsByFile.get(mission.file)
      return { ...mission, pictureUrl: question?.picturePreviewUrl ?? question?.pictureUrl ?? null }
    }).sort(byPriority)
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
        rotationY: -side * Math.PI / 4,
        lift: 0,
        row: index,
        dimmed: false,
        lane,
        asker: lane === 'carbon' ? questionsByFile.get(mission.file)?.by || '' : headerValue(mission.markdown, 'by'),
        mission,
        scale: missionPanelScale(mission.priority, top),
      })
    })
  }
  return { panels, completed, page, pages, carbonCount: carbon.length, siliconCount: silicon.length }
}
