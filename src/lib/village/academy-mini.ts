export const RACE_TITLE_MAX = 24

// Only interpolate a name into SVG text nodes. The count is for sizing before escaping.
function printedTitle(title: string) {
  const letters = Array.from(title.trim().replace(/[^\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, ' '))
  const clean = letters.length > RACE_TITLE_MAX ? letters.slice(0, RACE_TITLE_MAX - 1).join('') + '…' : letters.join('')
  return {
    name: clean.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    length: Math.min(letters.length, RACE_TITLE_MAX),
  }
}

// Every slip belongs to the fictional spaceport race. No personal receipts are involved.
export const receipts = [
  { ref: 'R-17', item: 'Fuel', coins: 8 },
  { ref: 'K-05', item: 'Flags', coins: 5 },
  { ref: 'R-18', item: 'Fuel', coins: 8 },
  { ref: 'R-17', item: 'Fuel', coins: 8 },
] as const

type Slip = { ref: string; item: string; coins: number }

export function slipsFor(round: number): readonly Slip[] {
  if (!round) return receipts
  const charge = 4 + round % 7
  const slips = [
    { ref: 'F-21', item: 'Food', coins: charge },
    { ref: 'P-18', item: 'Prizes', coins: 10 },
    { ref: 'F-21', item: 'Food', coins: charge },
    { ref: 'F-12', item: 'Food', coins: charge },
  ]
  const i = round % 4
  return [...slips.slice(i), ...slips.slice(0, i)]
}

/** Only a matching pair of different slips can remove a charge. */
export function auditedTotal(a: number, b: number, slips: ReadonlyArray<Slip> = receipts): number | null {
  const first = slips[a]
  const second = slips[b]
  if (!first || !second || a === b || first.ref !== second.ref) return null
  return slips.reduce((sum, receipt, index) => sum + (index === b ? 0 : receipt.coins), 0)
}

export const lampStalls = [
  { id: 'ice', shop: 'Ice stand', request: 'We need a freezer.', why: 'A lamp cannot keep their ice cold.' },
  { id: 'tea', shop: 'Tea stall', request: 'No light. No plugs.', why: 'The stall needs a light that works without a plug.' },
  { id: 'track', shop: 'Track crew', request: 'We need seats.', why: 'They need seats for fans. Try another stall.' },
] as const

/** A made-up customer can say yes here. No contacts or messages. */
export function answerFor(id: string, pitch: string): 'yes' | 'miss' | 'ask' {
  if (id !== 'tea') return 'miss'
  return pitch === 'power' ? 'yes' : 'ask'
}

export type RacePrize = { page: string; name: string; caption: string; art: string }
export const RACE_GAMES = ['firstaudit', 'firstmatch'] as const
export type RaceGame = typeof RACE_GAMES[number]

// Four tiny locally drawn prizes at most, in memory. Never keep pasted apps, messages or code here.
const shelf = new WeakMap<Window, Map<RaceGame, RacePrize>>()
export function racePrize(id: string) {
  return typeof window === 'undefined' ? undefined : shelf.get(window)?.get(id as RaceGame)
}

export function putRacePrize(id: RaceGame, prize: RacePrize) {
  if (typeof window === 'undefined') return
  const prizes = shelf.get(window) ?? new Map<RaceGame, RacePrize>()
  prizes.set(id, prize)
  shelf.set(window, prizes)
}

export function printArt(art: string): string {
  return `<style>body{display:grid;place-items:center;min-height:100dvh;background:#120d25;margin:0}svg{width:100%;height:auto;max-height:100dvh}</style>${art}`
}

/** Only the artwork carries the poster title. The filenames always use fixed game values. */
export function marketPrint(total?: number, title = ''): RacePrize {
  const sale = total === undefined
  const { name, length } = printedTitle(title)
  const card = sale ? 'SOLD' : 'FILED'
  const caption = sale ? 'One lamp for the tea stall' : `Three receipts · ${total} coins`
  const fill = sale ? '#ffae49' : '#f8eab9'
  const art = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <rect width="640" height="360" fill="${sale ? '#272151' : '#7c3241'}"/>
  <rect x="27" y="24" rx="14" width="586" height="312" fill="${fill}"/>
  <rect x="40" y="36" rx="10" width="560" height="288" fill="none" stroke="#49203b" stroke-width="2" stroke-dasharray="6 6"/>
  <g font-family="Arial, sans-serif" font-weight="bold" text-anchor="middle" fill="#331b37">
    ${name
      ? `<text x="320" y="91" font-size="32" textLength="${Math.min(495, 24 * length)}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">${name}</text>`
      : '<text x="320" y="91" font-size="24" letter-spacing="5">MOON RACE · 07</text>'}
    <text x="320" y="213" font-size="120" transform="rotate(-5 320 172)" fill="#b53a37">${card}</text>
    <text x="320" y="287" font-size="34">${caption}</text>
  </g></svg>`
  return { page: printArt(art), art, caption, name: sale ? 'tea-stall.html' : `race-${total}-coins.html` }
}
