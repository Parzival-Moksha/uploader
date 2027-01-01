import 'server-only'

import { promises as fs } from 'node:fs'
import path from 'node:path'

import { withMissionLock } from '../../../packages/oasis-agent-engine/src/mission-file-lock.js'
import { missionsDir } from '@/lib/oasis-settings'
import { profileFollowsMindcraft } from '@/lib/profile-xp'
import { hasKeptBookMarker } from '@/lib/work-book-guard'
import { claimedQuestIds, workVowPath } from '@/lib/work-vow-server'
import { answerCarbonMission, isCarbonFile, parseCarbonMission } from '@/lib/village/carbon-missions'
import { questionsDir } from '@/lib/village/carbon-server'
import { isMissionFile } from '@/lib/village/village-missions'
import { localDay } from '@/lib/village/work-vow'

export interface WelcomeMissionSpec {
  step: 'move' | 'look' | 'dash' | 'jump' | 'talk-anorak'
  file: string
  title: string
  summary: string
}

export const WELCOME_MISSIONS: readonly WelcomeMissionSpec[] = [
  {
    step: 'move',
    file: 'welcome-step-move.md',
    title: 'Move',
    summary: 'Walk in all four directions (W, A, S, D on desktop, or move with the bottom-left stick on mobile).',
  },
  {
    step: 'look',
    file: 'welcome-step-look.md',
    title: 'Look',
    summary: 'Turn the camera to look around the Oasis (drag empty ground or right-drag on desktop, swipe on mobile).',
  },
  {
    step: 'dash',
    file: 'welcome-step-run.md',
    title: 'Run',
    summary: 'Hold Shift while moving (or hold Run on mobile) to pick up speed.',
  },
  {
    step: 'jump',
    file: 'welcome-step-jump.md',
    title: 'Jump',
    summary: 'Press Space (or tap Jump on mobile) to leap into the air.',
  },
  {
    step: 'talk-anorak',
    file: 'welcome-step-talk-anorak.md',
    title: 'Talk to Anorak',
    summary: 'Walk up to Anorak under the gold exclamation mark and press E (or tap Talk on mobile).',
  },
] as const

const WELCOME_SEED_MARKER = '.welcome-seeded'
const WELCOME_SEEDING_MARKER = '.welcome-seeding'
const WELCOME_STEP_HEADER = 'oasis-welcome-step'
const BY_STEP = new Map<string, WelcomeMissionSpec>(WELCOME_MISSIONS.map(m => [m.step, m]))

export function welcomeStepTitle(step: string): string {
  return BY_STEP.get(step)?.title ?? `First step: ${step}`
}

function welcomeMissionMarkdown(spec: WelcomeMissionSpec, date: string): string {
  // priority = (5 * 5 * 5) / 125 = 1.0 -> multiplier 10 -> minutes 2.5 => expectedXp = 25 XP.
  return [
    'state: open',
    'kind: task',
    `asked: ${date}`,
    'by: Anorak',
    'group: only-you',
    `${WELCOME_STEP_HEADER}: ${spec.step}`,
    'score: ease 5 · impact 5 · urgency 5',
    'minutes: 2.5',
    'blocks: Your first steps in the Oasis',
    '',
    `# ${spec.title}`,
    '',
    spec.summary,
    '',
    'Reward: +25 XP in Mindcraft (once ever).',
    '',
  ].join('\n')
}

function hasWelcomeStepHeader(raw: string, step: string): boolean {
  const lines = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  for (const line of lines) {
    if (!line.trim()) break
    const colon = line.indexOf(':')
    if (colon < 0 || line.startsWith('#')) break
    if (line.slice(0, colon).trim().toLowerCase() === WELCOME_STEP_HEADER) {
      return line.slice(colon + 1).trim() === step
    }
  }
  return false
}

async function isOasisWelcomeFile(filePath: string, step: string): Promise<boolean> {
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    return hasWelcomeStepHeader(raw, step)
  } catch {
    return false
  }
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target)
    return true
  } catch {
    return false
  }
}

async function hasMatchingFiles(dir: string, predicate: (name: string) => boolean): Promise<boolean> {
  try {
    const names = await fs.readdir(dir)
    return names.some(predicate)
  } catch {
    return false
  }
}

/**
 * True ONLY for a genuinely empty local install (no work book, no .kept marker, no existing Carbon/Silicon
 * missions, and not already seeded) OR a previously proven fresh install whose welcome seed was interrupted
 * after recording `.welcome-seeding` and before writing `.welcome-seeded`. Existing players — the owner
 * included — always get false and their files are never touched, even if a file shares a welcome filename.
 */
export async function isBrandNewInstallForWelcomeMissions(): Promise<boolean> {
  if (!profileFollowsMindcraft()) return false
  const qDir = questionsDir()
  const mDir = missionsDir()
  const book = workVowPath()
  if (await exists(path.join(qDir, WELCOME_SEED_MARKER))) return false
  if (await exists(path.join(qDir, WELCOME_SEEDING_MARKER))) return true
  if (await exists(book)) return false
  if (await hasKeptBookMarker(book)) return false
  if (await hasMatchingFiles(qDir, isCarbonFile)) return false
  if (await hasMatchingFiles(mDir, isMissionFile)) return false
  return true
}

