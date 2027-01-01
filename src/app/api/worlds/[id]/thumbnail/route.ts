import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { checkAgentRequest } from '@/lib/local-request-guard'
import { getOasisMode, getRequiredOasisUserId } from '@/lib/session'
import { canEditWorldSettings } from '@/lib/forge/world-access'
import { decodeJpegDataUrl, isJpegBytes, isSafeWorldThumbId, LOCAL_WORLD_THUMB_MAX_BYTES } from '@/lib/forge/world-thumbnail-file'
import { readLocalWorldThumbnail, writeLocalWorldThumbnail } from '@/lib/forge/world-thumbnail-store'
import { withWorldMutationLock } from '@/lib/world-mutation-lock'

type RouteContext = { params: Promise<{ id: string }> }

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Saves are numbered as they arrive. `saved`: per world, the number of the last picture the player asked for. */
const held = globalThis as typeof globalThis & { __oasisWorldPictureOrder?: { last: number; saved: Map<string, number> } }
const order = held.__oasisWorldPictureOrder ??= { last: 0, saved: new Map() }

function localOwnerGate(request: Request): { ok: true; userId: string } | { ok: false; response: NextResponse } {
  const denied = checkAgentRequest(request)
  if (denied) {
    return { ok: false, response: NextResponse.json({ error: denied.error }, { status: denied.status }) }
  }
  if (getOasisMode() !== 'local') {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Local world thumbnails are only available on a local Oasis install.' }, { status: 403 }),
    }
  }
  const userId = getRequiredOasisUserId(request)
  if (!userId) {
    return { ok: false, response: NextResponse.json({ error: 'oasis_session cookie required' }, { status: 401 }) }
  }
  return { ok: true, userId }
}

async function assertOwnedLocalWorld(worldId: string, userId: string): Promise<NextResponse | null> {
  const world = await prisma.world.findFirst({
    where: { id: worldId },
    select: { id: true, userId: true },
  })
  if (!world) {
    return NextResponse.json({ error: 'World not found' }, { status: 404 })
  }
  // The rule of the world's own settings: on this PC every world is the player's, also one made under an older account
  // name. A hosted Oasis never comes this far (localOwnerGate), and there the same rule lets only the owner through.
  if (!canEditWorldSettings({ userId, mode: getOasisMode() }, world)) {
    return NextResponse.json({ error: 'Only the owner of this world can access its thumbnail.' }, { status: 403 })
  }
  return null
}

export async function GET(request: Request, context: RouteContext) {
  const gate = localOwnerGate(request)
  if (!gate.ok) return gate.response

  const { id } = await context.params
  if (!isSafeWorldThumbId(id)) {
    return NextResponse.json({ error: 'Invalid world id' }, { status: 400 })
  }

  const denied = await assertOwnedLocalWorld(id, gate.userId)
  if (denied) return denied

  const bytes = await readLocalWorldThumbnail(id)
  if (!bytes) {
    return NextResponse.json({ error: 'Thumbnail not found' }, { status: 404 })
  }

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'content-type': 'image/jpeg',
      'cache-control': 'private, no-cache',
      'x-content-type-options': 'nosniff',
    },
  })
}

export async function PUT(request: Request, context: RouteContext) {
  const turn = ++order.last
  const gate = localOwnerGate(request)
  if (!gate.ok) return gate.response

  const { id } = await context.params
  if (!isSafeWorldThumbId(id)) {
    return NextResponse.json({ error: 'Invalid world id' }, { status: 400 })
  }

  const denied = await assertOwnedLocalWorld(id, gate.userId)
  if (denied) return denied

  const contentType = (request.headers.get('content-type') || '').toLowerCase()
  const declared = Number(request.headers.get('content-length') || 0)
  // Allow base64 overhead when wrapped in JSON; exact byte cap enforced after decoding.
  const maxBodyBytes = contentType.includes('application/json')
    ? Math.ceil((LOCAL_WORLD_THUMB_MAX_BYTES * 4) / 3) + 256
    : LOCAL_WORLD_THUMB_MAX_BYTES
  if (Number.isFinite(declared) && declared > maxBodyBytes) {
    return NextResponse.json({ error: 'Thumbnail exceeds size limit' }, { status: 413 })
  }

  let bytes: Uint8Array | null = null
  if (contentType.includes('application/json')) {
    const rawText = await request.text().catch(() => '')
    if (!rawText || rawText.length > maxBodyBytes) {
      return NextResponse.json({ error: 'Thumbnail exceeds size limit' }, { status: 413 })
    }
    try {
      const body = JSON.parse(rawText) as { dataUrl?: unknown }
      bytes = decodeJpegDataUrl(body?.dataUrl)
    } catch {
      bytes = null
    }
  } else if (contentType.includes('image/jpeg')) {
    const ab = await request.arrayBuffer().catch(() => null)
    if (ab && ab.byteLength > 0 && ab.byteLength <= LOCAL_WORLD_THUMB_MAX_BYTES) {
      const candidate = new Uint8Array(ab)
      if (isJpegBytes(candidate)) bytes = candidate
    }
  }

  if (!bytes) {
    return NextResponse.json({ error: 'Valid JPEG thumbnail required (max 256 KB)' }, { status: 400 })
  }

  const jpeg = bytes
  // `If-None-Match: *`: a picture nobody asked for, so only where there is none.
  const onlyIfNone = request.headers.get('if-none-match') === '*'
  // In one turn with the look for a file. And not while this world is being deleted, nor after: its picture would stay behind.
  const saved = await withWorldMutationLock(id, async () => {
    const gone = await assertOwnedLocalWorld(id, gate.userId)
    if (gone) return gone
    if (onlyIfNone && await readLocalWorldThumbnail(id)) return 'there'
    // The page gave this save up, or a newer one went past it on the way here: it must not land now.
    if (request.signal.aborted || turn < (order.saved.get(id) ?? 0)) return 'late'
    const written = await writeLocalWorldThumbnail(id, jpeg)
    if (written && !onlyIfNone) order.saved.set(id, turn)
    return written
  })
  if (saved instanceof NextResponse) return saved
  if (saved === 'late') {
    return NextResponse.json({ error: 'This picture came too late' }, { status: 409 })
  }
  if (saved === 'there') {
    return NextResponse.json({ error: 'This world has a picture already' }, { status: 412 })
  }
  if (!saved) {
    return NextResponse.json({ error: 'Could not save thumbnail' }, { status: 500 })
  }

  return NextResponse.json({ ok: true, bytes: bytes.byteLength })
}
