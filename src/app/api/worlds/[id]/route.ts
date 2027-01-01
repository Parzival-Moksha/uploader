// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// THE FORGE — Per-World API
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
//
//   GET    /api/worlds/[id]  — Load world state
//   PUT    /api/worlds/[id]  — Save world state (debounced on client)
//   PATCH  /api/worlds/[id]  — Update world metadata (name, icon)
//   DELETE /api/worlds/[id]  — Delete world
//
// ░▒▓█ WORLD [ID] ROUTE █▓▒░
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { NextResponse } from 'next/server'
import { LOST_EMOJI_HINT, looksLikeLostEmoji } from '@/lib/text-encoding'
import { getOasisUserId, getRequiredOasisUserId } from '@/lib/session'
import {
  loadWorld, saveWorld, deleteWorld, getRegistry, updateWorldMetadata,
  latestWorldCommandRevision, worldStands,
  saveWorldCheckpointWithCommandEvents,
  type WorldState,
} from '@/lib/forge/world-server'
import { WorldAccessError } from '@/lib/forge/world-access'
import { withWorldMutationLock } from '@/lib/world-mutation-lock'
import { getRoomSigningKey } from '@/lib/room-join-claim'
import { tellRoomWorldDeleted } from '@/lib/room-world-deleted'
import { FORMS_LOBBY_ID } from '@/lib/forms-front-door'
import { ensureFormsLobby } from '@/lib/forms-lobby-server'

type RouteContext = { params: Promise<{ id: string }> }

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function errorResponse(err: unknown, label: string) {
  const msg = err instanceof Error ? err.message : String(err)
  console.error(`[Worlds] ${label}:`, msg)
  if (err instanceof WorldAccessError) {
    return NextResponse.json({ error: msg, code: err.code }, { status: err.status })
  }
  return NextResponse.json({ error: msg }, { status: 500 })
}

function readInternalWorldActor(request: Request): string | null {
  const provided = request.headers.get('x-oasis-room-secret')
  if (provided === null) return null
  let expected = ''
  try {
    expected = process.env.OASIS_ROOM_INTERNAL_SECRET || getRoomSigningKey()
  } catch {
    return ''
  }
  if (!expected || provided !== expected) return ''
  const actorUserId = request.headers.get('x-oasis-actor-user-id')
  return actorUserId?.trim() || 'local-user'
}

// ═══════════════════════════════════════════════════════════════════════════
// GET /api/worlds/[id] — Load a single world's full state
// ═══════════════════════════════════════════════════════════════════════════

