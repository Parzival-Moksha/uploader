// The Studio's video agent, its list filled in for this machine (the owner, 6 Dec, the third time: 'no script should do
// that. An agent should do that'; Anorak 12:23: the list is the owner's permission, one card in docs/questions). Tyler owns
// the file (packages/tyler-studio/build_agent.json: the tools, the folders, the world tools on his result ids); here
// {TY}, {STUDIO} and {OASIS} become this computer's real folders and the result is a build profile for the engine
// (setBuildProfile on Tyler, then buildAgent with the job's name for {JOB}). The engine judges the folders and the world
// tools itself (build.js cleanBuildRules, allow-rules.js), so file reads and searches stay inside the listed folders:
// a bare Glob or Grep is not passed through (Merge Goat's LOW on 9b5d8909). Never a shell, a browser, a message to
// another agent or his stations, whatever the file says. Pure: tested. Read from the pack inside the Oasis, never from
// the agent's own folder (the list must not come from the agent it limits).

import path from 'node:path'

export interface StudioBuildFile {
  profile?: {
    model?: string
    allow?: string[]
    oasis_tools?: Array<string | { tool: string; ids: string }>
    at_most_alive?: number
    /** The owner, 6 Dec: the video agent is a full agent of the village (bypass, every tool); the lists then do not apply. */
    full?: boolean
  }
}

export interface StudioBuildPlaces {
  /** <studio>/tyler: the build's folder. */
  ty: string
  studio: string
  /** The Oasis folder (its public/studio-pack is the Studio's kit). */
  oasis: string
  platform: NodeJS.Platform
}

export interface StudioBuildProfile {
  model: string | null
  cwd: string
  /** Claude Code rules passed as they are: plain tool names with no path (TodoWrite). */
  allow: string[]
  rules: { readUnder: string[]; writeUnder: string[]; tools: Array<string | { tool: string; ids: string }> }
  atMostAlive: number
}

/** A full build (the owner's word, 6 Dec): nothing kept; the engine spawns it as any agent, in bypass, with the world tools. */
export interface StudioFullBuildProfile { model: string | null; cwd: string; allow: string[]; full: true }

/** Never on a build's list, whatever the file says (the card's 'may not'). */
const NEVER_TOOLS = new Set(['Bash', 'PowerShell', 'WebFetch', 'WebSearch', 'Glob', 'Grep', 'Read', 'Write', 'Edit', 'NotebookEdit', 'Task', 'Agent'])
const NEVER_WORLD = new Set(['set_studio_station', 'upload_to_library'])

/** build_agent.json with this computer's folders: a build profile, or null when it holds nothing usable. */
export function studioBuildProfile(file: StudioBuildFile | null | undefined, places: StudioBuildPlaces): StudioBuildProfile | StudioFullBuildProfile | null {
  const prof = file && typeof file === 'object' ? file.profile : null
  if (!prof || typeof prof !== 'object') return null
  const p = places.platform === 'win32' ? path.win32 : path.posix
  const bases: Record<string, string> = { TY: p.resolve(places.ty), STUDIO: p.resolve(places.studio), OASIS: p.resolve(places.oasis) }
  const slash = (v: string) => v.split('\\').join('/')
  // The owner, 6 Dec 13:4x: 'I want this video agent to be full YOLO ... just as full citizen as all the other agents.'
  if (prof.full === true) {
    const m = typeof prof.model === 'string' && /^[a-z0-9][a-z0-9.\[\]-]{1,60}$/i.test(prof.model) ? prof.model : null
    return { model: m, cwd: slash(bases.TY), allow: [], full: true }
  }
  // 'Read({TY}/work/**)' -> the folder, made real and kept inside its base; '{JOB}' only as a whole folder name.
  const folderOf = (rule: string, kinds: string[]) => {
    const m = /^([A-Za-z]+)\(\{(TY|STUDIO|OASIS)\}((?:\/[A-Za-z0-9_.{}-]+)*)\/\*\*\)$/.exec(rule.trim())
    if (!m || !kinds.includes(m[1])) return null
    const parts = m[3].split('/').filter(Boolean)
    if (parts.some(part => part === '..' || part === '.' || (part.includes('{') && part !== '{JOB}'))) return null
    const base = bases[m[2]]
    const real = p.resolve(base, ...parts)
    return real === base || real.startsWith(base + p.sep) ? slash(real) : null
  }
  const allowIn = Array.isArray(prof.allow) ? prof.allow.filter((r): r is string => typeof r === 'string') : []
  const uniq = (a: string[]) => [...new Set(a)]
  const readUnder = uniq(allowIn.map(r => folderOf(r, ['Read'])).filter((f): f is string => !!f))
  const writeUnder = uniq(allowIn.map(r => folderOf(r, ['Write', 'Edit'])).filter((f): f is string => !!f))
  const allow = uniq(allowIn.map(r => r.trim()).filter(r => /^[A-Z][A-Za-z]{1,40}$/.test(r) && !NEVER_TOOLS.has(r)))
  const tools = (Array.isArray(prof.oasis_tools) ? prof.oasis_tools : []).flatMap((t): Array<string | { tool: string; ids: string }> => {
    if (typeof t === 'string') return /^[a-z_]+$/.test(t) && !NEVER_WORLD.has(t) ? [t] : []
    if (t && typeof t.tool === 'string' && /^[a-z_]+$/.test(t.tool) && !NEVER_WORLD.has(t.tool) && typeof t.ids === 'string' && t.ids.startsWith('^') && t.ids.endsWith('$')) return [{ tool: t.tool, ids: t.ids }]
    return []
  })
  if (!readUnder.length && !writeUnder.length && !tools.length && !allow.length) return null
  const model = typeof prof.model === 'string' && /^[a-z0-9][a-z0-9.\[\]-]{1,60}$/i.test(prof.model) ? prof.model : null
  const most = Number.isInteger(prof.at_most_alive) && (prof.at_most_alive as number) >= 1 && (prof.at_most_alive as number) <= 4 ? (prof.at_most_alive as number) : 1
  return { model, cwd: slash(bases.TY), allow, rules: { readUnder, writeUnder, tools }, atMostAlive: most }
}
