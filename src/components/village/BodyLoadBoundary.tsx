'use client'

import { Component, type ReactNode } from 'react'
import { useLoader } from '@react-three/fiber'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { BodyRetries } from '../../lib/village/body-retry'

const bodyRetries = new BodyRetries(file => useLoader.clear(GLTFLoader, file))

/** The loader's cache entry of an agent's body: its own (#village) and with the VRM plugin (#vrm). */
export const villageBodyFile = (avatarUrl: string) => `${avatarUrl}#village#vrm`

interface Props { avatarUrl: string; fallback: ReactNode; onFailed?: () => void; children: ReactNode }

/** One body that fails to load (404, bad file, a dropped connection) shows its stand-in instead of taking the scene down,
 * and is asked for again (body-retry.ts). Any other error stays as it is: trying again would only repeat it. */
export class BodyLoadBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }
  private file = villageBodyFile(this.props.avatarUrl)
  private again = () => this.setState({ failed: false })

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    console.warn(`[village] agent body failed to load: ${error.message}`)
    this.props.onFailed?.()
    if (error.message.startsWith(`Could not load ${this.file}`)) bodyRetries.failed(this.file, this.again)
  }

  componentWillUnmount() {
    bodyRetries.leave(this.file, this.again)
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
