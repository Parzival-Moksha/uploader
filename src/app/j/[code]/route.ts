import type { NextRequest } from 'next/server'

import { openWorldCode } from '@/lib/world-code-entry'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(
  request: NextRequest,
  { params }: { params: { code: string } },
) {
  return openWorldCode(request, params.code)
}
