'use client'

import { useEffect, useState } from 'react'
import type { apiCredits } from '@/lib/api-credits.server'

type Balances = Awaited<ReturnType<typeof apiCredits>>
const services = [
  ['openrouter', 'OpenRouter'],
  ['fal', 'fal.ai'],
  ['elevenlabs', 'ElevenLabs'],
] as const
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

function amount(id: typeof services[number][0], data: Balances | null | undefined) {
  if (data === undefined) return 'Checking…'
  const result = data?.[id]
  if (result?.state === 'no-key') return 'No key'
  if (result?.state === 'denied') return 'Access denied'
  if (result?.state !== 'ok' || !Number.isFinite(result.value)) return 'Unavailable'
  if (id === 'elevenlabs') return result.value.toLocaleString('en-US') + ' credits'
  if (result.value > 0 && result.value < 0.01) return '< $0.01'
  return dollars.format(result.value)
}

export function ApiCredits() {
  const [data, setData] = useState<Balances | null>()
  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      if (document.hidden) return
      try {
        const response = await fetch('/api/village/api-credits', { cache: 'no-store', signal: controller.signal })
        const result = response.ok ? await response.json() : null
        if (!controller.signal.aborted) setData(result)
      } catch {
        if (!controller.signal.aborted) setData(null)
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 61_000)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [])

  return (
    <section data-api-credits="" aria-label="API balances" className="mt-3 pt-3 border-t border-white/15">
      <h3 className="kit-label mb-1">API balances</h3>
      <dl className="text-sm">
        {services.map(([id, name]) => (
          <div key={id} className="flex items-baseline justify-between gap-2 py-0.5">
            <dt>{name}</dt>
            <dd className={data?.[id]?.state === 'ok' ? 'font-bold tabular-nums' : 'opacity-75'}>{amount(id, data)}</dd>
          </div>
        ))}
      </dl>
      {data?.openrouter?.state === 'denied' && <p className="text-[13px] opacity-80">OpenRouter needs account balance access.</p>}
      {data?.fal?.state === 'denied' && <p className="text-[13px] opacity-80">fal.ai needs a key with billing read access.</p>}
      <p className="mt-2 text-[13px] leading-snug">
        <a className="underline underline-offset-2" href="https://platform.openai.com/settings/organization/billing/overview" target="_blank" rel="noreferrer">OpenAI API ↗</a>
        {' · '}
        <a className="underline underline-offset-2" href="https://aistudio.google.com/billing" target="_blank" rel="noreferrer">Google AI Studio ↗</a>
        <span className="mt-0.5 block opacity-75">Check billing there. Standard keys don’t show balances.</span>
      </p>
    </section>
  )
}
