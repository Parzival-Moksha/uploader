import type { PictureView } from './present-frame'

export type SlideStepDirector = (
  base: PictureView,
  from: PictureView,
  to: PictureView,
  progress: number,
  id: string,
  direction: 1 | -1,
) => PictureView

let director: SlideStepDirector | undefined

/** The mounted effects layer can shape the flight between the two framed stops. */
export function registerSlideStepDirector(next: SlideStepDirector): () => void {
  director = next
  return () => { if (director === next) director = undefined }
}

/** The stage owns framing at both ends, including retargets. */
export const directSlideStep: SlideStepDirector = (base, from, to, progress, id, direction) =>
  director && progress > 0 && progress < 1 ? director(base, from, to, progress, id, direction) : base
