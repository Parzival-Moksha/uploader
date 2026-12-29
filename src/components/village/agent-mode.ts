// ░▒▓ AGENT MODE — an agent's permission mode, switched from the Oasis, the restart done for him ▓▒░
// The owner (2026-11-24, after three "needs you: allow Bash" lines on Telegram): "do these agents need bypass
// permissions? i cant flip them from the oasis... in cc app i can flip them no problem." The engine could (agent.js
// setPermissionMode: a running Claude Code refuses some switches, bypass above all, and then restarts with the same
// session when the page confirms), but the control was a dropdown of internal names on the Settings page. Now: one
// row per mode with what it means (ModeChooser in AgentSessionPanel), one confirm before bypass, and when the running
// process refuses, the restart without another question. Only the owner, from the page's own socket, can confirm a
// restart into another mode (engine index.js); an agent can't raise its own.

import { getAgentEngineClient } from '../../lib/agent-engine-client'
import { kitConfirm } from '@/components/ui-kit'
import { showNotice } from '../forge/GlobalNotice'

export const PERMISSION_MODES = ['default', 'acceptEdits', 'auto', 'plan', 'bypassPermissions'] as const
export type PermissionMode = typeof PERMISSION_MODES[number]

export const MODE_LABEL: Record<string, string> = {
  default: 'Ask first',
  acceptEdits: 'Accept edits',
  auto: 'Auto',
  plan: 'Plan only',
  bypassPermissions: 'Bypass',
}

/** What each mode means, in one line. */
export const MODE_MEANING: Record<string, string> = {
  default: 'It asks you before edits, commands and other tools.',
  acceptEdits: 'It edits files without asking, and asks before commands.',
  auto: 'It decides by itself what is safe, and asks you about the rest. Some deletes still ask.',
  plan: 'It only reads and plans: it changes nothing.',
  bypassPermissions: 'It does everything without asking: edits, commands, the network. Some deletes still ask.',
}

/** A Hermes agent's modes (ACP session/set_mode): ask before edits, allow workspace edits, allow edits except sensitive paths. */
export const HERMES_MODES = ['default', 'accept_edits', 'dont_ask']
/** Grok Build's own modes (the owner, 18 Dec: Auto and Don't ask are both real, not one renamed). */
export const GROK_MODES = ['default', 'auto', 'dont_ask']

/** Codex's own modes (codex-acp, as passed to permissionMode; Hermes builder 28 Nov), in its words. */
export const CODEX_MODES = ['read-only', 'workspace-write', 'agent', 'agent-full-access']
/** Names for ACP modes in the menus; a mode not listed shows its own id. */
export const ACP_MODE_LABEL: Record<string, string> = {
  bypassPermissions: 'Bypass (Gemini launch mode)',
  default: 'Ask first',
  accept_edits: 'Accept edits',
  auto: 'Auto (asks nothing)',
  'read-only': 'Read only',
  'workspace-write': 'Workspace: edits this folder, asks for the rest',
  agent: 'Auto review: asks only for what looks unsafe',
  'agent-full-access': 'Full access',
  dont_ask: "Don't ask (asks nothing)",
}

/** A launch option is offered separately from the modes the ACP session reports. Only Gemini takes this flag. */
export function acpModesFor(runtime: string, modes: readonly string[]): string[] {
  // OpenCode: only "Don't ask" (a plain launch never asks; Hacker's M3 on uploader PR #11).
  if (runtime === 'opencode') return ['bypassPermissions']
  return runtime === 'gemini' ? [...new Set(['default', ...modes, 'bypassPermissions'])] : [...modes]
}

/**
 * What an ACP agent's Mode list shows (the runtime trial, 6 Dec: Academy on Codex showed 'settings (agent)', Animator on
 * Grok 'settings (?)', because the stored mode was still Claude's 'bypassPermissions'). The line selected is the mode the
 * runtime reports in effect when it is one of its own, else the stored one when it is; never a Claude name. The empty
 * line says what is known in plain words. note: the engine says the asking mode does not hold; then it is never the one
 * selected (Anorakdev, 25 Dec: a panel that says it asks, when it does not, is worse than one that says it asks nothing).
 */
export function acpModeChoice(modes: readonly string[], stored: string | null | undefined, effective: string | null | undefined, note: string | null = null): { value: string; emptyLabel: string } {
  if (note && !effective) return { value: '', emptyLabel: 'May not ask: see below' }
  if (effective && modes.includes(effective)) return { value: effective, emptyLabel: 'Pick a mode' }
  if (stored && modes.includes(stored)) return { value: stored, emptyLabel: 'Pick a mode' }
  if (effective) return { value: '', emptyLabel: `In effect: ${ACP_MODE_LABEL[effective] || effective}` }
  return { value: '', emptyLabel: 'Not reported by this runtime: pick one' }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Switch an agent's mode. Bypass is confirmed first (it then runs anything without asking). When its running process
 * can't take the mode (bypass on a session not started with it), it restarts in that mode with the same session: at
 * once when it is idle, after its turn when it works. True when the switch is on its way.
 */
export async function switchAgentMode(agentId: string, name: string, mode: string, runtime?: string): Promise<boolean> {
  if (mode === 'bypassPermissions') {
    const ok = await kitConfirm({
      title: `Let ${name} do everything without asking?`,
      body: `${MODE_MEANING.bypassPermissions} If its running process can't switch, it restarts with the same session (the conversation stays).`,
      confirm: 'Switch to bypass',
      danger: true,
    })
    if (!ok) return false
  }
  const client = getAgentEngineClient()
  try {
    const reply = await client.setPermissionMode(agentId, mode) as { data?: { pending?: boolean } }
    if (reply?.data?.pending) {
      showNotice(`${name}: waiting for the owner's permission-mode confirmation.`, 'info', { hint: true })
      return true
    }
    showNotice(`${name}: ${MODE_LABEL[mode] || mode}. ${MODE_MEANING[mode] || ''}`, 'info', { hint: true })
    return true
  } catch (error) {
    const data = (error as { data?: { needsRestart?: boolean } }).data
    if (!data?.needsRestart) { showNotice(`Mode switch failed: ${describeError(error)}`, 'error'); return false }
  }
  if (runtime === 'gemini' && mode !== 'bypassPermissions') {
    const ok = await kitConfirm({ title: `Restart ${name} to change its mode?`, body: 'It keeps the same session and queued messages. A running turn finishes first.', confirm: 'Restart and switch' })
    if (!ok) return false
  }
  try {
    const reply = await client.setPermissionMode(agentId, mode, true) as { data?: { applied?: string } }
    const later = reply?.data?.applied === 'after this turn'
    showNotice(reply?.data?.applied === 'now' ? `${name}: ${MODE_LABEL[mode] || mode}, now.` : `${name} restarts in ${MODE_LABEL[mode] || mode}${later ? ' at its next pause' : ''}, same conversation.`, 'info', { hint: true })
    return true
  } catch (error) {
    showNotice(`Mode switch failed: ${describeError(error)}`, 'error')
    return false
  }
}
