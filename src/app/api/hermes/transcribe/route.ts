import type { NextRequest } from 'next/server'
import { handleVoiceTranscriptionGet, handleVoiceTranscriptionPost } from '@/lib/voice/transcription-route'
import { guardLocalCopyAgentRoute } from '@/lib/local-request-guard'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const denied = guardLocalCopyAgentRoute(request)
  if (denied) return denied
  return handleVoiceTranscriptionGet(request)
}

export async function POST(request: NextRequest) {
  const denied = guardLocalCopyAgentRoute(request)
  if (denied) return denied
  return handleVoiceTranscriptionPost(request)
}
