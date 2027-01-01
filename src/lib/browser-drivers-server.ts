// Which browser drivers this computer has: the Claude in Chrome extension, Playwright MCP, Chrome DevTools MCP. Any one
// of them lets an agent use a browser, and so opens the upload skills (the keychain shows them under Extensions / MCPs).
// It reads the names and commands of the MCP servers in the harnesses' own settings, and answers only which driver was
// found and where: never a setting's value, its environment or its headers. "Set up" is what it can see, not that it runs.

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const MAX_BYTES = 16 * 1024 * 1024
/** Claude in Chrome's id in the Chrome web store. */
const CLAUDE_EXTENSION = 'fcoeoabgfenejglbffodgkkbkcdhcgfn'

/** One MCP server as its settings name it: what it runs, or whether it is reached at an address instead. */
interface McpServer { name: string; words: string[]; remote: boolean }
function isAddress(value: unknown): boolean {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return /^https?:$/.test(url.protocol) && Boolean(url.hostname)
  } catch {
    return false
  }
}

/** Programs that only start another one, and their own small words. */
const LAUNCHER = /^(cmd|powershell|pwsh|sh|bash|env|npx|npm|pnpm|pnpx|yarn|bun|bunx|deno|node|docker|podman|run|exec|dlx|x|call|\/[a-z])$/i
const bare = (word: string) => (word.split(/[\\/]/).pop() || '').replace(/\.(exe|cmd|bat|ps1)$/i, '')

/** What a server really runs, past npx and friends, and the words after it. Null: it runs nothing. */
function entryPoint({ words }: McpServer): { entry: string; rest: string[] } | null {
  const flat = words.flatMap((word, index) => (/^(\/c|-c)$/i.test(words[index - 1] || '') ? word.split(/\s+/) : [word])).filter(Boolean)
  const at = flat.findIndex(word => !word.startsWith('-') && !LAUNCHER.test(word) && !LAUNCHER.test(bare(word)))
  return at < 0 ? null : { entry: flat[at], rest: flat.slice(at + 1) }
}

/** A package by its name, with or without a version, or a file inside it. */
const runsPackage = (entry: string, names: string) => new RegExp(`(^|[\\\\/])(${names})(@[\\w.^~-]+)?(\\.(cmd|exe|js))?($|[\\\\/])`, 'i').test(entry)

const MCP_DRIVERS: ReadonlyArray<{ id: string; name: string; is: (server: McpServer) => boolean }> = [
  {
    id: 'playwright', name: 'Playwright MCP',
    is: server => {
      const run = entryPoint(server)
      if (!run) return server.remote && /^(playwright|playwright-mcp)$/i.test(server.name)
      // Playwright alone is a test tool: it is a server only with its own MCP command.
      return runsPackage(run.entry, '@playwright[\\\\/]mcp|playwright-mcp|mcp-server-playwright|mcp[\\\\/]playwright')
        || (runsPackage(run.entry, 'playwright') && /^(run-mcp-server|mcp)$/i.test(run.rest[0] || ''))
    },
  },
  {
    id: 'chrome-devtools', name: 'Chrome DevTools MCP',
    is: server => {
      const run = entryPoint(server)
      return run ? runsPackage(run.entry, 'chrome-devtools-mcp') : server.remote && /^chrome-devtools(-mcp)?$/i.test(server.name)
    },
  },
]

/** The browsers whose profiles can hold the extension, by the folder they keep their profiles in. */
function browserRoots(home: string, localAppData = process.env.LOCALAPPDATA): Array<[string, string]> {
  const names = ['Chrome', 'Brave', 'Edge']
  const roots = process.platform === 'win32'
    ? ['Google/Chrome/User Data', 'BraveSoftware/Brave-Browser/User Data', 'Microsoft/Edge/User Data'].map(dir => path.join(localAppData || path.join(home, 'AppData', 'Local'), dir))
    : process.platform === 'darwin'
      ? ['Google/Chrome', 'BraveSoftware/Brave-Browser', 'Microsoft Edge'].map(dir => path.join(home, 'Library', 'Application Support', dir))
      : ['google-chrome', 'BraveSoftware/Brave-Browser', 'microsoft-edge'].map(dir => path.join(home, '.config', dir))
  return roots.map((root, index) => [names[index], root])
}

