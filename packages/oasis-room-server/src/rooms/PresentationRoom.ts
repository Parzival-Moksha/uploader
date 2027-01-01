import { PresentationText, type TextKind } from './PresentationText.js'
import { randomInt } from 'node:crypto'
import { Room, ServerError, type Client } from '@colyseus/core'

export type Identity = { id: string, role: 'guest' | 'wall' | 'remote' }
export type Poll = { kind?: 'poll' | 'rating' | 'quiz' | TextKind, question: string, options: string[], correct?: number }

export function readPoll(input: unknown): Poll | undefined {
  const valid = (s: unknown, limit: number): s is string =>
    typeof s === 'string' && !!s.trim() && s.length <= limit && !/[\u0000-\u001f]/.test(s)
  const p = input as Poll
  if (!valid(p?.question, 80)) return
  const question = p.question.trim()
  const kind = p.kind ?? 'poll'
  if (kind === 'rating') return { kind, question, options: ['1','2','3','4','5'] }
  if (kind === 'words' || kind === 'qa' || kind === 'text') return { kind, question, options: [] }
  if ((kind !== 'poll' && kind !== 'quiz') || !Array.isArray(p.options) || p.options.length < 2 ||
      p.options.length > 4 || !p.options.every(s => valid(s, 30))) return
  const options = p.options.map(s => s.trim())
  if (new Set(options.map(s => s.toLowerCase())).size !== options.length) return
  if (kind === 'quiz') {
    const correct = p.correct
    if (typeof correct !== 'number' || !Number.isInteger(correct) || correct < 0 || correct >= options.length) return
    return { kind, question, options, correct }
  }
  return { question, options }
}

// Board numbers refer to the presenter's frozen list of gallery pictures, never world IDs.
export type Plan = { boards: number, inserts: { after: number, poll: Poll }[] }
export function readPlan(input: unknown): Plan | undefined {
  const plan = input as Plan
  if (!Number.isInteger(plan?.boards) || plan.boards < 1 || plan.boards > 500 ||
      !Array.isArray(plan.inserts) || !plan.inserts.length || plan.inserts.length > 24) return
  const inserts: Plan['inserts'] = []
  for (const entry of plan.inserts) {
    const poll = readPoll(entry?.poll)
    if (!poll || !Number.isInteger(entry.after) || entry.after < 1 || entry.after > plan.boards) return
    inserts.push({ after: entry.after, poll })
  }
  return { boards: plan.boards, inserts }
}

class Card {
  answers = new Map<string, number>()
  text?: PresentationText
  counts: number[]
  closed = false
  revealed = false

  constructor(readonly poll: Poll, readonly board?: number) {
    if (poll.kind === 'words' || poll.kind === 'qa' || poll.kind === 'text') this.text = new PresentationText(poll.kind)
    if (poll.kind === 'rating') this.revealed = true
    this.counts = poll.options.map(() => 0)
  }
}

// Controller revisions are independent of turnout. A vote cannot invalidate a simultaneous Close.
export class Round {
  private cards: Card[] = []
  private remote?: string
  private pairing?: { id: string, number: number, until: number }
  private version = 0
  private revision = 0
  private slide = 0
  ended = false

  constructor(readonly code: string, input: Poll | Plan, private limit = 100) {
    const plan = 'inserts' in input ? input : { boards: 2, inserts: [{ after: 1, poll: input }] }
    for (let board = 0; board < plan.boards; board++) {
      this.cards.push(new Card({ question: '', options: [] }, board))
      for (const entry of plan.inserts) {
        if (entry.after === board + 1) this.cards.push(new Card(entry.poll))
      }
    }
  }

  remoteSeat(id: string) {
    return this.remote === id || this.pairing?.id === id
  }

  request(id: string) {
    if (this.ended || this.remote) return
    if (this.pairing && this.pairing.until > Date.now()) return
    this.pairing = { id, number: randomInt(100000, 1000000), until: Date.now() + 60000 }
    this.version++
  }

  expire(now: number) {
    if (!this.pairing || this.pairing.until > now) return false
    this.pairing = undefined
    this.version++
    return true
  }

