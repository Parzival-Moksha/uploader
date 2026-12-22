import { CRAFT_MAX_MS, CRAFT_PREMIUM_CAP_CODE } from './craft-limits'
import { normalizeCraftModelId } from './craft-models'
import { CRAFT_SYSTEM_PROMPT } from './craft-prompt'
import { craftReasoningFields } from './craft-reasoning'

const PREMIUM_RATES = {
  'openai/gpt-6.3-astra': { provider: 'openai', input: 8, cacheWrite: 10, output: 40 },
  // Opus 5.6 (21 Dec) costs what 5.5 does.
  'anthropic/claude-opus-5.6': { provider: 'anthropic', input: 4, cacheWrite: 8, output: 20 },
  'anthropic/claude-opus-5.5': { provider: 'anthropic', input: 4, cacheWrite: 8, output: 20 },
} as const

const DAILY_MICRODOLLARS = 5_000_000
const MAX_COMPLETION_TOKENS = 4_096

type BudgetDatabase = {
  exec(sql: string): void
  prepare(sql: string): { run(day: string, cost: number, cap: number): { changes: number | bigint } }
  close(): void
}

export function isPremiumCraftModel(model: string): model is keyof typeof PREMIUM_RATES {
  return Object.hasOwn(PREMIUM_RATES, model)
}

// This file lives in DEMO_DATA and is shared by every Next worker. The single SQLite statement
// makes concurrent requests compete for the same UTC day's allowance. Keep reservations even
// on disconnects and errors, because a request may already have incurred provider charges.
export function reserveDemoCraftBudget(file: string, cost: number, now = new Date()): boolean {
  const sqlite = process.getBuiltinModule('node:sqlite') as { DatabaseSync: new (path: string) => BudgetDatabase } | undefined
  if (!sqlite) throw new Error('Premium craft budget requires SQLite')
  const db = new sqlite.DatabaseSync(file)
  try {
    db.exec(`
      PRAGMA busy_timeout = 1000;
      CREATE TABLE IF NOT EXISTS premium_craft_budget (
        day TEXT PRIMARY KEY NOT NULL,
        reserved INTEGER NOT NULL
      );
    `)
    const result = db.prepare(`
      INSERT INTO premium_craft_budget (day, reserved) VALUES (?, ?)
      ON CONFLICT(day) DO UPDATE SET reserved = reserved + excluded.reserved
      WHERE reserved + excluded.reserved <= ?
    `).run(now.toISOString().slice(0, 10), cost, DAILY_MICRODOLLARS)
    return Number(result.changes) === 1
  } finally {
    db.close()
  }
}

export function premiumCraftBudgetResponse(): Response {
  return Response.json({
    code: CRAFT_PREMIUM_CAP_CODE,
    error: 'The daily budget for GPT-6.3 Astra and Claude Opus is used up. Try DeepSeek, or come back after midnight UTC.',
  }, { status: 429 })
}

export function prepareCraftRequest(prompt: string, requestedModel: unknown, signal: AbortSignal) {
  const model = normalizeCraftModelId(requestedModel)
  const messages = [
    { role: 'system', content: CRAFT_SYSTEM_PROMPT },
    { role: 'user', content: `Design a 3D scene for: ${prompt.trim()}` },
  ]
  const body = {
    model,
    messages,
    response_format: { type: 'json_object' },
    ...craftReasoningFields(),
  }
  const file = process.env.OASIS_DEMO_CRAFT_BUDGET_FILE
  if (!file || !isPremiumCraftModel(model)) return { body: { ...body, temperature: 0.7 }, signal }

  const rates = PREMIUM_RATES[model]
  // Bound tokens by UTF-8 bytes with room for provider message framing. Include the
  // highest cache-write rate and every allowed completion token, including reasoning.
  const inputTokenBound = Buffer.byteLength(JSON.stringify(messages), 'utf8') + 1_024
  const cost = inputTokenBound * rates.cacheWrite + MAX_COMPLETION_TOKENS * rates.output
  if (cost > DAILY_MICRODOLLARS || !reserveDemoCraftBudget(file, cost)) return null

  return {
    signal: AbortSignal.any([signal, AbortSignal.timeout(CRAFT_MAX_MS)]),
    body: {
      ...body,
      max_tokens: MAX_COMPLETION_TOKENS,
      reasoning: { effort: 'low' },
      // Both standard endpoints advertise max_tokens, reasoning and response_format.
      provider: {
        only: [rates.provider],
        allow_fallbacks: false,
        require_parameters: true,
        // OpenRouter's generated API schema represents these USD limits as decimal strings.
        max_price: { prompt: String(rates.input), completion: String(rates.output), request: '0' },
      },
    },
  }
}
