'use client'

import { Component, type ReactNode } from 'react'
import { isWebglRefused } from '@/lib/webgl-refused'
import NoWebgl from './NoWebgl'

/** Around the 3D world: a refused WebGL context shows the plain page; every other error goes on up as before. */
export class WebglBoundary extends Component<{ children: ReactNode; onRefused?: () => void }, { error: unknown }> {
  state: { error: unknown } = { error: null }

  static getDerivedStateFromError(error: unknown) {
    return { error }
  }

  componentDidCatch(error: unknown) {
    if (isWebglRefused(error)) this.props.onRefused?.()
  }

  render() {
    const { error } = this.state
    if (error === null) return this.props.children
    if (isWebglRefused(error)) return <NoWebgl />
    throw error
  }
}
