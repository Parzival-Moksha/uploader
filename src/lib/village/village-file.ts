// The village's small files on this PC (homes, come when done, identity), read and saved so that a busy village loses nothing.
// 2 Jan 2027, the owner's own Oasis: Windows refuses to swap a file in while another program reads it. The save failed with
// "Internal error" and left its temp file behind. Now it tries again for about three seconds, takes its temp file away, and
// says plainly that nothing was saved. Left-overs from before are not touched: they hold his data.
// And a file that cannot be read for a moment is never taken for an empty one: the next save would have written it back with
// everybody else's homes gone.

import { promises as fs } from 'node:fs'
import { writeFileCrashSafe } from '../atomic-write'

const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES'])
/** Many short waits, 4 + 8 + … ms, 3.3 seconds in all: the gap between two readers is short. */
const TRIES = 40
const STEP_MS = 4

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code || ''

/** Its message is for the person who pressed. */
export class VillageFileBusyError extends Error {
  readonly status = 503
}

/** The text, or null when there is no such file yet. */
export async function readVillageFile(file: string): Promise<string | null> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fs.readFile(file, 'utf8')
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return null
      if (!BUSY.has(codeOf(error))) throw error
      if (attempt > TRIES) throw new VillageFileBusyError('another program holds the file. Try again in a moment.')
      await new Promise(resolve => setTimeout(resolve, STEP_MS * attempt))
    }
  }
}

export async function saveVillageFile(file: string, value: unknown): Promise<void> {
  try {
    await writeFileCrashSafe(file, `${JSON.stringify(value, null, 1)}\n`, { retries: TRIES, retryDelayMs: STEP_MS })
  } catch (error) {
    if (BUSY.has(codeOf(error))) throw new VillageFileBusyError('nothing was saved, another program holds the file. Try again in a moment.')
    throw error
  }
}
