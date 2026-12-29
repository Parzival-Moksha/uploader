import 'server-only'

import { NextResponse, type NextRequest } from 'next/server'

import { demoEntryPath, resolveDemoShortCode } from './demo-short-codes'
import { publicOriginFromRequest } from './public-origin'
import { addressBarCode, isLinkOnlyVisibility, normalizeWorldShortCode } from './world-code-format'
import { findReadableWorldByShortCode } from './world-short-codes'
import { NO_WORLD_HEADERS, NO_WORLD_PAGE, PUBLIC_CODES_ONLY_HEADER, WORLD_CODE_HEADER } from './world-code-response.mjs'

export async function openWorldCode(request: NextRequest, code: string): Promise<NextResponse> {
  const origin = publicOriginFromRequest(request)
  const entry = resolveDemoShortCode(code)
  if (entry) {
    const target = new URL(demoEntryPath(entry), origin)
    request.nextUrl.searchParams.forEach((value, key) => {
      target.searchParams.set(key, value)
    })
    return NextResponse.redirect(target)
  }

  const world = await findReadableWorldByShortCode(code, { publicOnly: request.headers.get(PUBLIC_CODES_ONLY_HEADER) === '1' })
  if (world) {
    const target = new URL(`/w/${encodeURIComponent(world.id)}`, origin)
    target.search = request.nextUrl.search
    const shown = addressBarCode(world)
    if (shown) target.searchParams.set('short', shown)
    else target.searchParams.delete('short')
    return NextResponse.redirect(target, {
      headers: { 'cache-control': 'no-store', ...(isLinkOnlyVisibility(world.visibility) ? { [WORLD_CODE_HEADER]: 'link-only' } : {}) },
    })
  }

  return new NextResponse(NO_WORLD_PAGE, {
    status: 404,
    headers: {
      ...NO_WORLD_HEADERS,
      ...(normalizeWorldShortCode(code) ? { [WORLD_CODE_HEADER]: 'wrong' } : {}),
    },
  })
}
