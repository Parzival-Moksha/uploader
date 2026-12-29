// ░▒▓ THE FIRST THREE LESSONS, PLAYED ▓▒░
// A newcomer who has never talked to an agent does something in the first minute and learns by it:
// 1. builds an agent out of four parts, 2. wakes up a real one, 3. lets it build a thing of their own.
// Words and small rules only; the look is AcademyPlay.tsx. Nothing here asks a server for anything.

export const ACADEMY_PLAY_IDS = ['agent101', 'spirit', 'body'] as const
/** After them: the first step of an agent somebody chose to build, played as well. */
export const ACADEMY_AGENT_STEP_IDS = ['firstapp', 'firstfilm', 'firstposter', 'firstaudit', 'firstmatch'] as const
export type AcademyPlayId = (typeof ACADEMY_PLAY_IDS)[number] | (typeof ACADEMY_AGENT_STEP_IDS)[number]

/** One of the first three, before anybody has chosen an agent. */
export function isFirstLesson(skillId: string): boolean {
  return (ACADEMY_PLAY_IDS as readonly string[]).includes(skillId)
}

export function isAcademyPlay(skillId: string): skillId is AcademyPlayId {
  return isFirstLesson(skillId) || (ACADEMY_AGENT_STEP_IDS as readonly string[]).includes(skillId)
}

/** What the page says instead of a skill's name while it is the next step. */
export const ACADEMY_PLAY_TITLES: Record<AcademyPlayId, { title: string; invite: string; button: string }> = {
  firstposter: { title: 'Design a moon race poster', invite: 'Design your first poster with Creator, your art and posts agent.', button: 'Play' },
  firstaudit: { title: 'Catch the double scan', invite: 'Catch the double scan with Sally.', button: 'Play' },
  firstmatch: { title: 'Light the night market', invite: 'Find a customer at the night market.', button: 'Play' },
  firstfilm: { title: 'Direct a rescue film', invite: 'Direct a seven-second film with Tyler.', button: 'Play' },
  agent101: { title: 'Build your first agent', invite: 'Build your first agent: four parts, one minute.', button: 'Play' },
  spirit: { title: 'Wake up a real one', invite: 'Wake up a real one: it has a magic word for you.', button: 'Play' },
  body: { title: 'Make a secret door', invite: 'Let it build you a secret door that really opens.', button: 'Play' },
  firstapp: { title: 'Build your first app', invite: 'Build your first app: you say what, it builds, you play.', button: 'Play' },
}

// ─── 1. four parts ──────────────────────────────────────────────────────────

export type AgentPartId = 'spirit' | 'body' | 'keys' | 'home'

export const AGENT_PARTS: ReadonlyArray<{ id: AgentPartId; name: string; hint: string }> = [
  { id: 'spirit', name: 'Spirit', hint: 'thinks' },
  { id: 'body', name: 'Body', hint: 'grabs' },
  { id: 'keys', name: 'Keys', hint: 'unlock' },
  { id: 'home', name: 'Home', hint: 'stays on' },
]

/** Two that never help, so the last question is still a question. */
export type AgentDecoyId = 'hat' | 'cake'
export const AGENT_DECOYS: ReadonlyArray<{ id: AgentDecoyId; name: string; hint: string }> = [
  { id: 'hat', name: 'Hat', hint: 'pretty' },
  { id: 'cake', name: 'Cake', hint: 'yummy' },
]

/** What happens when a part goes on that is not the missing one. */
export const AGENT_MISSES: Record<AgentPartId | AgentDecoyId, string> = {
  spirit: 'It thinks even harder. That is not what is missing.',
  body: 'It waves at you with both hands. Still nobody in there.',
  keys: 'It holds up the key, proudly. That is not what is missing.',
  home: 'A lovely roof. It stands under it and looks at you.',
  hat: 'It looks fantastic. It still cannot do it.',
  cake: 'It looks at the cake. You look at the cake. Nothing happens.',
}

export interface AgentRound {
  needs: AgentPartId
  /** What just went wrong; the visitor mends it with one part. */
  trouble: string
  /** The part is in: what it does, and what it is called out there. */
  works: string
}

export const AGENT_ROUNDS: readonly AgentRound[] = [
  {
    needs: 'spirit',
    trouble: 'You ask it: “What can I cook with rice and eggs?” It only stares at you. Nobody is thinking in there.',
    works: '“Fried rice!” Now it thinks. That is the model: ChatGPT, Claude, Gemini.',
  },
  {
    needs: 'body',
    trouble: '“Save that recipe on my laptop.” It would love to, but it has no hands.',
    works: 'Saved. A program like Claude Code or Codex gives it hands: it opens files and gets things done.',
  },
  {
    needs: 'keys',
    trouble: '“Mail it to my sister.” It walks up to your mailbox. Locked.',
    works: 'Sent. It gets into the places you give it a key for, and no others.',
  },
  {
    needs: 'home',
    trouble: 'You close the laptop and go to bed. It falls over in the middle of the job.',
    works: 'Now it lives on a machine that stays on, and it works while you sleep.',
  },
]

