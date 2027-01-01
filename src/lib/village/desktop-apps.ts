// Detects whether the Claude, Codex, or Antigravity desktop apps are installed on Windows or Mac.
// Strictly read-only filesystem checks: never spawns a process, never reads credentials, and returns only booleans +
// plain labels (no filesystem paths or usernames leak to the browser).

import fs from 'fs'
import os from 'os'
import path from 'path'
import { DESKTOP_APP_LABELS, type DesktopAppReport } from './cli-install-spec'

export interface DesktopEnv {
  platform: NodeJS.Platform
  home: string
  env: NodeJS.ProcessEnv
  exists: (file: string) => boolean
  readdir: (dir: string) => string[]
}

const realDesktopEnv = (): DesktopEnv => ({
  platform: process.platform,
  home: os.homedir(),
  env: process.env,
  exists: (file) => { try { return fs.existsSync(file) } catch { return false } },
  readdir: (dir) => { try { return fs.readdirSync(dir) } catch { return [] } },
})

function joinFor(platform: NodeJS.Platform, ...parts: string[]): string {
  return platform === 'win32' ? path.win32.join(...parts) : path.posix.join(...parts)
}

function hasMatchingEntry(e: DesktopEnv, dir: string, pattern: RegExp): boolean {
  if (!dir) return false
  return e.readdir(dir).some(name => pattern.test(name))
}

function localAppData(e: DesktopEnv): string {
  return e.env.LOCALAPPDATA || joinFor(e.platform, e.home, 'AppData', 'Local')
}

function programFiles(e: DesktopEnv): string {
  return e.env.ProgramFiles || e.env.PROGRAMFILES || 'C:\\Program Files'
}

export function hasClaudeDesktop(e: DesktopEnv = realDesktopEnv()): boolean {
  if (e.platform === 'darwin') {
    return e.exists('/Applications/Claude.app') || e.exists(joinFor('darwin', e.home, 'Applications', 'Claude.app'))
  }
  if (e.platform === 'win32') {
    const local = localAppData(e)
    const pathEntries = (e.env.PATH || e.env.Path || '').split(';').filter(Boolean)
    const windowsAppsOnPath = pathEntries.some(dir => /\\WindowsApps\\Claude_/i.test(dir.replace(/\//g, '\\')) && e.exists(joinFor('win32', dir, 'claude.exe')))
    if (windowsAppsOnPath) return true
    const direct = [
      joinFor('win32', local, 'AnthropicClaude', 'claude.exe'),
      joinFor('win32', local, 'Programs', 'Claude', 'Claude.exe'),
      joinFor('win32', local, 'Programs', 'claude-desktop', 'Claude.exe'),
    ]
    if (direct.some(e.exists)) return true
    return hasMatchingEntry(e, joinFor('win32', local, 'Packages'), /^Claude_/i)
      || hasMatchingEntry(e, joinFor('win32', local, 'Microsoft', 'WindowsApps'), /^Claude_/i)
  }
  return false
}

export function hasCodexDesktop(e: DesktopEnv = realDesktopEnv()): boolean {
  if (e.platform === 'darwin') {
    return e.exists('/Applications/Codex.app') || e.exists(joinFor('darwin', e.home, 'Applications', 'Codex.app'))
  }
  if (e.platform === 'win32') {
    const local = localAppData(e)
    const direct = [
      joinFor('win32', local, 'Programs', 'Codex', 'Codex.exe'),
      joinFor('win32', local, 'Programs', 'OpenAI Codex', 'Codex.exe'),
    ]
    if (direct.some(e.exists)) return true
    return hasMatchingEntry(e, joinFor('win32', local, 'Packages'), /^OpenAI\.Codex_/i)
      || hasMatchingEntry(e, joinFor('win32', local, 'Microsoft', 'WindowsApps'), /^OpenAI\.Codex_/i)
  }
  return false
}

export function hasAntigravityDesktop(e: DesktopEnv = realDesktopEnv()): boolean {
  if (e.platform === 'darwin') {
    return e.exists('/Applications/Antigravity.app') || e.exists(joinFor('darwin', e.home, 'Applications', 'Antigravity.app'))
  }
  if (e.platform === 'win32') {
    const local = localAppData(e)
    const direct = [
      joinFor('win32', local, 'Programs', 'Antigravity', 'Antigravity.exe'),
      joinFor('win32', local, 'Programs', 'antigravity', 'Antigravity.exe'),
      joinFor('win32', local, 'antigravity', 'Antigravity.exe'),
      joinFor('win32', programFiles(e), 'Antigravity', 'Antigravity.exe'),
    ]
    return direct.some(e.exists)
  }
  return false
}

export function detectDesktopApps(e: DesktopEnv = realDesktopEnv()): DesktopAppReport {
  return {
    claude: { found: hasClaudeDesktop(e), label: DESKTOP_APP_LABELS.claude },
    codex: { found: hasCodexDesktop(e), label: DESKTOP_APP_LABELS.codex },
    gemini: { found: hasAntigravityDesktop(e), label: DESKTOP_APP_LABELS.gemini },
  }
}
