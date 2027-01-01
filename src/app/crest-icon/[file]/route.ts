import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { NextRequest } from 'next/server'
import { isHostedOasis } from '@/lib/oasis-profile'
import { resolveCrestIconFile, resolveFaviconVariant } from '@/lib/favicons'

// Dynamic host-aware 04515 Cyber Crest icon route (/crest-icon/32.png, /crest-icon/favicon.ico, etc.).
// Keeps root src/app/layout.tsx metadata 100% static/cacheable while serving each subdomain's exact
// jewel-tinted Cyber Crest based on the validated Host / X-Forwarded-Host header.
export const dynamic = 'force-dynamic'

const iconCache = new Map<string, Uint8Array>()

function loadPublicAsset(publicPath: string): Uint8Array | null {
  const cached = iconCache.get(publicPath)
  if (cached) return cached
  try {
    const full = join(process.cwd(), 'public', publicPath.replace(/^\//, ''))
    const bytes = new Uint8Array(readFileSync(full))
    iconCache.set(publicPath, bytes)
    return bytes
  } catch {
    return null
  }
}

function respond(request: NextRequest, file: string, headOnly: boolean): Response {
  const rawHost = request.headers.get('x-forwarded-host') || request.headers.get('host')
  const variant = resolveFaviconVariant(rawHost, { hostedDefault: isHostedOasis() })
  const resolved = resolveCrestIconFile(variant, file)
  if (!resolved) {
    return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } })
  }
  const bytes = loadPublicAsset(resolved.publicPath)
  if (!bytes) {
    return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } })
  }
  return new Response(headOnly ? null : Buffer.from(bytes), {
    status: 200,
    headers: {
      'content-type': resolved.contentType,
      'content-length': String(bytes.byteLength),
      'cache-control': 'public, max-age=300',
      vary: 'Host, X-Forwarded-Host',
    },
  })
}

export function GET(request: NextRequest, context: { params: { file: string } }) {
  return respond(request, context.params.file, false)
}

export function HEAD(request: NextRequest, context: { params: { file: string } }) {
  return respond(request, context.params.file, true)
}
