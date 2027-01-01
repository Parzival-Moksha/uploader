'use client'

import { useEffect, useRef } from 'react'
import { useKitStyle } from '@/components/ui-kit'
import { cleanText } from './online-forms'

export interface OnlineProgressStage {
  status: string
  /** Progress fraction 0..100 used for the fill bar (never 0 so the player sees immediate life). */
  percent: number
  stepLabel: string
}

/**
 * Turns adapter busy strings ("Importing local world…", "Sending model 2 of 5…", "Putting the models
 * in place…", "Going to Upfall…") into a crisp step label, status line, and smooth progress percentage.
 */
export function parseOnlineProgress(message: string, kind: 'clone' | 'enter' = 'clone', totalModels = 0): OnlineProgressStage {
  const text = cleanText(message || '', 120).trim()
  const modelMatch = text.match(/Sending model\s+(\d+)\s+of\s+(\d+)/i)
  if (modelMatch) {
    const current = Math.max(1, Number(modelMatch[1]))
    const total = Math.max(current, Number(modelMatch[2]))
    const frac = (current - 0.5) / total
    const percent = Math.round(24 + frac * 58)
    return {
      status: text,
      percent: Math.min(84, Math.max(24, percent)),
      stepLabel: `Models ${current}/${total}`,
    }
  }
  if (/putting the models in place/i.test(text)) {
    return { status: text, percent: 88, stepLabel: 'Finalizing' }
  }
  if (/opening world (?:to public|with link)/i.test(text)) {
    return { status: text, percent: 91, stepLabel: 'Opening' }
  }
  if (/saving online world settings/i.test(text)) {
    return { status: text, percent: 22, stepLabel: 'Settings' }
  }
  if (/^going to\b/i.test(text)) {
    return { status: text, percent: 94, stepLabel: 'Opening' }
  }
  if (/importing local world/i.test(text)) {
    return {
      status: totalModels > 0 ? `Cloning world snapshot (${totalModels} ${totalModels === 1 ? 'model' : 'models'} queued)…` : 'Cloning world snapshot…',
      percent: 18,
      stepLabel: 'Cloning',
    }
  }
  if (kind === 'enter') {
    const openingText = /^(going to|opening)\b/i.test(text) ? text : 'Opening online world…'
    return { status: openingText, percent: 94, stepLabel: 'Opening' }
  }
  return {
    status: text && text !== 'Working…' ? text : 'Preparing world clone…',
    percent: 14,
    stepLabel: 'Cloning',
  }
}

export function OnlineWorldProgress({
  title,
  icon = '🌍',
  message,
  kind = 'clone',
  totalModels = 0,
  action,
}: {
  title: string
  icon?: string
  message: string
  kind?: 'clone' | 'enter'
  totalModels?: number
  action?: React.ReactNode
}) {
  const kit = useKitStyle()
  const cardRef = useRef<HTMLDivElement>(null)
  const stage = parseOnlineProgress(message, kind, totalModels)

  useEffect(() => {
    const reduced = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    cardRef.current?.scrollIntoView?.({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }, [])

  return (
    <div
      ref={cardRef}
      role="status"
      aria-live="polite"
      data-kit-style={kit}
      data-online-clone-progress={kind}
      className="online-progress"
    >
      <div className="online-progress-head">
        <span className="online-progress-orb" aria-hidden="true">
          <span className="online-progress-ring online-progress-ring-outer" />
          <span className="online-progress-ring online-progress-ring-inner" />
          <span className="online-progress-icon">{cleanText(icon || '🌍', 4)}</span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="online-progress-top">
            <strong className="online-progress-title">{cleanText(title, 80)}</strong>
            <span className="online-progress-badge">{stage.stepLabel}</span>
          </div>
          <div className="online-progress-status">{stage.status}</div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div
        className="online-progress-track"
        role="progressbar"
        aria-label={cleanText(title, 80)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={stage.percent}
      >
        <span className="online-progress-fill" style={{ width: `${stage.percent}%` }} />
      </div>
    </div>
  )
}
