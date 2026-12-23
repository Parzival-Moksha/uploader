// The scripts a note tells an agent to run, named by where THIS Oasis is installed (the page server runs in that
// folder). Never a fixed folder: an installed Oasis lives somewhere else than the owner's (23 Dec: Send and Done told
// every installed agent to run a program in a folder only the owner's PC has).
import path from 'node:path'

export function meScript(): string {
  return path.join(process.cwd(), 'packages', 'oasis-agent-engine', 'scripts', 'me.mjs').replace(/\\/g, '/')
}
