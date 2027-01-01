'use client'

// ░▒▓ THE BIG SCREEN BESIDE THE ONE WHO KEEPS THE BOOKS (the owner, 1 Jan 2027: "an amazingly looking construction ... we should
// use the 3D environment to represent this") ▓▒░
// Only on this PC: not on a hosted Oasis, and not while this page stands in somebody's online world.

import { useEffect, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { useOasisStore } from '@/store/oasisStore'
import { stationLocalToWorld, type Vec3 } from '@/lib/village/village-layout'
import { engineAgents, screenAgent } from '@/lib/books/screen-agent'
import { getVillageHome } from '../village/village-actions'
import { putScreen, useScreenWish, type ScreenSide } from './books-client'
import { BooksStand, type Place } from './BooksStand'

/** Where it stands from the agent's desk (x to the agent's left as you look at it from the front), and how it turns to whoever comes. */
const PLACES: Record<ScreenSide, { at: Vec3; turn: number }> = {
  right: { at: [4.6, 0, -1.7], turn: -0.34 },
  left: { at: [-5.6, 0, -1.7], turn: 0.34 },
  behind: { at: [0, 0, -4.4], turn: 0 },
}

export function BooksScreen3D() {
  const { agentKey, side } = useScreenWish()
  const visiting = useOasisStore(s => s._worldFromRoom)
  const found = useOasisStore(s => { const a = screenAgent(engineAgents(s.agentEngine), agentKey); return a ? `${a.id}\n${a.key}` : '' })
  const [agentId, lasting] = found ? found.split('\n') : [null, null]
  // Put beside an agent that had no session yet: kept under its lasting name from now on, so it is found again tomorrow.
  useEffect(() => { if (lasting && lasting !== agentKey) void putScreen({ screenAgentId: lasting }) }, [lasting, agentKey])
  const [place, setPlace] = useState<Place | null>(null)
  const tick = useRef(0)
  useFrame((_, dt) => {
    tick.current += dt
    if (tick.current < 0.4) return
    tick.current = 0
    const home = agentId && !visiting ? getVillageHome(agentId) : null
    if (!home) { if (place) setPlace(null); return }
    const p = PLACES[side], position = stationLocalToWorld(home, p.at), rotationY = home.rotationY + p.turn
    if (!place || Math.abs(place.rotationY - rotationY) > 1e-3 || place.position.some((n, i) => Math.abs(n - position[i]) > 1e-2)) setPlace({ position, rotationY })
  })
  return place && agentId ? <BooksStand place={place} /> : null
}
