// Which harnesses are installed on this computer (the Academy's Body skill: having any one of them is having a body).
// It only looks whether the program's file is there. Nothing is started, no sign-in is read.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { isDesktopClaudeBinary } from './village/runtime-check'

/** id (ACADEMY_HARNESSES) -> the program's names, and the places its own installer uses when they are not on the PATH. */
const PROGRAMS: ReadonlyArray<{ id: string; names: string[]; places: (home: string, local: string, exe: string) => string[] }> = [
  { id: 'claude', names: ['claude'], places: (home, _local, exe) => [path.join(home, '.local', 'bin', `claude${exe}`)] },
  { id: 'codex', names: ['codex'], places: (home, local, exe) => [path.join(local, 'Programs', 'OpenAI', 'Codex', 'bin', `codex${exe}`), path.join(home, '.local', 'bin', `codex${exe}`)] },
  { id: 'antigravity', names: ['agy'], places: (home, local, exe) => [path.join(local, 'agy', 'bin', `agy${exe}`), path.join(home, '.local', 'bin', `agy${exe}`)] },
  { id: 'grok', names: ['grok'], places: (home, _local, exe) => [path.join(home, '.grok', 'bin', `grok${exe}`)] },
  { id: 'opencode', names: ['opencode'], places: (home, _local, exe) => [path.join(home, '.opencode', 'bin', `opencode${exe}`)] },
  // The Oasis installs Pi itself, in its own folder.
  { id: 'pi', names: [], places: home => [path.join(home, '.oasis', 'runtimes', 'pi', 'node_modules', '@earendil-works', 'pi-coding-agent', 'package.json')] },
  { id: 'hermes', names: ['hermes'], places: (home, local, exe) => [path.join(local, 'hermes', 'bin', `hermes${exe}`), path.join(home, '.hermes', 'bin', `hermes${exe}`)] },
  { id: 'openclaw', names: ['openclaw'], places: () => [] },
]

/** A share that is away can stall a look for a long time, and these looks are synchronous. */
const isNetwork = (folder: string) => /^(\\\\|\/\/)/.test(folder)

export function installedHarnesses(home = os.homedir(), env: Record<string, string | undefined> = process.env): string[] {
  const windows = process.platform === 'win32'
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
  const dirs = (env.PATH || env.Path || '').split(path.delimiter).filter(dir => path.isAbsolute(dir) && !isNetwork(dir))
  const there = (file: string) => !isDesktopClaudeBinary(file) && fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true
  const found = (file: string) => { try { return there(file) } catch { return false } }
  return PROGRAMS
    .filter(({ names, places }) => places(home, local, windows ? '.exe' : '').some(found)
      || dirs.some(dir => names.some(name => (windows ? ['.exe', '.cmd'] : ['']).some(end => found(path.join(dir, name + end))))))
    .map(({ id }) => id)
}
