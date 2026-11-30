// POST /api/conjure/[id]/wearable — a rigged conjured character as a body you can wear.
// Animator, 27 Nov: a photo character came back rigged but unwearable (facing +X, an A-pose, 44 MB); he made it a VRM by
// hand with scripts/glb-to-vrm.mjs. This does that step for any rigged model in the gallery: upright, facing +Z, the
// arms raised to a T-pose, textures shrunk, the VRM humanoid map written. The VRM goes to
// public/avatars/conjured/<id>.vrm (made once; asked again, the same file answers). Local only: it runs a converter on
// this machine. Answers { url } for /api/profile/avatar3d.

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { getAssetById } from '@/lib/conjure/registry'
import { isWearableAsset } from '@/lib/conjure/wearable'

export const dynamic = 'force-dynamic'

const CONVERT_TIMEOUT_MS = 3 * 60_000
/** Triangles a worn body may have (a Tripo photo character came back at 1.43 million: cut first, scripts/slim-glb.mjs). */
const BODY_TRIANGLES = 60_000

function runNode(root: string, args: string[]): Promise<{ ok: boolean; err: string }> {
  return new Promise(resolve => {
    execFile(process.execPath, args, { cwd: root, timeout: CONVERT_TIMEOUT_MS, windowsHide: true, maxBuffer: 8 << 20 },
      (error, _stdout, stderr) => resolve({ ok: !error, err: String(stderr || error?.message || '').slice(-400) }))
  })
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const { id } = await params
  if (!/^[\w-]{1,80}$/.test(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const asset = getAssetById(id)
  if (!asset) return NextResponse.json({ error: 'No such model' }, { status: 404 })
  if (!isWearableAsset(asset)) return NextResponse.json({ error: 'Only a rigged character can be worn: rig it first.' }, { status: 409 })

  const root = process.cwd()
  const script = path.join(root, 'scripts', 'glb-to-vrm.mjs')
  const slimmer = path.join(root, 'scripts', 'slim-glb.mjs')
  if (!fs.existsSync(script) || !fs.existsSync(slimmer)) return NextResponse.json({ error: 'This Oasis has no body converter.' }, { status: 501 })
  const input = path.join(root, 'public', asset.glbPath!.replace(/^\/+/, ''))
  // Inside public/ itself, not a sibling folder that merely starts with the same letters (Merge Goat, 28 Nov).
  if (!input.startsWith(path.join(root, 'public') + path.sep) || !fs.existsSync(input)) return NextResponse.json({ error: 'The model file is missing.' }, { status: 404 })
  const outDir = path.join(root, 'public', 'avatars', 'conjured')
  const output = path.join(outDir, `${id}.vrm`)
  const url = `/avatars/conjured/${id}.vrm`
  if (fs.existsSync(output)) return NextResponse.json({ url })

  fs.mkdirSync(outDir, { recursive: true })
  const name = (asset.displayName || asset.prompt || 'Conjured body').replace(/[^\w .,'-]/g, '').trim().slice(0, 40) || 'Conjured body'
  // 1. Cut the triangles (a model already light enough is copied as it is), 2. make the VRM from the cut model.
  const slim = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-wear-')), 'slim.glb')
  let result = await runNode(root, [slimmer, input, slim, String(BODY_TRIANGLES)])
  if (result.ok) result = await runNode(root, [script, slim, output, '--name', name, '--height', '1.72', '--texture', '2048', '--author', 'Conjured in the Oasis'])
  try { fs.rmSync(path.dirname(slim), { recursive: true, force: true }) } catch { /* temp */ }
  if (!result.ok || !fs.existsSync(output)) {
    try { fs.rmSync(output, { force: true }) } catch { /* nothing there */ }
    return NextResponse.json({ error: 'The body could not be made from this model.', detail: result.err }, { status: 500 })
  }
  return NextResponse.json({ url })
}
