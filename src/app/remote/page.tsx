import { notFound } from 'next/navigation'
import { isHostedBuild } from '@/lib/hosted-build'
import PollStage from '@/components/slides/PollStage'

export default function Page() {
  if (isHostedBuild() || !process.env.NEXT_PUBLIC_POLL_PORT) notFound()
  return <PollStage role="remote" />
}