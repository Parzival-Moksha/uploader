// The welcome's one reply. Discovery never calls this. Skip never calls this.
// Only Claude has a known tool-free turn (the account check's flags). The ACP harnesses get no print flag and no process.

import { VERIFY_PROMPT, type HarnessId, type VerifyOutcome } from './connections'

export type { HarnessId }

/** The same two minutes as the account tiny turn. The process is killed when it passes. */
export const REPLY_TIMEOUT_MS = 120_000

export interface ReplyPlan {
  id: HarnessId
  prompt: typeof VERIFY_PROMPT
  tools: false
  spawn: boolean
  timeoutMs: number
  /** Present only for the Claude turn. Never an ACP command. */
  argv?: readonly string[]
}

export type SpawnResult =
  | { kind: 'result'; text: string; error: boolean }
  | { kind: 'auth' }
  | { kind: 'missing' }
  | { kind: 'timeout' }
  | { kind: 'unreachable' }
  | { kind: 'exit' }

export interface ReplyRun {
  sent: boolean
  outcome: VerifyOutcome | null
}

const HARNESS_IDS: readonly HarnessId[] = ['claude', 'codex', 'grok', 'gemini', 'hermes', 'pi']

export function isHarnessId(id: unknown): id is HarnessId {
  return typeof id === 'string' && (HARNESS_IDS as readonly string[]).includes(id)
}

/** Claude's known one-shot: stream-json, an empty tool list, no session kept. No model flag. */
export function replyPlan(id: HarnessId): ReplyPlan {
  if (id !== 'claude') {
    return { id, prompt: VERIFY_PROMPT, tools: false, spawn: false, timeoutMs: REPLY_TIMEOUT_MS }
  }
  return {
    id,
    prompt: VERIFY_PROMPT,
    tools: false,
    spawn: true,
    timeoutMs: REPLY_TIMEOUT_MS,
    argv: ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--tools', '', '--strict-mcp-config', '--disable-slash-commands'],
  }
}

/** Use this may send only when this plan starts a process. */
export function canSendReply(id: HarnessId | null): boolean {
  if (!id) return false
  const plan = replyPlan(id)
  return plan.spawn && plan.tools === false && plan.prompt === VERIFY_PROMPT && Array.isArray(plan.argv)
}

export function classifyReply(result: SpawnResult): VerifyOutcome {
  if (result.kind === 'missing') return 'missing-cli'
  if (result.kind === 'timeout') return 'timeout'
  if (result.kind === 'unreachable') return 'unreachable'
  if (result.kind === 'auth') return 'needs-sign-in'
  if (result.kind === 'exit') return 'failed'
  if (/\bhallelujah\b/i.test(result.text) && !result.error) return 'working'
  return 'failed'
}

/** Runs the injected spawn only for a Claude plan. An ACP id never calls it. */
export async function runReplyCheck(
  id: HarnessId,
  spawn: (plan: ReplyPlan) => Promise<SpawnResult>,
): Promise<ReplyRun> {
  const plan = replyPlan(id)
  if (!canSendReply(id) || !plan.argv) return { sent: false, outcome: null }
  const result = await spawn(plan)
  return { sent: true, outcome: classifyReply(result) }
}
