import type { NextRequest } from 'next/server'
import { isHostedOasis } from '@/lib/oasis-profile'
import { buildManifestForVariant, resolveFaviconVariant } from '@/lib/favicons'

// Dynamic host-aware Web App Manifest (/manifest.webmanifest): serves each Oasis host's
// color-tinted 04515 Cyber Crest icons (48, 192, 512, plus maskable for local install) so
// browser installs and Meta Quest PWAs wear the exact variant for their subdomain.
export const dynamic = 'force-dynamic'

export function GET(request: NextRequest) {
  const rawHost = request.headers.get('x-forwarded-host') || request.headers.get('host')
  const variant = resolveFaviconVariant(rawHost, { hostedDefault: isHostedOasis() })
  const manifest = buildManifestForVariant(variant)
  return new Response(JSON.stringify(manifest), {
    status: 200,
    headers: {
      'content-type': 'application/manifest+json; charset=utf-8',
      'cache-control': 'public, max-age=300',
      vary: 'Host, X-Forwarded-Host',
    },
  })
}