export async function GET(request: Request, context: RouteContext) {
  try {
    const internalActorId = readInternalWorldActor(request)
    if (internalActorId === '') {
      return NextResponse.json({ error: 'invalid room command secret' }, { status: 401 })
    }
    const userId = internalActorId || await getOasisUserId(request)

    const { id } = await context.params
    // The room server asks whether this world still stands at all. The plain read below answers 404 for a private world
    // too, and carries no code for that reason: a room must never take 'made private' for 'deleted'.
    if (internalActorId && request.headers.get('x-oasis-room-asks') === 'stands') {
      return await worldStands(id) ? NextResponse.json({ stands: true }) : NextResponse.json({ error: 'World not found', code: 'world_not_found' }, { status: 404 })
    }
    // The Forms front door's lobby is made on its first visit (it is not in any seed; the nightly reset leaves it alone).
    if (id === FORMS_LOBBY_ID) await ensureFormsLobby().catch(err => console.error('[Worlds] forms lobby:', err instanceof Error ? err.message : err))
    // Every reader gets the revision it loaded: the page passes it to the room when it joins, and the room then sends
    // no second copy of the world (packages/oasis-room-server/src/join-snapshot.ts; Perf, 28 Nov). Read BEFORE the
    // world: a save landing between the two reads then makes the number too low (costing a copy), never too high (which
    // would make the room skip a change the page does not have). Sent only with a world this reader may read.
    const revision = await latestWorldCommandRevision(id).catch(() => undefined)
    const world = await loadWorld(id, userId)
    if (!world) {
      return NextResponse.json({ error: 'World not found' }, { status: 404 })
    }
    return NextResponse.json(world, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        ...(revision !== undefined ? { 'x-oasis-world-revision': String(revision) } : {}),
      },
    })
  } catch (err) {
    return errorResponse(err, 'GET [id] error')
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// PUT /api/worlds/[id] — Save world state
// Body: Partial<WorldState> (version + savedAt added server-side)
// ═══════════════════════════════════════════════════════════════════════════

export async function PUT(request: Request, context: RouteContext) {
  try {
    const internalActorId = readInternalWorldActor(request)
    if (internalActorId === '') {
      return NextResponse.json({ error: 'invalid room command secret' }, { status: 401 })
    }
    const userId = internalActorId || getRequiredOasisUserId(request)
    if (!userId) {
      return NextResponse.json({ error: 'oasis_session cookie required' }, { status: 401 })
    }

    const { id } = await context.params
    const body = await request.json()
    const checkpointReason = internalActorId ? request.headers.get('x-oasis-room-checkpoint') : null
    const checkpointBody = checkpointReason && body && typeof body === 'object'
      ? body as { state?: unknown; events?: unknown; baseSavedAt?: unknown }
      : null
    const clientLoadedAt = request.headers.get('x-oasis-client-loaded-at')
      || (typeof checkpointBody?.baseSavedAt === 'string' ? checkpointBody.baseSavedAt : undefined)
      || undefined

    const state = (checkpointBody ? checkpointBody.state : body) as Omit<WorldState, 'version' | 'savedAt'>

    // Only the revision observed by the sender can protect a whole snapshot.
    // In particular, reading the current revision here would bless stale data.
    if (!clientLoadedAt?.trim()) {
      // A room must still distinguish a deleted world from a failed checkpoint.
      if (internalActorId && !await worldStands(id)) {
        return NextResponse.json({ error: 'World not found', code: 'world_not_found' }, { status: 404 })
      }
      return NextResponse.json({
        ok: false, saved: false, conflict: true, code: 'world_revision_required',
        error: 'This save has no world version. Reload the world before saving again.',
      }, { status: 428 })
    }

    const result = await withWorldMutationLock(id, () => {
      if (checkpointBody) {
        const events = Array.isArray(checkpointBody.events) ? checkpointBody.events : []
        return saveWorldCheckpointWithCommandEvents(id, userId, state, events, clientLoadedAt)
      }
      // The page sends this when the empty state it saves is a real clear (world-server.ts assertNotEmptied).
      const clearsWorld = request.headers.get('x-oasis-world-cleared') === '1'
      return clearsWorld
        ? saveWorld(id, userId, state, clientLoadedAt, { clearsWorld })
        : saveWorld(id, userId, state, clientLoadedAt)
    })
    return NextResponse.json({
      ok: result.conflict ? false : true,
      ...result,
      savedAt: result.savedAt || new Date().toISOString(),
    })
  } catch (err) {
    return errorResponse(err, 'PUT [id] error')
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// PATCH /api/worlds/[id] — Update world metadata (name, icon)
// ═══════════════════════════════════════════════════════════════════════════

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const userId = getRequiredOasisUserId(request)
    if (!userId) {
      return NextResponse.json({ error: 'oasis_session cookie required' }, { status: 401 })
    }

    const { id } = await context.params
    const body = await request.json() as { name?: string; icon?: string }

    const updates: Record<string, string> = {}
    if (body.name?.trim()) updates.name = body.name.trim().slice(0, 50)
    // "??": the emoji was lost before it got here (lib/text-encoding.ts): refuse to store it.
    if (body.icon && looksLikeLostEmoji(body.icon)) {
      return NextResponse.json({ error: LOST_EMOJI_HINT }, { status: 400 })
    }
    if (body.icon) updates.icon = body.icon

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
    }

    const ok = await updateWorldMetadata(id, userId, updates)
    if (!ok) {
      return NextResponse.json({ error: 'World not found' }, { status: 404 })
    }

    return NextResponse.json({ ok: true, ...updates })
  } catch (err) {
    return errorResponse(err, 'PATCH [id] error')
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// DELETE /api/worlds/[id] — Delete world
// ═══════════════════════════════════════════════════════════════════════════

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const userId = getRequiredOasisUserId(request)
    if (!userId) {
      return NextResponse.json({ error: 'oasis_session cookie required' }, { status: 401 })
    }

    const { id } = await context.params

    // Don't let user delete their last world. One already gone is not it: that answers 'not found' below.
    const registry = await getRegistry(userId)
    if (registry.length === 1 && registry[0].id === id) {
      return NextResponse.json({ error: 'Cannot delete your only world' }, { status: 400 })
    }

    // After a save of this world that is under way, never in the middle of it.
    await withWorldMutationLock(id, () => deleteWorld(id, userId))
    await tellRoomWorldDeleted(id)

    return NextResponse.json({ ok: true, deleted: id })
  } catch (err) {
    return errorResponse(err, 'DELETE [id] error')
  }
}

// ▓▓▓▓【W̸O̸R̸L̸D̸】▓▓▓▓ॐ▓▓▓▓【I̸D̸】▓▓▓▓ॐ▓▓▓▓【R̸O̸U̸T̸E̸】▓▓▓▓
