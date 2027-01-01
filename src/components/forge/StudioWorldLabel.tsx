'use client'

import { useSyncExternalStore, type ComponentProps } from 'react'
import { Html } from '@react-three/drei'
import { useFilmMode } from '@/lib/film-mode'
import { stationPanelOpen, subscribeStationPanelSession } from './station-panel-control'

/** World-object annotations yield to the open Studio plate instead of drawing over its text, and to Film mode. */
export function StudioWorldLabel(props: ComponentProps<typeof Html>) {
  const open = useSyncExternalStore(subscribeStationPanelSession, stationPanelOpen, () => null)
  const filming = useFilmMode()
  return <Html {...props} style={open || filming ? { ...props.style, display: 'none' } : props.style} />
}
