// What pays for a Claude process the Oasis page server starts (Anorak, curate, Merlin, the Academy ...): the same rule
// and the same stamped choice as the agent engine (packages/oasis-agent-engine/src/api-key.js), so his one choice in
// Settings > Agents > Claude runs on holds everywhere (Anorak 6 Dec). Server-only (fs, crypto). Keep the two in step:
// the file, the stamp ('claude-pays:<choice>:<at>', HMAC-SHA256 with the engine key) and the rule.
//   auto (default)  the key only when the process has no subscription login at all
//   key             the key whenever there is one (chosen on his page; a hand-written file does not count)
//   subscription    never the key
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export type ClaudePaysChoice = 'auto' | 'key' | 'subscription'
const CHOICES: ClaudePaysChoice[] = ['auto', 'key', 'subscription']

const paysFile = (env: NodeJS.ProcessEnv) => env.OASIS_CLAUDE_PAYS_FILE || path.join(process.cwd(), 'data', 'agent-engine.claude-pays.local.json')
/** The engine key, else the machine's own secret beside the file (engine paysSecret); '' = no stamp is valid. */
function engineKey(env: NodeJS.ProcessEnv): string {
  if (env.OASIS_LOCAL_TOKEN) return env.OASIS_LOCAL_TOKEN.trim()
  const file = env.OASIS_TOKEN_FILE || path.join(env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'token')
  try { const t = fs.readFileSync(file, 'utf8').trim(); if (t) return t } catch { /* below */ }
  const keyFile = `${paysFile(env).replace(/\.local\.json$/, '')}.key.local.json`
  try { return String(JSON.parse(fs.readFileSync(keyFile, 'utf8')).secret || '').trim() } catch { return '' }
}
const stampOf = (choice: string, at: string, secret: string) => crypto.createHmac('sha256', secret).update(`claude-pays:${choice}:${at}`).digest('hex')

/** His choice; a choice the engine did not write (bad or missing stamp) counts as auto. */
export function claudePaysChoice(env: NodeJS.ProcessEnv = process.env): ClaudePaysChoice {
  let raw: { choice?: unknown; at?: unknown; stamp?: unknown }
  try { raw = JSON.parse(fs.readFileSync(paysFile(env), 'utf8')) } catch { return 'auto' }
  const choice = CHOICES.includes(raw?.choice as ClaudePaysChoice) ? raw.choice as ClaudePaysChoice : 'auto'
  if (choice === 'auto') return choice
  const secret = engineKey(env)
  if (!secret) return 'auto'
  const want = stampOf(choice, String(raw.at), secret)
  const ok = typeof raw.stamp === 'string' && raw.stamp.length === 64 && crypto.timingSafeEqual(Buffer.from(raw.stamp), Buffer.from(want))
  return ok ? choice : 'auto'
}

export function hasAnthropicKey(env: NodeJS.ProcessEnv): boolean {
  return Boolean(String(env.ANTHROPIC_API_KEY || '').trim() || String(env.ANTHROPIC_AUTH_TOKEN || '').trim())
}

/** A subscription login for this process: a token, or a login file in its Claude folder; null on a Mac (keychain). */
export function hasClaudeLogin(env: NodeJS.ProcessEnv, platform: string = process.platform, home: string = os.homedir()): boolean | null {
  if (String(env.CLAUDE_CODE_OAUTH_TOKEN || '').trim()) return true
  const dir = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude')
  try { if (fs.existsSync(path.join(dir, '.credentials.json'))) return true } catch { /* below */ }
  return platform === 'darwin' ? null : false
}

/** True when this child should keep the Anthropic key (else it is stripped). */
export function claudeKeepsKey(child: NodeJS.ProcessEnv, parent: NodeJS.ProcessEnv = process.env, choice: ClaudePaysChoice = claudePaysChoice(parent)): boolean {
  if (!hasAnthropicKey(parent)) return false
  if (parent.OASIS_KEEP_API_KEY || choice === 'key') return true
  if (choice === 'subscription') return false
  return hasClaudeLogin(child) === false
}
