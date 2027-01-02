// What this machine has for each skill (the Studio's stations: solid and working, or see-through and 'learn').
// Keys from the Keychain's own scan (names only), tools probed here: ffmpeg (and its libass, for captions), a
// transcriber (local Moonshine, faster-whisper or a cloud key), OpenCV, the Claude in Chrome extension.
// Machine readiness is separate from Academy credit.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { academySnapshot } from './academy-server'
import { claudeExtensionIn } from './browser-drivers-server'
import { installedHarnesses } from './harness-cli-server'
import { keychainSnapshot } from './keychain-server'
import { studioDirs } from './studio/studio-server'
import { tylerSetupDone, tylerVoicesMissing } from './studio/tyler-pack'
import { otherSkillId } from './village/academy-sample'
import { academySkillNeeds, studioVoicesNeeds, type AcademyNeeds, type AcademyTool } from './village/village-academy'

// Short: a setup that just ran shows within one look (the page reads again every 20 s while a plate listens).
const TOOLS_TTL_MS = 15_000
let toolsCache: { at: number; tools: Set<AcademyTool>; transcriberBy: string | null; localVoice: boolean } | null = null
let probing: Promise<{ tools: Set<AcademyTool>; transcriberBy: string | null; localVoice: boolean }> | null = null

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

// Same setup and model receipts as the engine's ears.js. A Python installation
// by itself does not mean the microphone has finished downloading its model.
export function moonshineReady(root = process.cwd(), env: Record<string, string | undefined> = process.env): boolean {
  const ears = path.join(root, 'packages', 'oasis-agent-engine', 'ears')
  const venv = path.join(ears, '.venv')
  const python = env.OASIS_EARS_PYTHON || path.join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
  const cache = env.OASIS_EARS_MODELS || path.join(ears, '.cache')
  const file = (name: string) => fs.statSync(name, { throwIfNoEntry: false })?.isFile() === true
  try {
    if ((!env.OASIS_EARS_PYTHON && !file(path.join(venv, 'oasis-ears.ok'))) || !file(python)) return false
    if (file(path.join(cache, 'oasis-moonshine.ok'))) return true
    // Both typing and voice messages offer Medium. A cached Small model alone
    // cannot be selected in either mode, even when its encoder is present.
    const dir = path.join(cache, 'moonshine', 'download.moonshine.ai', 'model', 'medium-streaming-en')
    return fs.existsSync(dir) && fs.readdirSync(dir).some(version => file(path.join(dir, version, 'encoder.ort')))
  } catch { return false }
}

let pythonCache: { stamp: string; opencv: boolean; whisper: boolean } | null = null

/** OpenCV and faster-whisper: from Tyler's setup file when it ran, else one Python probe per change of that file. */
async function pythonTools(studio: ReturnType<typeof studioConfig>, pythons: string[], fresh: boolean): Promise<{ opencv: boolean; whisper: boolean }> {
  if (studio) return { opencv: studio.opencv, whisper: Boolean(studio.python) }
  const stamp = `none:${pythons.join(',')}`
  if (!fresh && pythonCache?.stamp === stamp) return pythonCache
  let opencv = false
  let whisper = false
  for (const python of pythons) if (await runs(python, ['-I', '-c', 'import cv2'])) { opencv = true; break }
  for (const python of pythons) if (await runs(python, ['-I', '-c', 'import faster_whisper'])) { whisper = true; break }
  pythonCache = { stamp, opencv, whisper }
  return pythonCache
}