  snapshot({ role, id }: Identity) {
    if (this.ended) return { ended: true }
    const host = role === 'wall'
    const paired = role === 'remote' && id === this.remote
    const pairing = host || (role === 'remote' && id === this.pairing?.id) ? this.pairing?.number : undefined
    const card = this.cards[this.slide]
    const { kind, options, question } = card.poll
    const correct = kind === 'quiz' && card.closed ? card.poll.correct : undefined
    const totals = card.revealed || correct !== undefined ? card.counts.slice() : undefined
    const average = kind === 'rating' && totals && card.answers.size ?
      totals.reduce((sum, n, i) => sum + n * (i+1), 0) / card.answers.size : undefined
    const score = correct !== undefined && role === 'guest' && card.answers.has(id) ? Number(card.answers.get(id) === correct) : undefined
    const responses = card.text?.view(paired, host, role === 'guest' ? id : '')
    return {
      ...responses, board: card.board, length: this.cards.length,
      kind: kind ?? 'poll', options, question, correct, average, score,
      correctCount: correct !== undefined ? card.counts[correct] : undefined, code: this.code, slide: this.slide, closed: card.closed, revealed: card.revealed,
      version: this.version, revision: this.revision, turnout: responses?.turnout ?? card.answers.size, totals,
      mine: role === 'guest' ? responses?.mine ?? card.answers.get(id) : undefined,
      control: host || paired, paired: host ? !!this.remote : paired, pairing,
    }
  }

  act({ role, id }: Identity, value: unknown) {
    if (this.ended || !value || typeof value !== 'object') return false
    const card = this.cards[this.slide]
    const { action, choice, revision, number, slide } = value as Record<string, unknown>
    if (role === 'guest') {
      // A delayed POST or socket retry belongs only to its original question.
      if (slide !== this.slide) return false
      if (action !== 'vote' || card.board !== undefined || card.closed) return false
      if (card.text) {
        if (!card.text.submit(id, choice)) return false
        this.version++
        return true
      }
      if (typeof choice !== 'number' || !Number.isInteger(choice) || choice < 0 ||
          choice >= card.poll.options.length || (!card.answers.has(id) && card.answers.size >= this.limit)) return false
      const old = card.answers.get(id)
      if (old !== undefined) card.counts[old]--
      card.counts[choice]++
      card.answers.set(id, choice)
    } else {
      const wall = role === 'wall'
      if ((!wall && id !== this.remote) || revision !== this.revision) return false
      if (wall && action === 'pair' && this.pairing && this.pairing.until > Date.now() && number === this.pairing.number) {
        this.remote = this.pairing.id
        this.pairing = undefined
      } else if (wall && action === 'revoke') {
        this.remote = this.pairing = undefined
      } else if (wall && action === 'end') {
        this.clear()
      } else if (action === 'next' && this.slide + 1 < this.cards.length) {
        if (card.poll.kind === 'quiz' && !card.closed) return false
        if (card.board === undefined) card.closed = true
        this.slide++
      } else if (action === 'back' && this.slide > 0) {
        this.slide--
      } else if (action === 'close' && card.board === undefined && !card.closed) {
        card.closed = true
      } else if (action === 'results' && card.board === undefined && !card.text && card.poll.kind !== 'quiz') {
        card.revealed = !card.revealed
      } else if (card.board !== undefined || (wall && action !== 'clear') || !card.text?.moderate(action, choice)) return false
      this.revision++
    }
    this.version++
    return true
  }

  clear() {
    this.ended = true
    this.cards.length = 0
    this.remote = this.pairing = undefined
  }
}

// Single-process, memory-only lab. No matchmaking by name, replicated schema or world access.
export const runs = new Map<string, { roomId: string, owner: string, room: PresentationRoom }>()
export class PresentationRoom extends Room {
  private round!: Round
  private dirty = false
  private expires = Date.now() + 60 * 60_000
  private readonly peers = new Map<Client, Identity>()
  private readonly voters = new Set<string>()
  private readonly watchers = new Map<string, (state: object) => void>()
  private nextUpdate = 0
  private controlsChanged = false

  admitted(id: string) { return this.voters.has(id) || this.round.remoteSeat(id) }