/** The browser that has Claude in Chrome in one of its profiles, or null. */
export async function claudeExtensionIn(home = os.homedir(), localAppData = process.env.LOCALAPPDATA): Promise<string | null> {
  for (const [name, root] of browserRoots(home, localAppData)) {
    const profiles = await fs.readdir(root).catch(() => [] as string[])
    const found = await Promise.all(profiles.map(profile => fs.access(path.join(root, profile, 'Extensions', CLAUDE_EXTENSION)).then(() => true, () => false)))
    if (found.includes(true)) return name
  }
  return null
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

function jsonServers(raw: unknown): McpServer[] {
  if (!isObject(raw)) return []
  const tables = [raw.mcpServers, raw.mcp, ...(isObject(raw.projects) ? Object.values(raw.projects).map(project => (isObject(project) ? project.mcpServers : null)) : [])]
  return tables.filter(isObject).flatMap(table => Object.entries(table).flatMap(([name, server]) => {
    if (!isObject(server) || server.disabled === true || server.enabled === false) return []
    const words = [server.command, server.args].flat().filter((word): word is string => typeof word === 'string')
    return [{ name, words, remote: !words.length && [server.url, server.httpUrl, server.serverUrl].some(isAddress) }]
  }))
}

/** Codex keeps its servers in TOML: [mcp_servers.name], then command and args. */
function tomlServers(text: string): McpServer[] {
  return text.split(/^[ \t]*(?=\[)/m).flatMap(block => {
    const name = /^\[mcp_servers\.(?:"([^"]+)"|([\w-]+))\]/.exec(block)
    if (!name || /^[ \t]*enabled[ \t]*=[ \t]*false/m.test(block)) return []
    const strings = (value = '') => [...value.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map(match => match[1]?.replace(/\\\\/g, '\\') ?? match[2])
    const command = /^[ \t]*command[ \t]*=[ \t]*(.*)$/m.exec(block)?.[1]
    const args = /^[ \t]*args[ \t]*=[ \t]*(\[[^\]]*\])/m.exec(block)?.[1]
    const words = [...strings(command), ...strings(args)]
    return [{ name: name[1] || name[2], words, remote: !words.length && isAddress(strings(/^[ \t]*url[ \t]*=[ \t]*(.*)$/m.exec(block)?.[1])[0]) }]
  })
}

async function readSmall(file: string): Promise<string | null> {
  try {
    const stat = await fs.stat(file)
    return stat.isFile() && stat.size <= MAX_BYTES ? (await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '') : null
  } catch {
    return null
  }
}

/** driver id -> where it was found, in plain words. `folders`: the agents' folders, for a project's own .mcp.json. */
export async function browserDrivers(home: string, folders: readonly string[] = [], localAppData = process.env.LOCALAPPDATA): Promise<Record<string, string>> {
  const files: Array<[string, string]> = [
    ['Claude Code', path.join(home, '.claude.json')],
    ['Codex', path.join(home, '.codex', 'config.toml')],
    ['Gemini', path.join(home, '.gemini', 'settings.json')],
    ['OpenCode', path.join(home, '.config', 'opencode', 'opencode.json')],
    ...folders.map((folder): [string, string] => [path.basename(folder) || folder, path.join(folder, '.mcp.json')]),
  ]
  const [extension, texts] = await Promise.all([
    claudeExtensionIn(home, localAppData),
    Promise.all(files.map(([, file]) => readSmall(file))),
  ])
  const out: Record<string, string> = extension ? { 'claude-extension': `Claude in Chrome, installed in ${extension}` } : {}
  texts.forEach((text, index) => {
    if (!text) return
    const [where, file] = files[index]
    let servers: McpServer[] = []
    try { servers = file.endsWith('.toml') ? tomlServers(text) : jsonServers(JSON.parse(text)) } catch { return }
    for (const driver of MCP_DRIVERS) {
      if (!out[driver.id] && servers.some(driver.is)) out[driver.id] = `${driver.name}, set up in ${where}`
    }
  })
  return out
}