/** The tools this computer has. `transcriberBy`: 'a key', 'moonshine' or 'faster-whisper' (null: none). */
export async function machineTools(fresh = false): Promise<{ tools: Set<AcademyTool>; transcriberBy: string | null; localVoice: boolean }> {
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
    // Python is slow to start (1-3 s of CPU importing faster-whisper): probed only when Tyler's setup file changes
    // or on a fresh look, never on the 20 s re-read (Merge Goat, 2 Dec). With his setup run its file answers:
    // its venv has faster-whisper, and 'opencv' says whether OpenCV went in.
    const py = await pythonTools(studio, pythons, fresh)
    if (py.opencv) tools.add('opencv')
    if (await claudeExtensionIn()) tools.add('chrome-ext')
    const local = py.whisper ? 'faster-whisper' : moonshineReady() ? 'moonshine' : null
    const cloud = process.env.ELEVENLABS_API_KEY || process.env.OPENAI_API_KEY
    const transcriberBy = local ?? (cloud ? 'a key' : null)
    if (transcriberBy) tools.add('transcriber')
    toolsCache = { at: Date.now(), tools, transcriberBy, localVoice: Boolean(local) }
    return toolsCache
  })().finally(() => { probing = null })
  return probing
}

const HARNESS_TTL_MS = 60_000
let harnessCache: { at: number; ids: string[] } | null = null
/** A program is installed once in a long while, and looking reads every folder of the PATH: once a minute is enough. */
function harnessesHere(fresh: boolean): string[] {
  if (fresh || !harnessCache || Date.now() - harnessCache.at > HARNESS_TTL_MS) harnessCache = { at: Date.now(), ids: installedHarnesses() }
  return harnessCache.ids
}

export interface MachineNeeds {
  checkedAt: number
  tools: Partial<Record<AcademyTool, boolean>>
  skills: Record<string, AcademyNeeds>
}

/** Every skill of every set: does this machine have what it needs? */
export async function machineNeeds(fresh = false): Promise<MachineNeeds> {
  const [snapshot, keychain, probe] = await Promise.all([academySnapshot(), keychainSnapshot(), machineTools(fresh)])
  const held = new Set(keychain.keys.filter(key => key.state === 'have').map(key => key.id))
  // A transcription key held in Keys counts too (the same names the Keychain finds), not only the server's environment.
  const tools = new Set(probe.tools)
  const cloud = Boolean(held.has('elevenlabs') || held.has('openai') || process.env.ELEVENLABS_API_KEY || process.env.OPENAI_API_KEY)
  if (cloud) tools.add('transcriber')
  // Moonshine can handle voice notes, but cannot supply Tyler's timestamped video transcripts.
  const studioTools = new Set(tools)
  if (probe.transcriberBy === 'moonshine' && !cloud) studioTools.delete('transcriber')
  const names = new Map(keychain.keys.map(key => [key.id, key.name]))
  const skills: Record<string, AcademyNeeds> = {}
  const tyler = path.join(studioDirs().root, 'tyler')
  const setUp = tylerSetupDone(tyler)
  const voices = tylerVoicesMissing(tyler)
  // The main set says which tools a skill needs. The full tree names none, and has some skills under another id.
  const rows = new Map((snapshot.skills || []).map(skill => [skill.id, skill]))
  for (const { id: set } of snapshot.sets) {
    if (set === snapshot.set) continue
    for (const skill of (await academySnapshot(set)).skills || []) {
      if (!rows.has(skill.id)) rows.set(skill.id, { ...skill, tools: skill.tools || rows.get(otherSkillId(skill.id) || '')?.tools })
    }
  }
  for (const skill of rows.values()) {
    const voice = skill.id === 'voicein'
    const needs = academySkillNeeds(skill, { keys: held, tools: voice ? tools : studioTools }, names)
    skills[skill.id] = voice && probe.localVoice ? { ...needs, localVoice: true } : needs
    if (skill.id === 'transcription' || skill.id === 'diarization' || otherSkillId(skill.id) === 'diarization') skills[skill.id] = studioVoicesNeeds(needs, setUp, voices)
    if (skill.id === 'spirit' && skill.keys.some(key => held.has(key))) skills.spirit = { ...needs, mind: true }
  }
  if (skills.body) skills.body = { ...skills.body, harnesses: harnessesHere(fresh) }
  // A second skill set may offer Voice In even when the main set does not.
  if (probe.localVoice && !skills.voicein) skills.voicein = { met: true, localVoice: true, missing: null, setup: null }
  return { checkedAt: Date.now(), tools: Object.fromEntries([...tools].map(tool => [tool, true])), skills }
}