  audience(id: string, choice?: unknown, slide?: unknown) {
    if (this.round.ended) return { ended: true }
    if (!this.voters.has(id) && this.voters.size >= 2000) return { full: true }
    this.voters.add(id)
    const who = { id, role: 'guest' } as const
    if (choice !== undefined) {
      if (!this.round.act(who, { action: 'vote', choice, slide })) return { ...this.round.snapshot(who), rejected: true }
      // Collect the first burst before broadcasting. Later changes share a one-second beat.
      if (!this.dirty) this.nextUpdate = Math.max(this.nextUpdate, Date.now() + 180)
      this.dirty = true
    }
    return this.round.snapshot(who)
  }

  watch(id: string, send: (state: object) => void) {
    this.watchers.get(id)?.({ replaced: true })
    this.watchers.set(id, send)
    return () => { if (this.watchers.get(id) === send) this.watchers.delete(id) }
  }

  static async onAuth(): Promise<never> { throw new ServerError(403, 'Use the presentation door') }
  private readonly traffic = new WeakMap<Client, { time: number, count: number }>()
  private withinLimit(client: Client) {
    const now = Date.now()
    const bucket = this.traffic.get(client)
    if (!bucket || now - bucket.time >= 1000) this.traffic.set(client, { time: now, count: 1 })
    else if (++bucket.count > 20) { client.leave(4008); return false }
    return true
  }

  async onCreate({ code, owner, poll }: { code: string, owner: string, poll: Plan }) {
    this.maxClients = 8
    this.autoDispose = false // keep the same run across a lost connection
    await this.setPrivate(true)
    this.round = new Round(code, poll, 2000)
    runs.set(code, { owner, roomId: this.roomId, room: this })
    this.onMessage('ready', client => { if (this.withinLimit(client)) this.sendView(client) })
    this.onMessage('act', (client, value) => {
      const who = this.peers.get(client)
      if (!who || !this.withinLimit(client)) return
      if (!this.round.act(who, value)) {
        client.send('refused')
        this.sendView(client)
        return
      }
      this.controlsChanged = this.dirty = true
    })
    this.clock.setInterval(() => {
      if (Date.now() >= this.expires) this.round.clear()
      if (this.round.expire(Date.now()) || this.controlsChanged || (this.dirty && Date.now() >= this.nextUpdate) || this.round.ended) {
        this.nextUpdate = this.controlsChanged ? 0 : Date.now() + 1000
        const personalize = this.controlsChanged
        this.controlsChanged = false
        const shared = this.round.snapshot({ role: 'guest', id: '' })
        for (const client of this.peers.keys()) this.sendView(client)
        for (const [id, send] of this.watchers) {
          send((personalize || ('correct' in shared && shared.correct !== undefined)) && !this.round.ended ? this.round.snapshot({ role: 'guest', id }) : shared)
        }
        this.dirty = false
      }
      if (this.round.ended) {
        runs.delete(code)
        void this.disconnect()
      }
    }, 40)
  }

  onJoin(client: Client, _: unknown, who: Identity) {
    if (!who || this.round.ended || runs.get(this.round.code)?.roomId !== this.roomId) throw new ServerError(403, 'Inactive seat')
    if (who.role === 'guest') throw new ServerError(403, 'Use the audience page')
    // A reconnect replaces only the same browser in the same role.
    for (const [other, identity] of this.peers) {
      if (identity.id === who.id && identity.role === who.role) {
        this.peers.delete(other)
        other.leave(4001)
      }
    }
    if (who.role === 'remote') {
      this.round.request(who.id)
      if (!this.round.remoteSeat(who.id)) throw new ServerError(409, 'Pairing busy')
      this.controlsChanged = true
    }
    this.peers.set(client, who)
  }

  private sendView(client: Client) {
    const who = this.peers.get(client)
    if (!who) return
    client.send('view', this.round.snapshot(who))
    if (who.role === 'remote' && !this.round.ended && !this.round.remoteSeat(who.id)) {
      this.peers.delete(client)
      client.leave(4002)
    }
  }

  onLeave(client: Client) { this.peers.delete(client) }

  onDispose() {
    this.round.clear()
    this.voters.clear()
    this.watchers.clear()
    this.peers.clear()
    if (runs.get(this.round.code)?.roomId === this.roomId) runs.delete(this.round.code)
  }
}
