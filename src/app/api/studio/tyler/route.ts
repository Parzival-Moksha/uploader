// POST /api/studio/tyler — Summon Tyler's folder (src/lib/studio/summon-tyler.ts): copies Tyler's studio pack, a
// folder fixed in code inside this Oasis, into a folder fixed in code next to the Studio's clips and results
// (<studio>/tyler: settings studioDir, else ~/oasis-studio). Nothing in the request names a path. The pack's own
// files are brought up to date; everything else in the folder (his work, his tools) is left alone. Answers { ok, cwd } or a line.
// POST also starts the pack's one-time setup (its setup.py, the voice-typing Python); GET answers how far it is
// ({ setup }), for "Getting Tyler's tools ready".
// This machine only (guardAgentRoute and the page server's key); 404 on the hosted Oasis like every Studio route.

import fs from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { studioDirs } from '@/lib/studio/studio-server'
import { prepareTylerFolder, startTylerSetup, tylerPackSource, tylerSetupProgress } from '@/lib/studio/tyler-pack'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const source = tylerPackSource()
  if (!fs.existsSync(source)) return NextResponse.json({ ok: false, error: "Tyler's studio pack is not in this Oasis yet (update it, then press Make Video again)." }, { status: 404 })
  // The pack copied in, his allowed list filled (the summon passes it to the engine with allowedOnly: the Studio's job
  // without a card and nothing else), and every folder on it made before he exists (Anorak, 2 Dec 04:38).
  const prepared = prepareTylerFolder(source, studioDirs().root)
  if (!prepared.ok) return NextResponse.json({ ok: false, error: prepared.error }, { status: 500 })
  // Its tools' one-time setup starts now, so their progress shows before the job (Tyler, 1 Dec).
  // ?again=1 (the sheet's Try again): also when the setup is done and only the speaker models are missing.
  startTylerSetup(prepared.cwd, undefined, undefined, request.nextUrl.searchParams.get('again') === '1')
  return NextResponse.json({ ok: true, cwd: prepared.cwd, allowRules: prepared.allowRules })
}

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  return NextResponse.json({ setup: tylerSetupProgress(path.join(studioDirs().root, 'tyler')) })
}
