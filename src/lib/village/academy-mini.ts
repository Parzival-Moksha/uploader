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

export type PosterDetailId = 'time' | 'dock' | 'stars' | 'banner'

export const POSTER_DETAILS: ReadonlyArray<{ id: PosterDetailId; label: string; hint: string; essential: boolean }> = [
  { id: 'time', label: 'Start time', hint: 'when to arrive', essential: true },
  { id: 'dock', label: 'Meeting dock', hint: 'where to meet', essential: true },
  { id: 'stars', label: 'Extra stars', hint: 'sparkle in the sky', essential: false },
  { id: 'banner', label: 'Cheer banner', hint: '“Good luck!” ribbon', essential: false },
]

/** Kind, teaching feedback for the moon-race invitation detail check (time + dock vs decoration). */
export function posterDetailFeedback(picked: readonly PosterDetailId[]): { ok: boolean; message: string } {
  const hasTime = picked.includes('time')
  const hasDock = picked.includes('dock')
  if (hasTime && hasDock) {
    return { ok: true, message: 'Dock 07 and the start time are both right there — guests can actually find the race.' }
  }
  if (picked.length < 2) {
    return { ok: false, message: 'Pick the two facts a guest needs so they can actually show up.' }
  }
  if (!hasTime && !hasDock) {
    return {
      ok: false,
      message: 'Pretty poster — but look at WHERE? / ??:?? at the bottom. Guests still have no idea where to meet or what time to arrive.',
    }
  }
  if (!hasTime) {
    return {
      ok: false,
      message: 'They know it is at Dock 07, but not when to show up — look at ??:?? on the poster. Swap decoration for the start time.',
    }
  }
  return {
    ok: false,
    message: 'They know the start time, but not where to meet — look at WHERE? on the poster. Swap decoration for the meeting dock.',
  }
}

export interface RacePosterOptions {
  showDock?: boolean
  showTime?: boolean
  extraStars?: boolean
  cheerBanner?: boolean
}

// The poster and its downloaded copy use the same fixed art.
export function racePoster(title: string, night: boolean, options: RacePosterOptions = {}) {
  const { name, length } = printedTitle(title.trim() || 'Moon Run')
  const showDock = options.showDock !== false
  const showTime = options.showTime !== false
  const extraStars = options.extraStars === true
  const cheerBanner = options.cheerBanner === true
  const size = Math.min(84, Math.round(1200 / length))
  const ink = night ? '#131135' : '#311731'
  const sky = night ? '#28216a' : '#e95339'
  const shine = night ? '#b9fff4' : '#fff3b7'
  const hot = night ? '#fa5c9d' : '#ffae32'
  const warn = '#fbbf24'
  const leading = night ? 'LIGHT UP THE CRATER' : 'BEAT THE SUNRISE'
  const trail = night ? 'Race by starlight' : 'Race at dawn'
  const dockText = showDock ? 'DOCK 07' : 'WHERE?'
  const timeText = showTime ? `${night ? '22' : '05'}:00` : '??:??'
  const missingAny = !showDock || !showTime
  const baseStars = [[51,184],[248,247],[321,172],[578,42],[595,219],[522,53],[97,258]]
  const bonusStars = extraStars ? [[142,196],[208,162],[380,96],[470,76],[556,144],[170,264],[292,232]] : []
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="424" viewBox="0 0 640 424" role="img" aria-label="An invitation to a fictional moon race">
<rect width="640" height="424" fill="${ink}"/>
<path fill="${sky}" d="M14 14H626V352H14Z"/>
<circle cx="461" cy="225" r="118" fill="${shine}"/>
${night ? `<circle cx="423" cy="208" r="102" fill="${sky}"/>` : ''}
<g fill="${shine}">${[...baseStars, ...bonusStars].map(([x,y]) =>
  `<path transform="translate(${x} ${y})" d="M0 -12L3 -3L10 0L3 3L0 12L-3 3L-10 0L-3 -3Z"/>`).join('')}</g>
${cheerBanner ? `<g transform="translate(38 176)"><rect width="174" height="32" rx="16" fill="${hot}" stroke="${ink}" stroke-width="3"/><text x="87" y="21" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" font-weight="900" letter-spacing="2" fill="${ink}">GOOD LUCK!</text></g>` : ''}
<g fill="${ink}"><path d="M14 315 146 228 173 249 216 218 307 294 421 247 457 269 626 193V355H14Z"/>
<path fill="${hot}" d="M14 340 Q185 242 355 302T626 273V350H14Z"/>
<path d="M14 326 Q200 290 317 324T626 280V357H14Z"/></g>
<g transform="translate(396 238) rotate(-17)">
<path d="M-262 -3H-47L-80 17Z" fill="${shine}"/><path d="M-216 8H-47L-63 25Z" fill="${hot}"/>
<path d="M-70 3L-98 -36L-46 -14L-43 -34Q10 -75 53 -12L110 0L66 23H-65Z" fill="${hot}" stroke="${ink}" stroke-width="6"/>
<path d="M-32 -29Q11 -64 41 -17Z" fill="${shine}"/><path d="M-47 -5H86L12 3L-55 28L-34 4Z" fill="${ink}"/>
</g>
<g font-family="Arial,sans-serif" fill="${shine}" font-weight="900">
<text x="38" y="58" font-size="24" letter-spacing="3">${leading}</text>
<text x="35" y="143" font-size="${size}" textLength="${Math.min(545, 65 * length)}" lengthAdjust="spacingAndGlyphs" stroke="${ink}" stroke-width="6" paint-order="stroke" xml:space="preserve">${name}</text>
<text x="32" y="397" font-size="30">${trail}</text>
${missingAny ? `<rect x="336" y="365" width="282" height="44" rx="8" fill="none" stroke="${warn}" stroke-width="2.5" stroke-dasharray="6 5"/>` : ''}
<text x="606" y="397" text-anchor="end" font-size="26" fill="${missingAny ? warn : hot}">${dockText}  /  ${timeText}</text>
</g></svg>`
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
export const RACE_GAMES = ['firstfilm', 'firstposter', 'firstaudit', 'firstmatch'] as const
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
