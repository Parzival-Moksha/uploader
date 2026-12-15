import type { Metadata } from 'next'
import { usedMaxAgeMs } from '@/lib/slide-retention'
import { PowerpointMaker } from './PowerpointMaker'

export const metadata: Metadata = {
  title: 'Presentation to 3D gallery',
  description: 'Drop a PDF of your slides and walk through them in a curved 3D gallery: framed boards on legs, or floating in a starry sky.',
}

// The retention comes from the running server's environment, so the page is made per request, not at build time.
export const dynamic = 'force-dynamic'

export default function PowerpointPage() {
  return <PowerpointMaker keepMs={usedMaxAgeMs()} />
}
