// ░▒▓ COMPANY MINDCRAFT, server side — this Oasis's card and the teammates' pasted cards ▓▒░
// The person's name and the pasted cards live in data/company-cards.local.json (OASIS_COMPANY_CARDS). The own card is
// built fresh from the work book each time. Served only by /api/village/company (local requests only).

import { promises as fs } from 'node:fs'
import path from 'node:path'

import { workDaySummary } from './work-vow-server'
import { localDay } from './village/work-vow'
import { buildCompanyCard, cleanCompanyName, combineCompanyCards, parseCompanyCard, type CompanyBoard, type CompanyCard } from './village/company-mindcraft'

interface CompanyFile {
  me: string | null
  cards: CompanyCard[]
}

export interface CompanyState {
  /** The name set in this Oasis; null until set (the card then says "Me"). */
  me: string | null
  day: string
  card: CompanyCard
  teammates: CompanyCard[]
  board: CompanyBoard
}

const KEEP_CARDS = 60
const KEEP_DAYS = 14

export function companyCardsPath(): string {
  if (!process.env.OASIS_COMPANY_CARDS && (process.env.VITEST || process.env.VITEST_WORKER_ID || process.env.NODE_ENV === 'test')) throw new Error('a test run must set OASIS_COMPANY_CARDS (the data fence does)')
  return process.env.OASIS_COMPANY_CARDS || path.join(process.cwd(), 'data', 'company-cards.local.json')
}

/** No file yet is an empty list; an unreadable file is an error, never overwritten. */
async function readFile(): Promise<CompanyFile> {
  let text: string
  try { text = await fs.readFile(companyCardsPath(), 'utf8') } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { me: null, cards: [] }
    throw error
  }
  const raw = JSON.parse(text.replace(/^\uFEFF/, '')) as { me?: unknown; cards?: unknown }
  const cards = Array.isArray(raw.cards) ? raw.cards.map(card => parseCompanyCard(card)).filter((card): card is CompanyCard => Boolean(card)) : []
  return { me: cleanCompanyName(raw.me), cards }
}

async function writeFile(file: CompanyFile): Promise<void> {
  const target = companyCardsPath()
  await fs.mkdir(path.dirname(target), { recursive: true })
  const temp = `${target}.${process.pid}.tmp`
  await fs.writeFile(temp, JSON.stringify(file, null, 2), 'utf8')
  await fs.rename(temp, target)
}

let chain: Promise<unknown> = Promise.resolve()
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = chain.then(work, work)
  chain = next.catch(() => undefined)
  return next
}

const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase()

async function stateOf(file: CompanyFile, now: number): Promise<CompanyState> {
  const day = localDay(now)
  const card = buildCompanyCard(file.me || 'Me', await workDaySummary(day, now))
  const teammates = file.cards.filter(c => c.day === day && !same(c.user, card.user))
  return { me: file.me, day, card, teammates, board: combineCompanyCards([card, ...teammates], day) }
}

export function companyState(now = Date.now()): Promise<CompanyState> {
  return serial(async () => stateOf(await readFile(), now))
}

export type CompanyEdit =
  | { me: unknown }
  | { card: unknown }
  | { remove: { user: unknown; day: unknown } }

/** Apply one edit; returns the new state, or an error a person can read. */
export function editCompany(edit: CompanyEdit, now = Date.now()): Promise<{ state?: CompanyState; error?: string }> {
  return serial(async () => {
    const file = await readFile()
    if ('me' in edit) {
      const name = cleanCompanyName(edit.me)
      if (!name) return { error: 'A name, please.' }
      file.me = name
      file.cards = file.cards.filter(c => !same(c.user, name))
    } else if ('card' in edit) {
      const card = parseCompanyCard(edit.card)
      if (!card) return { error: 'That is not a Company Mindcraft card.' }
      if (same(card.user, file.me || 'Me')) return { error: 'That card has your own name. Your card is made from your own book.' }
      const oldest = localDay(now - KEEP_DAYS * 86_400_000)
      file.cards = [...file.cards.filter(c => !(same(c.user, card.user) && c.day === card.day) && c.day >= oldest), card].slice(-KEEP_CARDS)
    } else if ('remove' in edit) {
      const user = cleanCompanyName(edit.remove?.user)
      const day = typeof edit.remove?.day === 'string' ? edit.remove.day : null
      if (!user || !day) return { error: 'Which card?' }
      file.cards = file.cards.filter(c => !(same(c.user, user) && c.day === day))
    } else {
      return { error: 'Unknown edit.' }
    }
    await writeFile(file)
    return { state: await stateOf(file, now) }
  })
}
