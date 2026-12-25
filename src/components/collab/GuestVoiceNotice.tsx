'use client'

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import styles from './voice-layout.module.css'
import { useKitStyle } from '@/components/ui-kit'
import { useCollabSession } from '@/lib/collab/collab-session'

// Measure wrapping and font changes. CSS accounts for the safe inset separately
// so a change of inset alone does not require another measurement.
export function reserveNoticeHeight(node: HTMLElement) {
  const style = node.ownerDocument.documentElement.style
  const measure = () => {
    const height = Math.ceil(node.getBoundingClientRect().height)
    style.setProperty('--guest-voice-clearance', `calc(${height}px + 0.5rem)`)
  }
  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(node, { box: 'border-box' })
  return () => {
    observer.disconnect()
    style.removeProperty('--guest-voice-clearance')
  }
}

// Mount above the splash before Scene starts presence. The voice flag only
// arrives with the seat, which can wake a listener immediately.
export function GuestVoiceNotice() {
  const kit = useKitStyle()
  const entered = useCollabSession(s => s.guestWorldIn)
  const [readable, setReadable] = useState(true)
  useEffect(() => {
    // Keep the text readable even on a fast join, without delaying entry.
    const timer = setTimeout(() => setReadable(false), 8000)
    return () => clearTimeout(timer)
  }, [])
  const visible = !entered || readable
  const notice = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    if (visible && notice.current) return reserveNoticeHeight(notice.current)
  }, [visible])
  if (!visible) return null
  return (
    <p ref={notice} role="status" data-kit-style={kit} data-notice-stage={entered ? 'world' : 'joining'}
      className={styles.lane + ' ' + styles.notice + (!entered ? ' ' + styles.joining : '') + ' pointer-events-none fixed z-[9001] mx-auto'}
      style={{ top: 'var(--voice-notice-top)' }}>
      If voice is on: When you talk or listen here, the sound goes through LiveKit, a company in the USA.
    </p>
  )
}
