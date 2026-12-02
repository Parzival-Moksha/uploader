// What this machine has for each skill (the Studio's stations: solid and working, or see-through and 'learn').
// Keys from the Keychain's own scan (names only), tools probed here: ffmpeg (and its libass, for captions), a
// transcriber (an ElevenLabs or OpenAI key, or faster-whisper), OpenCV, the Claude in Chrome extension (Tyler's list). Never a Prof pass (Anorak, 1 Dec). Probes cached for a minute.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { academySnapshot } from './academy-server'
import { keychainSnapshot } from './keychain-server'
import { studioDirs } from './studio/studio-server'
import { academySkillNeeds, type AcademyNeeds, type AcademyTool } from './village/village-academy'

const TOOLS_TTL_MS = 60_000
let toolsCache: { at: number; tools: Set<AcademyTool>; transcriberBy: string | null } | null = null
let probing: Promise<{ tools: Set<AcademyTool>; transcriberBy: string | null }> | null = null

/** A command's output (stdout and stderr), or null if it did not run. */
function output(command: string, args: string[]): Promise<string | null> {
  return new Promise(resolve => {
    try {
      const child = spawn(command, args, { windowsHide: true })
      let text = ''
      child.stdout?.on('data', chunk => { text = (text + String(chunk)).slice(-200_000) })
      child.stderr?.on('data', chunk => { text = (text + String(chunk)).slice(-200_000) })
      const timer = setTimeout(() => { child.kill(); resolve(null) }, 15_000)
      child.on('error', () => { clearTimeout(timer); resolve(null) })
      child.on('close', code => { clearTimeout(timer); resolve(code === 0 ? text : null) })
    } catch { resolve(null) }
  })
}

/** What Tyler's studio setup recorded (<studio>/tyler/config.json, the installed copy), or null before it has run. */
function studioConfig(): { ffmpeg: string | null; captionsOk: boolean; python: string | null; opencv: boolean } | null {
  try {
    // Setup runs in the installed copy (<studio>/tyler), not the pack's source in packages/ (Tyler, 1 Dec).
    const raw = JSON.parse(fs.readFileSync(path.join(studioDirs().root, 'tyler', 'config.json'), 'utf8')) as { ffmpeg?: unknown; captions_ok?: unknown; python?: unknown; opencv?: unknown }
    const file = (value: unknown) => (typeof value === 'string' && path.isAbsolute(value) && fs.existsSync(value) ? value : null)
    // 'opencv' is written by setup after its install check (Tyler c9b0b822); an older setup has none: run it again.
    return { ffmpeg: file(raw.ffmpeg), captionsOk: raw.captions_ok === true, python: file(raw.python), opencv: raw.opencv === true }
  } catch {
    return null
  }
}

/** Claude in Chrome (extension id fcoeoabgfenejglbffodgkkbkcdhcgfn) in a Chrome, Brave or Edge profile here. */
function chromeExtensionFound(): boolean {
  const id = 'fcoeoabgfenejglbffodgkkbkcdhcgfn'
  const home = os.homedir()
  const roots = process.platform === 'win32'
    ? ['Google/Chrome/User Data', 'BraveSoftware/Brave-Browser/User Data', 'Microsoft/Edge/User Data'].map(dir => path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), dir))
    : process.platform === 'darwin'
      ? ['Google/Chrome', 'BraveSoftware/Brave-Browser', 'Microsoft Edge'].map(dir => path.join(home, 'Library', 'Application Support', dir))
      : ['google-chrome', 'BraveSoftware/Brave-Browser', 'microsoft-edge'].map(dir => path.join(home, '.config', dir))
  for (const root of roots) {
    let profiles: string[] = []
    try { profiles = fs.readdirSync(root) } catch { continue }
    if (profiles.some(profile => fs.existsSync(path.join(root, profile, 'Extensions', id)))) return true
  }
  return false
}

function runs(command: string, args: string[]): Promise<boolean> {
  return new Promise(resolve => {
    try {
      const child = spawn(command, args, { windowsHide: true, stdio: 'ignore' })
      const timer = setTimeout(() => { child.kill(); resolve(false) }, 15_000)
      child.on('error', () => { clearTimeout(timer); resolve(false) })
      child.on('close', code => { clearTimeout(timer); resolve(code === 0) })
    } catch { resolve(false) }
  })
}

/** The tools this computer has. `transcriberBy`: 'a key' or 'faster-whisper' (null: none). */
export async function machineTools(fresh = false): Promise<{ tools: Set<AcademyTool>; transcriberBy: string | null }> {
  if (!fresh && toolsCache && Date.now() - toolsCache.at < TOOLS_TTL_MS) return toolsCache
  if (probing) return probing
  probing = (async () => {
    const tools = new Set<AcademyTool>()
    // Tyler's studio setup (packages/tyler-studio/setup.py) records the ffmpeg it chose, whether it draws captions,
    // and its own Python (a venv with faster-whisper and OpenCV): read what it set up, else what is on the PATH.
    const studio = studioConfig()
    const ffmpeg = studio?.ffmpeg || 'ffmpeg'
    const pythons = studio?.python ? [studio.python] : ['python', 'python3']
    const filters = await output(ffmpeg, ['-hide_banner', '-filters'])
    if (filters !== null) tools.add('ffmpeg')
    if (studio ? studio.captionsOk : Boolean(filters && /subtitles/.test(filters))) tools.add('libass')
    if (studio) { if (studio.opencv) tools.add('opencv') }
    else for (const python of pythons) if (await runs(python, ['-I', '-c', 'import cv2'])) { tools.add('opencv'); break }
    if (chromeExtensionFound()) tools.add('chrome-ext')
    let transcriberBy: string | null = null
    if (process.env.ELEVENLABS_API_KEY || process.env.OPENAI_API_KEY) transcriberBy = 'a key'
    else {
      for (const python of pythons) if (await runs(python, ['-I', '-c', 'import faster_whisper'])) { transcriberBy = 'faster-whisper'; break }
    }
    if (transcriberBy) tools.add('transcriber')
    toolsCache = { at: Date.now(), tools, transcriberBy }
    return toolsCache
  })().finally(() => { probing = null })
  return probing
}

export interface MachineNeeds {
  checkedAt: number
  tools: Partial<Record<AcademyTool, boolean>>
  skills: Record<string, AcademyNeeds>
}

/** Every skill of the main set: does this machine have what it needs? */
export async function machineNeeds(): Promise<MachineNeeds> {
  const [snapshot, keychain, probe] = await Promise.all([academySnapshot(), keychainSnapshot(), machineTools()])
  const held = new Set(keychain.keys.filter(key => key.state === 'have').map(key => key.id))
  // A transcription key held in Keys counts too (the same names the Keychain finds), not only the server's environment.
  const tools = new Set(probe.tools)
  if (held.has('elevenlabs') || held.has('openai')) tools.add('transcriber')
  const names = new Map(keychain.keys.map(key => [key.id, key.name]))
  const skills: Record<string, AcademyNeeds> = {}
  for (const skill of snapshot.skills || []) skills[skill.id] = academySkillNeeds(skill, { keys: held, tools }, names)
  return { checkedAt: Date.now(), tools: Object.fromEntries([...tools].map(tool => [tool, true])), skills }
}
