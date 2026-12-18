// ░▒▓ COMPANY MINDCRAFT — the team's day, from each person's own Oasis ▓▒░
// Each Oasis makes a small card from its own work book: who (the person's name), the day, their own minutes (Carbon),
// and their agents' hours (Silicon: gross = inside turns plus helpers, net = inside turns alone). Names and numbers
// only: never a prompt, a path, a mission title or a key. A teammate's card arrives by hand (copied, sent in any chat,
// pasted): no network surface. Every agent on a card belongs to that card's person, whatever the card says.
// Pure: the server side (company-mindcraft-server.ts) reads the book and keeps the pasted cards.

import type { WorkDaySummary } from './work-vow'

export interface CompanyAgent {
  name: string
  /** Whose agent it is: always the card's person. */
  owner: string
  /** Inside the agent's turns plus its helpers' time. */
  grossSec: number
  /** Inside the agent's own turns, minus time it only waited on helpers. */
  netSec: number
  /** Not recorded per agent yet: null. */
  tokens: number | null
}

export interface CompanyCard {
  v: 1
  user: string
  day: string
  carbonMin: number
  agents: CompanyAgent[]
}

export interface CompanyUserRow {
  user: string
  carbonMin: number
  siliconGrossSec: number
  siliconNetSec: number
  agents: number
}

export interface CompanyLeader {
  rank: number
  user: string
  carbonMin: number
  siliconNetMin: number
  /** Minutes of work: the person's own plus their agents' net. */
  score: number
}

export interface CompanyBoard {
  day: string
  users: CompanyUserRow[]
  /** Every agent of every card, most net time first. */
  agents: CompanyAgent[]
  leaderboard: CompanyLeader[]
}

export const COMPANY_MAX_AGENTS = 40
export const COMPANY_NAME_MAX = 40
export const COMPANY_CARD_MAX_CHARS = 16_000
const DAY_SECONDS = 86_400
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/** A display name: printable, no markup brackets, one line, at most 40 characters; null when nothing is left. */
export function cleanCompanyName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let out = ''
  for (const ch of value) {
    const code = ch.codePointAt(0) || 0
    if (code < 0x20 || (code >= 0x7f && code < 0xa0) || ch === '<' || ch === '>' || code === 0x2028 || code === 0x2029) out += ' '
    else out += ch
  }
  const name = Array.from(out.replace(/\s+/g, ' ').trim()).slice(0, COMPANY_NAME_MAX).join('').trim()
  return name || null
}

function cleanNumber(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  return Math.min(max, Math.round(value))
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** This Oasis's card for a day, from its own work book's day summary. */
export function buildCompanyCard(user: string, summary: Pick<WorkDaySummary, 'date' | 'seconds' | 'agentHours'>): CompanyCard {
  const owner = cleanCompanyName(user) || 'Me'
  const agents: CompanyAgent[] = []
  for (const h of summary.agentHours?.agents || []) {
    const name = cleanCompanyName(h.name)
    if (!name) continue
    agents.push({
      name,
      owner,
      grossSec: cleanNumber(h.totalSeconds, DAY_SECONDS * 7) ?? 0,
      netSec: cleanNumber(h.ownSeconds, DAY_SECONDS * 7) ?? 0,
      tokens: null,
    })
    if (agents.length >= COMPANY_MAX_AGENTS) break
  }
  return { v: 1, user: owner, day: summary.date, carbonMin: round1(Math.max(0, summary.seconds || 0) / 60), agents }
}

/** A pasted card (text or object), checked field by field; null when it is not a card. */
export function parseCompanyCard(raw: unknown): CompanyCard | null {
  let value = raw
  if (typeof raw === 'string') {
    if (raw.length > COMPANY_CARD_MAX_CHARS) return null
    try { value = JSON.parse(raw.trim()) } catch { return null }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const r = value as Record<string, unknown>
  if (r.v !== 1) return null
  const user = cleanCompanyName(r.user)
  const day = typeof r.day === 'string' && DAY_RE.test(r.day) ? r.day : null
  const carbon = typeof r.carbonMin === 'number' && Number.isFinite(r.carbonMin) && r.carbonMin >= 0 ? Math.min(1440, round1(r.carbonMin)) : null
  if (!user || !day || carbon === null || !Array.isArray(r.agents)) return null
  const agents: CompanyAgent[] = []
  for (const entry of r.agents) {
    if (agents.length >= COMPANY_MAX_AGENTS) break
    if (!entry || typeof entry !== 'object') continue
    const a = entry as Record<string, unknown>
    const name = cleanCompanyName(a.name)
    if (!name) continue
    const tokens = typeof a.tokens === 'number' && Number.isFinite(a.tokens) && a.tokens >= 0 ? Math.min(1e13, Math.round(a.tokens)) : null
    agents.push({
      name,
      owner: user,
      grossSec: cleanNumber(a.grossSec, DAY_SECONDS * 7) ?? 0,
      netSec: cleanNumber(a.netSec, DAY_SECONDS * 7) ?? 0,
      tokens,
    })
  }
  return { v: 1, user, day, carbonMin: carbon, agents }
}

const sameUser = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase()

/** The team's day: one row per person (a later card for the same person wins), every agent, and the leaderboard. */
export function combineCompanyCards(cards: CompanyCard[], day: string): CompanyBoard {
  const byUser: CompanyCard[] = []
  for (const card of cards) {
    if (card.day !== day) continue
    const at = byUser.findIndex(other => sameUser(other.user, card.user))
    if (at >= 0) byUser[at] = card
    else byUser.push(card)
  }
  const users: CompanyUserRow[] = byUser.map(card => ({
    user: card.user,
    carbonMin: card.carbonMin,
    siliconGrossSec: card.agents.reduce((sum, a) => sum + a.grossSec, 0),
    siliconNetSec: card.agents.reduce((sum, a) => sum + a.netSec, 0),
    agents: card.agents.length,
  }))
  const agents = byUser.flatMap(card => card.agents.map(a => ({ ...a, owner: card.user })))
    .sort((a, b) => b.netSec - a.netSec || b.grossSec - a.grossSec || a.name.localeCompare(b.name))
  const leaderboard = users
    .map(u => ({ user: u.user, carbonMin: u.carbonMin, siliconNetMin: round1(u.siliconNetSec / 60), score: round1(u.carbonMin + u.siliconNetSec / 60) }))
    .sort((a, b) => b.score - a.score || a.user.localeCompare(b.user))
    .map((row, index) => ({ rank: index + 1, ...row }))
  return { day, users, agents, leaderboard }
}
