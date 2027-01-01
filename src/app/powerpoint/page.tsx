import type { Metadata } from 'next'
import { buildMetadataIcons } from '@/lib/favicons'
import { usedMaxAgeMs } from '@/lib/slide-retention'
import { PowerpointMaker } from './PowerpointMaker'

export const metadata: Metadata = {
  title: 'The Oasis · 3D Presentations Studio',
  description: 'Step inside your presentation: drop slides to build a 3D gallery, preview five Halliday studio moods in real time, and draft 2way.space audience cards.',
  icons: buildMetadataIcons('powerpoint'),
}

// The retention comes from the running server's environment, so the page is made per request, not at build time.
export const dynamic = 'force-dynamic'

export default function PowerpointPage() {
  return <PowerpointMaker keepMs={usedMaxAgeMs()} />
}