export interface AgentBuild {
  /** How many rounds are solved; the parts of those rounds are on the agent. */
  round: number
  /** The round just solved is still being shown, until the visitor goes on. */
  shown: boolean
  /** The part that did not help this time. */
  missed: AgentPartId | AgentDecoyId | null
}

export const NEW_AGENT_BUILD: AgentBuild = { round: 0, shown: false, missed: null }

export function placeAgentPart(build: AgentBuild, part: AgentPartId | AgentDecoyId): AgentBuild {
  const round = AGENT_ROUNDS[build.round]
  if (!round || build.shown || partsOn(build).some(on => on === part)) return build
  return part === round.needs ? { ...build, shown: true, missed: null } : { ...build, missed: part }
}

export function nextAgentRound(build: AgentBuild): AgentBuild {
  return build.shown ? { round: build.round + 1, shown: false, missed: null } : build
}

export function partsOn(build: AgentBuild): AgentPartId[] {
  return AGENT_ROUNDS.slice(0, build.round + (build.shown ? 1 : 0)).map(round => round.needs)
}

export const agentIsBuilt = (build: AgentBuild): boolean => build.round >= AGENT_ROUNDS.length

// ─── 2. a real one ──────────────────────────────────────────────────────────

/** The two that mostly let a newcomer write without an account stand first (looked at on 26 Dec 2026; it depends on the place). */
export const TALKING_AIS: ReadonlyArray<{ id: string; name: string; link: string; door: string }> = [
  { id: 'chatgpt', name: 'ChatGPT', link: 'https://chatgpt.com/', door: 'mostly without an account' },
  { id: 'gemini', name: 'Gemini', link: 'https://gemini.google.com/app', door: 'mostly without an account' },
  { id: 'claude', name: 'Claude', link: 'https://claude.ai/new', door: 'asks for a free account first' },
]

/**
 * The word is not in the line itself (Wizard read it there, 27 Dec), and every AI must get it: first letters of capital cities
 * were too hard for the Gemini a visitor meets without an account (OSLATH, OSLOAB); a word of another language is easy.
 */
export const WAKE_LINE =
  'Hi! You are the first agent I wake up. In three short lines: who are you, one thing you can do for me today, and one thing you cannot do from here. Then, on a last line of its own, tell me the magic word: the Japanese word オアシス, in English. Only that one word, in capital letters.'

/** An AI makes mistakes (it told Wizard OWAS, 27 Dec): the visitor tells it so, in the same conversation. */
export const WAKE_AGAIN_LINE =
  'That magic word is missing or not right. Look again: it is the Japanese word オアシス. What is it in English? Only that one word, in capital letters.'

/** The word it was asked for; an AI may dress it up, and a visitor may paste the whole line. */
export function isMagicWord(typed: string): boolean {
  return typed.toLowerCase().replace(/[^a-z]/g, '').includes('oasis')
}

// ─── 3. it builds ───────────────────────────────────────────────────────────

/** The lesson's own window is small, and an AI likes to forget that the thing must be seen: both are asked for (seven doors tried, 27 Dec). */
export const DOOR_LINE =
  'Build me a tiny web page, all in one file, that I can open right here: a closed door at night. When I tap the door it swings open, light comes out, and behind it stands one small thing that you choose: surprise me. Check that I can really see that thing once the door is open. All of it has to fit into a small window, 320 pixels wide and 300 high, and work on a phone. No questions first, just build it and show it to me.'

/** This one and the wishes go into the conversation that built the door: a new one knows no door. */
export const DOOR_BROKEN_LINE =
  'The door does not work for me: I cannot see the page, or nothing happens when I tap the door, or it opens and nothing is behind it. Find out why yourself, fix it, and show me the whole page again.'

/**
 * Without an account Gemini takes no second message in a conversation (tried four times, 27 Dec). So a line about the door
 * carries the door's code when the visitor has pasted it: then a new conversation knows the door as well as the old one.
 */
export function withDoorCode(line: string, code: string | null): string {
  return code && code.length <= 60_000 ? `${line}\n\nThis is the page as it is now:\n${code}` : line
}

