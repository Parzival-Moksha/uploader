import { useCallback, useEffect, useRef, useState } from 'react'
import { forgetWall, rememberWall, savedWall, type Deck } from './pollSession'
import { Client, type Room } from 'colyseus.js'

export type Role = 'wall' | 'remote'
export type Kind = 'poll' | 'rating' | 'words' | 'qa' | 'quiz' | 'text'
export type Question = { kind: Kind, question: string, options: string[], correct?: number }
export type Plan = { boards: number, inserts: { after: number, poll: Question }[] }
type Group = { label: string, count: number }
export type View = Question & {
  code: string, slide: number, board?: number, length: number, version: number, revision: number, turnout: number,
  totals?: number[], mine?: number, control: boolean, paired: boolean, pairing?: number,
  closed: boolean, revealed: boolean, average?: number, correctCount?: number,
  shown?: Group[], queue?: (Group & { id: number, shown: boolean })[], more?: boolean, older?: boolean,
}

const address = '127.0.0.1:' + process.env.NEXT_PUBLIC_POLL_PORT

export function usePoll(role: Role, deck?: Deck) {
  const [view, setView] = useState<View>()
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [connected, setConnected] = useState(false)
  const [request, start] = useState<{ code?: string, poll?: Plan }>()
  const live = useRef<Room>()
  const activeCode = useRef<string>()
  const [ended, setEnded] = useState(false)
  const [unavailable, setUnavailable] = useState(false)

  const world = deck?.world
  const boards = deck?.boards
  useEffect(() => {
    if (role !== 'wall') return
    const saved = savedWall(world)
    if (!saved || (boards && JSON.stringify(saved.boards) !== JSON.stringify(boards))) return
    activeCode.current = saved.code
    start({ code: saved.code })
  }, [role, world, boards])

  useEffect(() => {
    if (!request) return
    let stopped = false
    setBusy(true)
    let timer: ReturnType<typeof setTimeout>
    const abort = new AbortController()

    function finish() {
      if (role === 'wall' && activeCode.current) forgetWall(activeCode.current, world)
      setEnded(true)
      stopped = true
    }

    async function connect() {
      if (stopped) return
      setStatus(activeCode.current ? 'Reconnecting…' : 'Connecting…')
      try {
        const response = await fetch('http://' + address + '/seat', {
          method: 'POST', credentials: 'include', signal: abort.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...request, code: activeCode.current || request?.code, role }),
        })
        if (stopped) return
        if (!response.ok) {
          setBusy(false)
          if (response.status === 404 && activeCode.current) {
            setUnavailable(true)
            finish()
            return
          }
          if (activeCode.current && (response.status === 409 || response.status === 429 || response.status >= 500)) {
            timer = setTimeout(connect, 3000)
            setStatus('Room busy. Reconnecting…')
            return
          }
          setStatus(response.status === 422 ? 'Check the questions and use distinct answers.' :
            response.status === 404 ? 'Check the six digits on the wall.' : 'Room busy. Please try again.')
          return
        }
        const seat = await response.json()
        if (stopped) return
        activeCode.current = seat.code
        if (role === 'wall') rememberWall(seat.code, world !== undefined && boards ? { world, boards } : undefined)
        const room = await new Client('ws://' + address).consumeSeatReservation(seat)
        if (stopped) { void room.leave(); return }
        live.current = room
        room.onMessage('view', (state: View & { ended?: boolean }) => {
          if (stopped) return
          if (state.ended) { finish(); return }
          setView(last => !last || state.version >= last.version ? state : last)
          setBusy(false)
          setConnected(true)
          setStatus('')
        })
        room.onMessage('refused', () => setStatus('This round has changed. Check the latest screen.'))
        room.onLeave(code => {
          if (stopped || room !== live.current) return
          live.current = undefined
          setConnected(false)
          if (code === 4002) { setStatus('Remote disconnected.'); return }
          if (code === 4001) {
            if (role === 'wall') forgetWall(seat.code, world)
            setStatus('Open in another tab.')
            return
          }
          timer = setTimeout(connect, 900)
        })
        room.send('ready')
      } catch (error) {
        if (stopped) return
        setBusy(false)
        if ((error as { code?: number })?.code === 409) {
          if (role === 'wall' && activeCode.current) timer = setTimeout(connect, 2500)
          else activeCode.current = undefined
          setStatus(role === 'remote' ? 'Another remote is already connected or pairing.' : 'Room busy. Please try again.')
          return
        }
        setStatus('Cannot reach the room. Check the connection.')
        if (activeCode.current) timer = setTimeout(connect, 2500)
      }
    }
    void connect()
    return () => {
      stopped = true
      abort.abort()
      clearTimeout(timer)
      const room = live.current
      live.current = undefined
      if (room) void room.leave()
    }
  }, [request, role, boards, world])

  const send = useCallback((action: string, choice?: number) => {
    if (connected && view) live.current?.send('act', { action, choice, revision: view.revision, number: view.pairing })
  }, [connected, view])
  function leave() {
    if (role === 'wall' && activeCode.current) forgetWall(activeCode.current, world)
  }
  return { view, start, status, busy, connected, ended, send, leave, unavailable, resuming: !view && !!request?.code && role === 'wall' }
}
