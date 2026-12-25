// ░▒▓ FIRST VISIT — is this browser new here? ▓▒░
// The owner, 24 Dec, on the deployed Oasis: "this 3 spells thing should only show for new users". Someone who was here
// before gets neither first question (Build / Shoot / Random / Free Play, and "Choose a spell"), also if they left
// without answering. A reload or a gate in the same tab is still the same visit, and so is a second tab within half an
// hour of the first (Merge Goat, 24 Dec: it used to close the question in the first tab too).

/** When this browser first came (ms); '0': before this was noted. */
const VISITED_KEY = 'oasis-visited-v1'
const SAME_VISIT_MS = 30 * 60_000
const THIS_VISIT_KEY = 'oasis-this-visit'
/** The first quests' own save: a browser of an earlier release has it, and no VISITED_KEY yet. */
const FIRST_QUESTS_KEY = 'oasis-first-quests-v1'

type Store = Pick<Storage, 'getItem' | 'setItem'>
const kept = (pick: () => Storage): Store | null => { try { return typeof window !== 'undefined' ? pick() ?? null : null } catch { return null } }

/** Reads and notes the visit. No storage (private mode): a new visitor. */
export function readReturning(local: Store | null, session: Store | null, at = Date.now()): boolean {
  try {
    const now = session?.getItem(THIS_VISIT_KEY)
    if (now === 'first' || now === 'again') return now === 'again'
    if (!local) return false
    let came = local.getItem(VISITED_KEY)
    if (came === null) {
      const quests = JSON.parse(local.getItem(FIRST_QUESTS_KEY) || 'null') as { decided?: unknown } | null
      came = quests?.decided === true ? '0' : String(at)
      local.setItem(VISITED_KEY, came)
    }
    const before = !(at - Number(came) < SAME_VISIT_MS)
    session?.setItem(THIS_VISIT_KEY, before ? 'again' : 'first')
    return before
  } catch { return false }
}

let answer: boolean | null = null
/** One answer per page: whoever asks first settles it, before anything of this visit has been saved. */
export function isReturningVisitor(): boolean {
  if (typeof window === 'undefined') return false
  answer ??= readReturning(kept(() => window.localStorage), kept(() => window.sessionStorage))
  return answer
}

/** Tests only. */
export function resetFirstVisitForTests(value: boolean | null = null): void { answer = value }
