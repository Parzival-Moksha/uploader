import type { NextRequest } from 'next/server'

const KNOWN_OASIS_HOSTS = new Set([
  '04515.xyz',
  'www.04515.xyz',
  'demo.04515.xyz',
  'forms.04515.xyz',
  'powerpoint.04515.xyz',
  'slides.04515.xyz',
  'collab.04515.xyz',
  '3d.04515.xyz',
])

export function allowlistedOasisHost(raw: string | null | undefined): string | null {
  const first = String(raw || '').split(',')[0]?.trim().toLowerCase() ?? ''
  if (!first) return null
  const withoutPort = first.replace(/:443$/, '')
  const clean = withoutPort.replace(/\.+$/, '')
  return clean && KNOWN_OASIS_HOSTS.has(clean) ? clean : null
}

type RequestLike = Pick<NextRequest, 'headers'> & { nextUrl?: URL; url?: string }

function safeUrl(raw: string | undefined): URL | null {
  if (!raw) return null
  try { return new URL(raw) } catch { return null }
}

export function publicOriginFromRequest(request: RequestLike): string {
  // Trust an allowlisted Oasis subdomain stamped by the doorman in X-Forwarded-Host
  // before falling back to NEXT_PUBLIC_OASIS_URL; spoofed hosts are ignored and fall back.
  const forwardedAllowed = allowlistedOasisHost(request.headers.get('x-forwarded-host'))
  if (forwardedAllowed) return `https://${forwardedAllowed}`

  const configured = process.env.NEXT_PUBLIC_OASIS_URL?.trim()
  if (configured) return configured.replace(/\/+$/, '')

  const url = request.nextUrl ?? safeUrl(request.url)
  const rawProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const host = forwardedHost || request.headers.get('host')?.split(',')[0]?.trim() || url?.host || ''
  if (!host) return ''
  const loopback = host.startsWith('127.0.0.1') || host.startsWith('localhost') || host.startsWith('[::1]')
  const urlProto = url ? url.protocol.replace(/:$/, '') : ''
  const proto = rawProto === 'http' || rawProto === 'https'
    ? (rawProto === 'http' && !loopback ? 'https' : rawProto)
    : (urlProto === 'http' || urlProto === 'https' ? urlProto : (loopback ? 'http' : 'https'))
  return `${proto}://${host}`
}