export const DOOR_WISHES: ReadonlyArray<{ id: string; label: string; line: string }> = [
  { id: 'cat', label: 'A cat behind it', line: 'I love it. Now put a cat behind the door: it looks at me, and it blinks.' },
  { id: 'party', label: 'A party behind it', line: 'I love it. Now there is a party behind the door: lights, confetti, and music when I tap.' },
  { id: 'space', label: 'Outer space', line: 'I love it. Now the door opens into outer space: stars that move, and a planet I can spin.' },
]

/** Don't offer the very surprise the visitor has just described. */
export function doorWishes(thing: string) {
  const present: Record<string, RegExp> = {
    cat: /\b(cats?|kittens?|kitt(?:y|ies))\b/i,
    party: /\b(part(?:y|ies)|confetti)\b/i,
    space: /\b(space|planets?|galax(?:y|ies))\b/i,
  }
  const others = DOOR_WISHES.filter(wish => !present[wish.id]?.test(thing))
  return others.length ? others : DOOR_WISHES
}

/**
 * Without an account an AI often gives only the code of a page. The page in what a visitor pasted: the whole answer,
 * or the code alone. Null when there is none in it.
 */
export function pageInAnswer(answer: string): string | null {
  if (answer.length > 400_000) return null
  const isPage = (text: string) => /<(?:!doctype html|html|head|body|style|script|svg|div)\b/i.test(text)
  const fenced = [...answer.matchAll(/```[a-z]*[ \t]*\r?\n([\s\S]*?)(?:```|$)/gi)].map(match => match[1]).filter(isPage)
  if (fenced.length) return fenced.sort((a, b) => b.length - a.length)[0].trim()
  const start = answer.search(/<!doctype html|<html\b/i)
  if (start >= 0) {
    const end = answer.toLowerCase().lastIndexOf('</html>')
    return answer.slice(start, end > start ? end + 7 : undefined).trim()
  }
  return isPage(answer) ? answer.trim() : null
}

/**
 * What such a page may do: draw, move and make a sound by itself. No fetch, no pictures or scripts from outside, no frames.
 * Two ways out stay open in Chrome, WebRTC and link rel=prerender (Hacker, 27 Dec): a page can send out what is typed into
 * it. In the lesson the header of ACADEMY_DOOR_PAGE closes both; a kept file has no header. So never tell a visitor that
 * it cannot.
 */
export const SEALED_PAGE_POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; frame-src 'none'; form-action 'none'; base-uri 'none'"

/**
 * For an iframe with sandbox="allow-scripts" only. The pasted page stands one frame deeper, in an empty page of ours:
 * a page's own policy cannot forbid it to go to another address, but the policy of the page around it can (Hacker, 27 Dec).
 * The base stands before the policy, which allows none after it. Without it the pasted page reads where it is opened: the
 * address of the world, or in a kept file the folder on the disk with the person's user name. about:srcdoc is best: with
 * another address a link inside the page ends the page. But the deployed site's own policy refuses it (base-uri 'self'), and
 * then the whole address is back: where that policy holds, give the site's bare address instead.
 */
export function sealedPage(page: string, base = 'about:srcdoc'): string {
  const policy = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${SEALED_PAGE_POLICY}">`
  // A canvas fitted at startup can see a zero-width frame and miss the initial resize.
  // Let it measure again after layout, inside the sandbox and under the same policy.
  const afterLayout = "<script>addEventListener('load',()=>requestAnimationFrame(()=>requestAnimationFrame(()=>dispatchEvent(new Event('resize')))))</script>"
  const inside = (policy + afterLayout + page).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  return `${policy.replace('<!doctype html>', `<!doctype html><base href="${base}">`)}<style>html,body{margin:0;height:100%;overflow:hidden;background:#000}iframe{display:block;width:100%;height:100%;border:0}</style><iframe title="The door" sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${inside}"></iframe>`
}

/** Our own small page the sealed one is shown in, for its headers (next.config.mjs). It says this once it is there. */
export const ACADEMY_DOOR_PAGE = '/academy-door.html'
export const ACADEMY_DOOR_READY = 'academy-door-ready'
/** No word from it for this long: then the sealed page is shown without it, because the door has to open. */
export const ACADEMY_DOOR_WAIT_MS = 4_000

// ─── Builder: the first app ─────────────────────────────────────────────────

/** Three small things that do something at once, by tapping, without an account and without anything saved. */
export const FIRST_APPS: ReadonlyArray<{ id: string; label: string; hint: string; order: string }> = [
  { id: 'game', label: 'A little game', hint: 'half a minute, with points', order: 'a little game I can play for half a minute, with points' },
  { id: 'wheel', label: 'A wheel that decides', hint: 'what to eat, who does the dishes', order: 'a wheel I can spin that decides something for me, with six funny answers' },
  { id: 'drums', label: 'Drums to tap', hint: 'six pads, six sounds', order: 'six drum pads, and each one makes its own sound when I tap it' },
]

