// What the Upgrade button says about itself (the owner asked five times, 1 Dec: "it says seven newer... is it the last
// build, and who triggers the builds?"; Anorak 15:13 gave the words): which build runs, which waits, how long a switch
// takes, and what is not built yet and who decides. Pure, for the button's tooltip or the line under it (Hipster).
//   'Running: the build from 14:50. Ready: the build from 16:15 (press to switch, about 15 seconds).
//    7 newer changes are not built yet: Anorak orders a build when they are worth seeing.'

export interface UpgradeSummaryInput {
  running?: { at?: string | null } | null
  ready?: { at?: string | null } | null
  phase?: string
  /** waiting | building | checking | ready (route `stage`). */
  stage?: string | null
  step?: string | null
  startedAt?: string | number | null
  /** Commits past the newest build (the route's `unbuilt`; else `newer.count`). */
  unbuilt?: number | null
  newer?: { count?: number } | null
  /** The last clean commit (route `clean`): a Build press makes it; `newer` changes past it don't build yet. */
  clean?: { commit?: string; newer?: number | null } | null
}

const hhmm = (t: string | number | null | undefined): string | null => {
  if (t === null || t === undefined || t === '') return null
  const d = new Date(t)
  return Number.isNaN(d.getTime()) ? null : d.toTimeString().slice(0, 5)
}

export function upgradeSummary(s: UpgradeSummaryInput | null): string {
  if (!s) return ''
  const parts: string[] = []
  const run = hhmm(s.running?.at)
  if (run) parts.push(`Running: the build from ${run}.`)
  const ready = hhmm(s.ready?.at)
  if (s.phase === 'building' || s.phase === 'proving') {
    const started = hhmm(s.startedAt)
    // The owner, 1 Dec 21:30: "why is it so slow?": most of it is waiting behind another heavy job; say so.
    if (s.stage === 'waiting') parts.push(`Waiting for another job${s.step && /cool/.test(s.step) ? ' (the laptop cools first)' : ''}: the build${started ? ` (asked ${started})` : ''} starts when it ends.`)
    else parts.push(`${s.stage === 'checking' ? 'Checking the new copy' : 'Building now'}${started ? ` (started ${started})` : ''}: it is offered here when it is ready, about 5 to 10 minutes.`)
  } else if (ready && ready !== run) {
    parts.push(`Ready: the build from ${ready} (press to switch, about 15 seconds).`)
  }
  const n = s.unbuilt ?? s.newer?.count ?? 0
  if (n > 0) parts.push(`${n} newer change${n === 1 ? ' is' : 's are'} not built yet: Anorak orders a build when they are worth seeing.`)
  // Anorak, 1 Dec 22:56: the newest changes may not build yet; a press builds the last clean commit, never a failing one.
  const broken = s.clean?.newer ?? 0
  if (n > 0 && broken > 0) parts.push(`The newest ${broken === 1 ? 'change does' : `${broken} changes do`} not build yet: a press builds up to the last clean one.`)
  else if (!parts.some((p) => /^(Ready|Building|Waiting|Checking)/.test(p))) parts.push('Nothing newer to build.')
  return parts.join(' ')
}
