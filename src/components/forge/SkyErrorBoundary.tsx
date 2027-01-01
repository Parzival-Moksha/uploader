'use client'

// A sky that cannot load (the network blinked, a file is missing) shows the plain stars instead, and costs only itself:
// the next sky picked loads as usual, and the failed one is tried afresh when it is picked again.

import React from 'react'
import { useEnvironment } from '@react-three/drei'

import { skyLoaderFiles } from '@/lib/sky-backgrounds'

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

export class SkyErrorBoundary extends React.Component<{ children: React.ReactNode; fallback: React.ReactNode; sky: string }, { hasError: boolean }> {
  state = { hasError: false }
  static getDerivedStateFromError() { return { hasError: true } }
  componentDidCatch(error: Error) {
    console.warn('[Sky] Failed to load sky background, falling back to stars:', error.message)
    // drei's loader keeps a failure under its file name for the whole session: forgotten here, or this sky could never
    // come back. (Its sharp picture is ours and forgets by itself: lib/sky-sphere.ts.) Nothing reloads until it is picked.
    for (const file of skyLoaderFiles(this.props.sky)) useEnvironment.clear({ files: `${OASIS_BASE}${file}` })
  }
  // One sky that is missing costs that sky, not every sky picked after it.
  componentDidUpdate(before: { sky: string }) { if (before.sky !== this.props.sky && this.state.hasError) this.setState({ hasError: false }) }
  render() { return this.state.hasError ? this.props.fallback : this.props.children }
}
