import fs from 'node:fs/promises'
import path from 'node:path'
import { existsSync } from 'node:fs'
import { keychainFacts } from './keychain-server'
import type { CraftAccess, DirectProvider } from './craft-models'

export function directKeys(env: NodeJS.ProcessEnv): Record<DirectProvider, string | undefined> {
  return {
    anthropic: env.ANTHROPIC_API_KEY?.trim(), openai: env.OPENAI_API_KEY?.trim(),
    google: env.GEMINI_API_KEY?.trim() || env.GOOGLE_API_KEY?.trim() || env.GOOGLE_GENERATIVE_AI_API_KEY?.trim(),
    xai: env.XAI_API_KEY?.trim(),
  }
}

// Only server-configured Claude logins. No request parameter can supply credentials or paths.
export type ClaudeLogin = { token?: string; configDir?: string }
export async function claudeLogins(): Promise<ClaudeLogin[]> {
  try {
    const file = process.env.OASIS_ACCOUNTS || path.join(process.cwd(), 'data', 'claude-accounts.local.json')
    const { accounts } = JSON.parse(await fs.readFile(file, 'utf8'))
    const logins: ClaudeLogin[] = []
    for (const row of accounts) {
      if (!row || row.disabled === true) continue
      if (typeof row.configDir === 'string' && path.isAbsolute(row.configDir) && existsSync(row.configDir)) {
        logins.push({ configDir: row.configDir })
      } else if (typeof row.token === 'string' && row.token.trim()) logins.push({ token: row.token.trim() })
    }
    return logins
  } catch { return [] }
}

// Run Claude Code with the selected subscription and without the server's paid API keys.
export function subscriptionEnv(login?: ClaudeLogin) {
  const env: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV }
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(path|pathext|home|userprofile|homedrive|homepath|username|systemroot|windir|comspec|temp|tmp|appdata|localappdata|programfiles.*|lang|locale|xdg_.*_home|claude_config_dir|claude_code_git_bash_path|https?_proxy|no_proxy|node_extra_ca_certs|shell)$/i.test(k)) env[k] = v
  }
  const token = login?.token || process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim()
  if (login?.configDir) env.CLAUDE_CONFIG_DIR = login.configDir
  else if (login && token) env.CLAUDE_CODE_OAUTH_TOKEN = token
  return env
}

export async function localCraftAccess(fresh = false) {
  const [entry, accounts] = await Promise.all([
    keychainFacts({ fresh }).catch(() => null),
    claudeLogins(),
  ])
  const { claude } = entry?.facts.logins ?? {}
  // Only subscription credentials qualify here. Bedrock and Vertex are metered.
  const primary = !!process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim() || (!!claude?.loggedIn && claude.method === 'claude.ai')
  const keys = directKeys(process.env)
  const access: CraftAccess = {
    claudeCode: primary || accounts.length > 0,
    openrouter: !!process.env.OPENROUTER_API_KEY?.trim(),
    openai: !!keys.openai, anthropic: !!keys.anthropic, google: !!keys.google, xai: !!keys.xai,
  }
  return { access, primary, accounts }
}