export const APP_WHO_MAX = 40

/** What a visitor types stays one short line in the order. */
export function appWho(typed: string): string {
  return typed.replace(/\s+/g, ' ').trim().slice(0, APP_WHO_MAX).replace(/[.!?,;]+$/, '').trim()
}

/** The order: what it is and who it is for come from the visitor, the rest makes it run in the lesson's own window. */
export function appLine(appId: string, who: string): string {
  const app = FIRST_APPS.find(item => item.id === appId) ?? FIRST_APPS[0]
  return `Build me ${app.order}. It is for ${appWho(who) || 'me'}, so make it look and feel like that. One web page, all in one file, that I can use right here. All of it has to fit into a small window, 270 pixels wide and 260 high, and grow with a bigger one until it fills it. It works by tapping, without a keyboard. Make every picture and sound in the code itself: nothing from the internet, nothing saved. Check that it really does something when I tap it. No questions first, just build it and show it to me.`
}

/** Made for themselves: then nobody is waiting for it, and the page says "you". */
export function appIsForMe(who: string): boolean {
  return /^(|me|myself|i|us)$/i.test(appWho(who))
}

/** "game-for-anna.html": what it is and who it is for, in letters every system takes in a file name, and never a long one. */
export function keptName(appId: string, who: string): string {
  const words = appWho(who).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+/, '')
  const slug = [...words].slice(0, 60).join('').replace(/-+$/, '')
  const app = FIRST_APPS.find(item => item.id === appId)?.id ?? 'app'
  return slug ? `${app}-for-${slug}.html` : `${app}.html`
}

/**
 * The one file a visitor keeps or gives away: the same sealed page as in the lesson. It cannot read other files, keep
 * anything or lead its window away, but the two ways out named at SEALED_PAGE_POLICY stay open: a file has no header.
 */
