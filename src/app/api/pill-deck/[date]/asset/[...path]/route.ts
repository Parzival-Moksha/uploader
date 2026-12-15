// ░▒▓ THE 3D PILL DECK — a harvested picture of one issue (page shots, tweet avatars and media, the leads' art) ▓▒░
// Local only, like the deck itself. Only plain image names inside the harvest's own folders (resolvePillAsset). Page
// shots are 2880 px wide: ?w= gives a smaller WebP (sharp) so thirty cards do not decode 30 MB images each.

import { readFile } from 'node:fs/promises'
import { NextResponse } from 'next/server'
import sharp from 'sharp'
import { checkAgentRequest } from '@/lib/local-request-guard'
import { pillAssetType, resolvePillAsset } from '@/lib/pill-deck/deck-server'

export const dynamic = 'force-dynamic'

const WIDTHS = new Set([160, 480, 960, 1440])

export async function GET(request: Request, { params }: { params: { date: string; path: string[] } }) {
  const denied = checkAgentRequest(request)
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status })
  const asset = (params.path || []).map(part => decodeURIComponent(part)).join('/')
  const file = await resolvePillAsset(params.date, asset)
  if (!file) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const w = Number(new URL(request.url).searchParams.get('w'))
  try {
    const raw = await readFile(file)
    const body = WIDTHS.has(w)
      ? await sharp(raw, { animated: false }).resize({ width: w, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()
      : raw
    return new NextResponse(new Uint8Array(body), {
      headers: {
        'Content-Type': WIDTHS.has(w) ? 'image/webp' : pillAssetType(file),
        'Content-Length': String(body.byteLength),
        'Cache-Control': 'private, max-age=3600',
      },
    })
  } catch {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
}
