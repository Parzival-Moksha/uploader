'use client'
// One model that will not load costs that model, not the page (the Innkeeper, 28 Nov, on the deployed Oasis: a stale
// catalog path threw to the page's error boundary and blacked out the whole page). For model loads inside a Canvas
// that had no boundary of their own: the placement ghost and the Create menu's preview. Placed catalog models already
// have CatalogModelErrorBoundary (WorldObjects.tsx). Shows a small orange wireframe box where the model would be.

import React from 'react'

export class ModelLoadBoundary extends React.Component<
  { children: React.ReactNode; path?: string; onError?: () => void },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    console.warn(`[Forge:Model] could not load ${this.props.path || 'a model'}: ${error.message}`)
    this.props.onError?.()
  }

  componentDidUpdate(previous: { path?: string }) {
    // Another model asked for: try again.
    if (previous.path !== this.props.path && this.state.failed) this.setState({ failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <mesh>
        <boxGeometry args={[0.4, 0.4, 0.4]} />
        <meshBasicMaterial color="#ff6600" wireframe transparent opacity={0.6} />
      </mesh>
    )
  }
}