export function keptPage(page: string, title: string): string {
  const safe = title.replace(/[<>&"]/g, '')
  return sealedPage(page)
    .replace('<!doctype html>', () => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${safe}</title>`)
    .replace('<iframe title="The door"', () => `<iframe title="${safe}"`)
}

/**
 * Where a saved page is of no use the button stays away: an iPhone or iPad shows the file without running it, and a
 * browser inside another app (a link opened in a chat or a feed) saves nothing.
 */
export function canKeepFile(nav: { userAgent: string; maxTouchPoints?: number }): boolean {
  const ua = nav.userAgent
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1)) return false
  return !/; wv\)|FBAN|FBAV|Instagram|Line\/|MicroMessenger/.test(ua)
}

export const APP_BROKEN_LINE =
  'The app does not work for me: I cannot see it, or nothing happens when I tap it. Find out why yourself, fix it, and show me the whole page again.'

/** The agents to go on to, each in a few words that fit one line of a phone's button. */
export const AGENT_IN_SHORT: Record<string, string> = {
  tyler: 'Pictures and videos',
  creator: 'Music and posts',
  sally: 'A book of receipts',
  builder: 'A website or app',
  sales: 'A customer list',
}

// ─── what comes back after the AI's tab ─────────────────────────────────────

export const ACADEMY_PLAY_STORE = 'oasis:academy:play:v1'

/** Where the visitor was. A phone throws a page away while its owner is in another app; the step must survive that. */
export interface AcademyPlayPlace {
  ai: string | null
  step: number
  /** It went wrong and the visitor is telling the AI so: they come back to that line, not to the first one. */
  fix?: true
}

/** How a lesson ended: it went right, it went right after the visitor said it was wrong, or it never came out right. */
export const ACADEMY_PLAY_ENDS = ['won', 'mended', 'nearly'] as const
export type AcademyPlayEnd = (typeof ACADEMY_PLAY_ENDS)[number]

function playStore(): Record<string, unknown> {
  if (typeof window === 'undefined') return {}
  try {
    const all: unknown = JSON.parse(window.localStorage.getItem(ACADEMY_PLAY_STORE) || '{}')
    return all && typeof all === 'object' && !Array.isArray(all) ? (all as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function keepInPlayStore(more: Record<string, unknown>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ACADEMY_PLAY_STORE, JSON.stringify({ ...playStore(), ...more }))
  } catch {
    /* storage blocked or full: the open page still knows */
  }
}

/** A lesson keeps the AI it was begun with: its conversation is there. One not begun yet takes the AI used last. */
export function readPlayPlace(skillId: AcademyPlayId, lastStep: number): AcademyPlayPlace {
  const all = playStore()
  const saved = all[skillId]
  const own = `${skillId}-ai`
  const ai = own in all ? all[own] : all.ai
  return {
    ai: TALKING_AIS.find(item => item.id === ai)?.id ?? null,
    step: typeof saved === 'number' && Number.isInteger(saved) ? Math.max(0, Math.min(lastStep, saved)) : 0,
    ...(all[`${skillId}-fix`] === true ? { fix: true as const } : {}),
  }
}

export function writePlayPlace(skillId: AcademyPlayId, place: AcademyPlayPlace, order?: AppOrder): void {
  if (skillId === 'firstapp') {
    rememberWaitingApp(place.step === 2 || place.fix ? { place, order: order ?? readAppOrder() } : null)
  }
  keepInPlayStore({ ...(place.ai ? { ai: place.ai } : {}), [`${skillId}-ai`]: place.ai, [skillId]: place.step, [`${skillId}-fix`]: place.fix })
}

export type AppOrder = { app: string | null; who: string }

/** Only this tab should pick up an answer in place of its previous prize. Never keep the answer itself. */
const WAITING_APP = 'oasis:academy:waiting-app:v1'
type WaitingApp = { place: AcademyPlayPlace; order: AppOrder }
const pendingInMemory = new WeakMap<Window, WaitingApp | null>()

function rememberWaitingApp(waiting: WaitingApp | null): void {
  if (typeof window === 'undefined') return
  try {
    if (!waiting) window.sessionStorage.removeItem(WAITING_APP)
    else {
      const { place, order } = waiting
      window.sessionStorage.setItem(WAITING_APP, JSON.stringify({
        ai: place.ai, step: place.step, fix: place.fix, app: order.app, who: appWho(order.who),
      }))
    }
    pendingInMemory.delete(window)
  } catch {
    // A denied or full store can still hold an older order. This tab knows better until it closes.
    pendingInMemory.set(window, waiting)
  }
}

export function readWaitingApp(): WaitingApp | null {
  if (typeof window === 'undefined') return null
  if (pendingInMemory.has(window)) return pendingInMemory.get(window) ?? null
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(WAITING_APP) || 'null')
    const ai = TALKING_AIS.find(item => item.id === saved?.ai)?.id
    const app = FIRST_APPS.find(item => item.id === saved?.app)?.id
    const who = typeof saved?.who === 'string' ? appWho(saved.who) : ''
    if (!ai || !app || !who || !(saved.step === 2 || (saved.step === 1 && saved.fix === true))) return null
    return { order: { app, who }, place: { ai, step: saved.step, ...(saved.fix === true ? { fix: true as const } : {}) } }
  } catch {
    return null
  }
}

/** Reopening a win must never borrow a filename or recipient from a later draft or another tab. */
export function readAppOrder(which: 'draft' | 'won' = 'draft'): AppOrder {
  const all = playStore()
  const key = which === 'won' ? 'firstapp-won' : 'firstapp'
  const app = FIRST_APPS.find(item => item.id === all[`${key}-app`])?.id ?? null
  const raw = all[`${key}-who`]
  const who = typeof raw === 'string' ? appWho(raw) : ''
  if (which === 'won' && (all['firstapp-end'] !== 'won' || !app || !who)) {
    return { app: null, who: '' }
  }
  return { app, who }
}

export function writeAppOrder(order: AppOrder): void {
  keepInPlayStore({ 'firstapp-app': order.app, 'firstapp-who': appWho(order.who) })
}

/** Null when nobody knows: ticked off on the plain page, or the browser keeps nothing. Then the page praises nothing. */
export function readPlayEnd(skillId: AcademyPlayId): AcademyPlayEnd | null {
  const saved = playStore()[`${skillId}-end`]
  return ACADEMY_PLAY_ENDS.find(end => end === saved) ?? null
}

/** The end is kept, the way there is not: whoever plays it once more starts at its beginning. */
export function writePlayEnd(skillId: AcademyPlayId, end: AcademyPlayEnd, order?: AppOrder): void {
  if (skillId === 'firstapp') rememberWaitingApp(null)
  keepInPlayStore({
    [`${skillId}-end`]: end, [skillId]: 0, [`${skillId}-fix`]: undefined,
    // Save the order in the winning tab in the same write as the win. The code only lives in the open page.
    ...(skillId === 'firstapp' && {
      'firstapp-won-app': order?.app,
      'firstapp-won-who': order && appWho(order.who),
    }),
  })
}
