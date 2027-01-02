// How big a file the Oasis's own upload takes, by kind: read by the route that refuses (api/media/upload) and by the page
// that says it (the drop on the world). They used to be written twice, and the page promised 100 MB where a picture over
// 2 MB was refused. nginx on the deployed host stops at 25 MB (deploy/openclaw.04515.xyz.nginx.conf).
import { isHostedBuild } from '../hosted-build'

const MB = 1024 * 1024

export const UPLOAD_MAX_BYTES = { image: 2 * MB, audio: 10 * MB, video: 20 * MB } as const

/** What the deployed Oasis's own door takes for a picture (scripts/demo/uploads.mjs UPLOAD_CAPS; a test holds the two together). */
export const DEMO_PICTURE_MAX_BYTES = 5 * MB

/**
 * On his own Oasis a video goes up in pieces straight to the disk (api/media/upload/part), so it may be far bigger: 20 MB
 * was the size of a form post held in memory, and his clips are larger (the owner's deck, 1 Jan 2027). The deployed one keeps 20.
 */
export const OWN_VIDEO_MAX_BYTES = 2000 * MB
/** One piece. Next holds each request in memory before a route reads it, so a piece stays small. */
export const UPLOAD_PIECE_BYTES = 8 * MB

/** The most bytes of this kind the page may send from here. */
export const uploadMaxBytes = (kind: keyof typeof UPLOAD_MAX_BYTES): number =>
  kind === 'video' && !isHostedBuild() ? OWN_VIDEO_MAX_BYTES : UPLOAD_MAX_BYTES[kind]

export const uploadMaxMb = (kind: keyof typeof UPLOAD_MAX_BYTES): number => uploadMaxBytes(kind) / MB