let seedChain: Promise<unknown> = Promise.resolve()

async function reconcilePaidWelcomeMissions(now = Date.now()): Promise<void> {
  if (!profileFollowsMindcraft()) return
  const qDir = questionsDir()
  // Only reconcile installs that actually went through welcome seeding (never touch existing players).
  const seeded = (await exists(path.join(qDir, WELCOME_SEED_MARKER))) || (await exists(path.join(qDir, WELCOME_SEEDING_MARKER)))
  if (!seeded) return
  const paidIds = await claimedQuestIds().catch(() => new Set<string>())
  if (paidIds.size === 0) return
  for (const spec of WELCOME_MISSIONS) {
    if (!paidIds.has(`first-step:${spec.step}`)) continue
    await markWelcomeMissionDone(spec.step, now).catch(() => {})
  }
}

/** Seed the five default welcome missions once on a brand-new empty data folder. No-op for existing players. */
export async function ensureWelcomeMissionsIfFresh(now = Date.now()): Promise<boolean> {
  const run = seedChain.then(async () => {
    if (!(await isBrandNewInstallForWelcomeMissions())) {
      await reconcilePaidWelcomeMissions(now)
      return false
    }
    const qDir = questionsDir()
    const date = localDay(now)
    await fs.mkdir(qDir, { recursive: true })
    const seedingMarker = path.join(qDir, WELCOME_SEEDING_MARKER)
    // Record seed intent durably BEFORE the first mission write so an early EIO (including on the
    // first file during a work heartbeat) resumes cleanly on the next read even after work-vow exists.
    try {
      await fs.writeFile(seedingMarker, `${date}\n`, { encoding: 'utf8', flag: 'wx' })
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
    for (const spec of WELCOME_MISSIONS) {
      const target = path.join(qDir, spec.file)
      try {
        await fs.writeFile(target, welcomeMissionMarkdown(spec, date), { encoding: 'utf8', flag: 'wx' })
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      }
    }
    try {
      await fs.writeFile(path.join(qDir, WELCOME_SEED_MARKER), `${date}\n`, { encoding: 'utf8', flag: 'wx' })
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
    await fs.unlink(seedingMarker).catch(() => {})
    await reconcilePaidWelcomeMissions(now)
    return true
  })
  seedChain = run.catch(() => {})
  return run
}

/**
 * Called before background work-book writes (such as the first `/api/village/work` heartbeat) that could
 * create the very first `work-vow.local.json`. Returns `true` only once eligibility is durably settled
 * (existing install, `.welcome-seeded`, or `.welcome-seeding` on disk). If a fresh install cannot even
 * record `.welcome-seeding` (e.g. transient EIO), returns `false` so the caller refuses to create the
 * first work book and fresh eligibility remains recoverable once storage returns.
 */
export async function ensureWelcomeSeedIntentBeforeWorkBook(now = Date.now()): Promise<boolean> {
  if (!profileFollowsMindcraft()) return true
  try {
    await ensureWelcomeMissionsIfFresh(now)
    return true
  } catch {
    const qDir = questionsDir()
    if (await exists(path.join(qDir, WELCOME_SEED_MARKER))) return true
    if (await exists(path.join(qDir, WELCOME_SEEDING_MARKER))) return true
    return !(await isBrandNewInstallForWelcomeMissions())
  }
}

/**
 * True when a local install is eligible to claim a newcomer welcome step's once-ever +25 XP:
 * either this install carries a welcome seed marker (`.welcome-seeded` / `.welcome-seeding`) or
 * an Oasis-owned welcome mission file with the `oasis-welcome-step` header. Existing players —
 * even with a user-authored file that happens to share a welcome filename — return false.
 */
export async function canClaimWelcomeStepOnLocal(step: string): Promise<boolean> {
  if (!profileFollowsMindcraft()) return false
  const spec = BY_STEP.get(step)
  if (!spec) return false
  const qDir = questionsDir()
  if (await exists(path.join(qDir, WELCOME_SEED_MARKER))) return true
  if (await exists(path.join(qDir, WELCOME_SEEDING_MARKER))) return true
  return isOasisWelcomeFile(path.join(qDir, spec.file), spec.step)
}

/**
 * Mark a seeded welcome mission done in Mindcraft when its in-world first step completes.
 * Never creates a file for an existing player and never rewrites a user-authored file lacking
 * the Oasis welcome-step header.
 */
export async function markWelcomeMissionDone(step: string, now = Date.now()): Promise<boolean> {
  if (!profileFollowsMindcraft()) return false
  const spec = BY_STEP.get(step)
  if (!spec) return false
  const target = path.join(questionsDir(), spec.file)
  if (!(await exists(target))) return false
  return withMissionLock(target, async () => {
    let raw: string
    try {
      raw = await fs.readFile(target, 'utf8')
    } catch {
      return false
    }
    if (!hasWelcomeStepHeader(raw, spec.step)) return false
    const parsed = parseCarbonMission(spec.file, raw)
    if (parsed.state === 'answered') return false
    const next = answerCarbonMission(raw, {
      answer: 'Completed in the Oasis (+25 XP).',
      state: 'answered',
      date: localDay(now),
      took: 1,
    })
    await fs.writeFile(target, next, 'utf8')
    return true
  })
}
