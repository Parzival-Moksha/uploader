// The valor book on disk: data/mission-valor.local.json (src/lib/village/mission-valor.ts holds the rules).
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { applyValor, emptyValorBook, type ValorBook } from './village/mission-valor'

const file = () => process.env.OASIS_MISSION_VALOR_STATE || path.join(process.cwd(), 'data', 'mission-valor.local.json')
let chain: Promise<unknown> = Promise.resolve()
const serial = <T,>(job: () => Promise<T>): Promise<T> => { const run = chain.then(job, job); chain = run.catch(() => {}); return run }

async function read(): Promise<ValorBook> {
  try {
    const parsed = JSON.parse(await fs.readFile(file(), 'utf8')) as ValorBook
    return parsed && parsed.v === 1 && parsed.current && Array.isArray(parsed.log) ? parsed : emptyValorBook()
  } catch { return emptyValorBook() }
}

export const readValor = (): Promise<ValorBook> => serial(read)

export function setValor(change: { mission: string; by: string; target: string; valor: number; why?: string }, now = Date.now()): Promise<{ ok: true; book: ValorBook } | { ok: false; error: string }> {
  return serial(async () => {
    const result = applyValor(await read(), { ...change, at: now })
    if ('error' in result) return { ok: false as const, error: result.error }
    await fs.mkdir(path.dirname(file()), { recursive: true })
    // Temp file then rename: a torn write never leaves the book empty with the log lost (Merge Goat, 8 Dec).
    const tmp = `${file()}.${process.pid}.tmp`
    await fs.writeFile(tmp, JSON.stringify(result.book), 'utf8')
    await fs.rename(tmp, file())
    return { ok: true as const, book: result.book }
  })
}
