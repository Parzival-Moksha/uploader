import { guardAgentRoute } from '@/lib/local-request-guard'
import { studioVoiceConfigured } from '@/lib/feature-keys'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const LINE = 'This is how your narration will sound in the Studio.'
const REUSE_MS = 60 * 60 * 1000
const RETRY_MS = 60 * 1000
let preview: { voice: string; createdAt: number; audio: Promise<ArrayBuffer | null> } | undefined
let retryAfter = 0

export async function POST(request: Request): Promise<Response> {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  if (request.headers.get('x-oasis-action') !== 'studio-voice-preview') {
    return new Response('Use the Studio voice preview button.', { status: 400 })
  }
  if (!studioVoiceConfigured(process.env)) return new Response('Set up your Studio voice first.', { status: 409 })
  const voice = process.env.OASIS_STUDIO_VOICE_ID!.trim()
  const key = process.env.ELEVENLABS_API_KEY!.trim()
  const now = Date.now()
  if (!preview || preview.voice !== voice || now - preview.createdAt >= REUSE_MS) {
    if (retryAfter > now) return new Response('Try again in a minute.', { status: 429 })
    retryAfter = now + RETRY_MS
    const audio = fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_22050_32`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: LINE, model_id: 'eleven_multilingual_v2' }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    }).then(response => response.ok ? response.arrayBuffer() : null).catch(() => null)
    preview = { voice, createdAt: now, audio }
  }
  const requested = preview
  const audio = await requested.audio
  if (!audio?.byteLength) {
    if (preview === requested) preview = undefined
    return new Response('The voice preview is unavailable.', { status: 502 })
  }
  return new Response(audio, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } })
}
