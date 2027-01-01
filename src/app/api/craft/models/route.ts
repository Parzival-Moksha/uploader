import { NextRequest, NextResponse } from 'next/server'
import { checkAgentRequest } from '@/lib/local-request-guard'
import { isHostedOasis } from '@/lib/oasis-profile'
import { localCraftAccess } from '@/lib/craft-access.server'
import { craftPicker, usableCraftChoice } from '@/lib/craft-models'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const local = !isHostedOasis() && !checkAgentRequest(request)
  const access = local
    ? (await localCraftAccess(request.nextUrl.searchParams.get('fresh') === '1')).access
    : { claudeCode: false, openrouter: !!process.env.OPENROUTER_API_KEY }
  const options = craftPicker(access)
  return NextResponse.json(
    { options, access, suggested: usableCraftChoice(request.nextUrl.searchParams.get('current'), access), any: options.length > 0 },
    { headers: { 'cache-control': 'no-store' } },
  )
}
