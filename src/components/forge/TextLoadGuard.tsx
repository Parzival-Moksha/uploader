'use client'
// Isolates @react-three/drei <Text> overlays inside their own Suspense + ErrorBoundary so that if a
// font is still loading or fails to load (404, blocked CDN, parse error), ONLY the text yields null
// and the 3D panel meshes behind the text stay visible.

import React, { Suspense, type ReactNode } from 'react'
import '@/lib/troika-font-config'

class TextLoadErrorBoundary extends React.Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.warn('[TextLoadGuard] 3D text failed to render; keeping panel visible:', error instanceof Error ? error.message : String(error))
  }

  render() {
    if (this.state.failed) return null
    return this.props.children
  }
}

export function TextLoadGuard({ children }: { children: ReactNode }) {
  return (
    <TextLoadErrorBoundary>
      <Suspense fallback={null}>{children}</Suspense>
    </TextLoadErrorBoundary>
  )
}
