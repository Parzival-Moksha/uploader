// How big a file the Oasis's own upload takes, by kind: read by the route that refuses (api/media/upload) and by the page
// that says it (the drop on the world). They used to be written twice, and the page promised 100 MB where a picture over
// 2 MB was refused. nginx on the deployed host stops at 25 MB (deploy/openclaw.04515.xyz.nginx.conf).
const MB = 1024 * 1024

export const UPLOAD_MAX_BYTES = { image: 2 * MB, audio: 10 * MB, video: 20 * MB } as const

export const uploadMaxMb = (kind: keyof typeof UPLOAD_MAX_BYTES): number => UPLOAD_MAX_BYTES[kind] / MB
