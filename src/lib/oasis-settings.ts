// Where this machine keeps things (server side). The same file the agent engine reads
// (packages/oasis-agent-engine/src/settings.js): data/oasis-settings.local.json, not in git.
// An environment variable wins over the file. Read fresh when the file changed, so no restart is needed.
import fs from 'node:fs'
import path from 'node:path'

export type OasisSettingKey = 'missionsDir' | 'grillFile' | 'academyDir' | 'anorakProCwd' | 'studioDir' | 'studioAgent' | 'showsDir' | 'pillRoot'

const ENV: Record<OasisSettingKey, string> = {
  missionsDir: 'OASIS_MISSIONS_DIR',
  grillFile: 'OASIS_GRILL_FILE',
  academyDir: 'OASIS_ACADEMY_DIR',
  anorakProCwd: 'OASIS_ANORAK_PRO_CWD',
  // The Studio (lib/studio/studio.ts): where picked clips and finished videos are kept, and the villager Make Video
  // speaks to (a name; Tyler unless set).
  studioDir: 'OASIS_STUDIO_DIR',
  studioAgent: 'OASIS_STUDIO_AGENT',
  // The Studio's show files (show worlds, step 2: lib/studio/shows-server.ts), one per show; else data/shows.
  showsDir: 'OASIS_SHOWS_DIR',
  // The 3D Pill Deck (lib/pill-deck/deck-server.ts): the harvest folder; else data/pill-deck.
  pillRoot: 'OASIS_PILL_ROOT',
}

export function settingsFile(): string {
  // A test run without its own redirect fails here instead of reading his folders (src/test-utils/data-fence.ts).
  if (!process.env.OASIS_SETTINGS_FILE && (process.env.VITEST || process.env.VITEST_WORKER_ID || process.env.NODE_ENV === 'test')) throw new Error('a test run must set OASIS_SETTINGS_FILE (the data fence does)')
  return process.env.OASIS_SETTINGS_FILE || path.join(process.cwd(), 'data', 'oasis-settings.local.json')
}

let cache: { file: string; mtime: number; size: number; value: Record<string, unknown> } = { file: '', mtime: -1, size: -1, value: {} }

function fileSettings(): Record<string, unknown> {
  const file = settingsFile()
  try {
    const st = fs.statSync(file)
    const mtime = st.mtimeMs
    const size = st.size
    if (file !== cache.file || mtime !== cache.mtime || size !== cache.size) cache = { file, mtime, size, value: (JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>) || {} }
    return cache.value
  } catch {
    return {}
  }
}

/** One place, or '' when this machine has none. */
export function oasisSetting(key: OasisSettingKey): string {
  const fromEnv = process.env[ENV[key]]
  if (fromEnv) return fromEnv.trim()
  const value = fileSettings()[key]
  return typeof value === 'string' ? value.trim() : ''
}

/** The mission board's folder: this machine's setting, else data/missions inside the Oasis folder. */
export function missionsDir(): string {
  return oasisSetting('missionsDir') || path.join(process.cwd(), 'data', 'missions')
}

/** The Academy's skill tree: this machine's setting, else data/academy (absent: the built-in sample). */
export function academyDirSetting(): string {
  return oasisSetting('academyDir') || path.join(process.cwd(), 'data', 'academy')
}
