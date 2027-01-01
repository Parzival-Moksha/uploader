'use client'

import { useSyncExternalStore, type ComponentProps } from 'react'
import { Html } from '@react-three/drei'
import { stationPanelOpen, subscribeStationPanelSession } from './station-panel-control'

/** World-object annotations yield to the open Studio plate instead of drawing over its text. */
export function StudioWorldLabel(props: ComponentProps<typeof Html>) {
  const open = useSyncExternalStore(subscribeStationPanelSession, stationPanelOpen, () => null)
  return <Html {...props} style={open ? { ...props.style, display: 'none' } : props.style} />
}
