// Tyler's allowed list, filled in for this machine (Anorak, 2 Dec 00:15: a summoned Tyler runs promptless and narrowly;
// the person's press of Summon Tyler is the yes; 03:44: and with no shell at all). Tyler owns the list
// (packages/tyler-studio/allow.json, b4f2cf99): the Oasis tools by name (studio_run, which the engine runs with an argument
// list, and the world tools, some only on his result ids), the folders he may read and write under, and the tools that
// ask the person (the Upload station's Chrome tools). Here {TY} and {STUDIO} become this computer's real folders, and the
// result goes to the engine as spawnAgent's allowRules (allow-rules.js judges each call; an allowedOnly villager is
// refused anything else with one plain line). No commands: a shell is never on his list. Pure: tested. Read from the
// pack inside the Oasis, never from his folder (the list must not come from the agent it limits).

import path from 'node:path'

export interface TylerAllowFile {
  /** Folders he reads under, and writes under: {TY} (his folder) and {STUDIO} (the studio folder) filled here. */
  readUnder?: string[]
  writeUnder?: string[]
  /** Names, or { tool, ids }: the tool only on objects whose id matches the anchored regex ids (Citizens, 2 Dec). */
  oasis_tools?: Array<string | TylerToolRule>
  /** Tool-name globs that go to the person as a card (the Upload station's Chrome tools), never allowed, never refused. */
  ask?: { tools?: string[]; say?: string }
}

export interface TylerToolRule { tool: string; ids: string }

export interface TylerAllowRules {
  /** Always empty: no shell for Tyler (Anorak 03:44). Kept so an engine that reads commands finds none. */
  commands: string[]
  tools: Array<string | TylerToolRule>
  readUnder: string[]
  writeUnder: string[]
  ask?: { tools: string[]; say?: string }
}

export interface TylerAllowPlaces {
  /** <studio>/tyler: his folder and cwd. */
  ty: string
  /** The studio folder (clips, results). */
  studio: string
  platform: NodeJS.Platform
  /** No longer used (they filled the shell rules, gone since 03:44); accepted so older callers still type-check. */
  oasis?: string
  setupPythons?: string[]
}

/** The card's line when he wants the Chrome tools (Citizens and Merge Goat, 2 Dec): it promises no more than "your browser", since only calls with a URL are held to one site and a click can leave it. */
export const TYLER_ASK_SAY = 'Tyler wants to use your browser to upload this video to YouTube. Your yes covers this upload.'

/** allow.json with this computer's folders: rules for the engine (allowRules), or null when the file has none. */
export function tylerAllowRules(file: TylerAllowFile | null | undefined, places: TylerAllowPlaces): TylerAllowRules | null {
  if (!file || typeof file !== 'object') return null
  const p = places.platform === 'win32' ? path.win32 : path.posix
  const ty = p.resolve(places.ty)
  const studio = p.resolve(places.studio)
  // A folder: {TY} or {STUDIO} at its start, then plain folder names (no '.', '..' or other placeholder), made a real
  // path that stays inside his folder or the studio folder; anything else is dropped.
  const folders = (list: unknown) => (Array.isArray(list) ? list : [])
    .filter((f): f is string => typeof f === 'string')
    .flatMap(f => {
      const m = /^\{(TY|STUDIO)\}((?:\/[A-Za-z0-9_.-]+)*)\/?$/.exec(f.trim())
      if (!m) return []
      const parts = m[2].split('/').filter(Boolean)
      if (parts.some(part => part === '..' || part === '.')) return []
      const real = p.resolve(m[1] === 'TY' ? ty : studio, ...parts)
      const inside = (base: string) => real === base || real.startsWith(base + p.sep)
      return inside(ty) || inside(studio) ? [real] : []
    })
  // Passed through unchanged: a plain name, or { tool, ids } with an anchored id regex (the engine checks it compiles).
  const tools = (Array.isArray(file.oasis_tools) ? file.oasis_tools : []).flatMap((t): Array<string | TylerToolRule> => {
    if (typeof t === 'string') return /^[a-z_]+$/.test(t) ? [t] : []
    if (t && typeof t.tool === 'string' && /^[a-z_]+$/.test(t.tool) && typeof t.ids === 'string' && t.ids.startsWith('^') && t.ids.endsWith('$')) return [{ tool: t.tool, ids: t.ids }]
    return []
  })
  const ask = (Array.isArray(file.ask?.tools) ? file.ask.tools : []).filter((t): t is string => typeof t === 'string' && /^[A-Za-z0-9_*-]+$/.test(t))
  const out: TylerAllowRules = {
    commands: [],
    tools,
    readUnder: folders(file.readUnder),
    writeUnder: folders(file.writeUnder),
    ...(ask.length ? { ask: { tools: ask, say: TYLER_ASK_SAY } } : {}),
  }
  return out.tools.length || out.readUnder.length || out.writeUnder.length || out.ask ? out : null
}
